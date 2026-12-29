"""Run the CLI against a hosted garage (e.g. on Vercel) instead of the local data folder.

`./opengarage login https://my-garage.example` asks for the user name and password once and stores a
personal API token in ~/.config/opengarage/remote.json (mode 600). From then on every command is sent
to that server and runs there, so output and validation are exactly the same as locally. Which vehicle it is about
is settled here (--vehicle, OPENGARAGE_VEHICLE or `vehicle use`) and sent along with every command. Commands
that touch files on this computer are handled here: uploads (`doc add`, `record … --attach`),
downloads (`doc path`), `export --out` and `open`.

OPENGARAGE_URL + OPENGARAGE_TOKEN in the environment override the saved login (handy for agents).
`--local` on any command ignores the remote and uses ./data.
"""
from __future__ import annotations

import getpass
import json
import os
import platform
import sys
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

from . import brand
from .packs import PackError

CLI = brand.CLI
CONFIG = Path(os.environ.get("XDG_CONFIG_HOME", Path.home() / ".config")) / brand.SLUG / "remote.json"
CACHE = Path(os.environ.get("XDG_CACHE_HOME", Path.home() / ".cache")) / brand.SLUG / "files"
INLINE_MAX = 4 * 1024 * 1024


class RemoteError(Exception):
    pass


# ---------------------------------------------------------------- config

def settings():
    if os.environ.get("OPENGARAGE_URL") and os.environ.get("OPENGARAGE_TOKEN"):
        return {"url": os.environ["OPENGARAGE_URL"].rstrip("/"), "token": os.environ["OPENGARAGE_TOKEN"],
                "source": "environment"}
    if CONFIG.exists():
        data = json.loads(CONFIG.read_text(encoding="utf-8"))
        data["source"] = str(CONFIG)
        return data
    return None


def _save(data):
    CONFIG.parent.mkdir(parents=True, exist_ok=True)
    CONFIG.write_text(json.dumps(data, indent=2), encoding="utf-8")
    os.chmod(CONFIG, 0o600)


# ---------------------------------------------------------------- HTTP

class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *a, **k):
        return None


_opener = urllib.request.build_opener(_NoRedirect)


def request(method, path, body=None, raw=None, query=None, conf=None, ctype=None, auth=True):
    conf = conf or settings()
    url = conf["url"] + path + (("?" + urllib.parse.urlencode(query)) if query else "")
    headers = {"User-Agent": f"{brand.SLUG}-cli/{brand.VERSION}", "Accept": "application/json"}
    if auth:
        headers["Authorization"] = f"Bearer {conf['token']}"
    data = None
    if raw is not None:
        data, headers["Content-Type"] = raw, ctype or "application/octet-stream"
    elif body is not None:
        data, headers["Content-Type"] = json.dumps(body).encode(), ctype or "application/json"
    req = urllib.request.Request(url, data=data, method=method, headers=headers)
    try:
        with _opener.open(req, timeout=120) as res:
            return res.status, dict(res.headers), res.read()
    except urllib.error.HTTPError as exc:
        payload = exc.read()
        if exc.code in (301, 302, 303, 307, 308):
            return exc.code, dict(exc.headers), payload
        try:
            msg = json.loads(payload).get("error") or payload.decode()[:300]
        except Exception:
            msg = payload.decode(errors="replace")[:300]
        if exc.code == 401:
            msg += f"  (sign in again with `{CLI} login`)"
        raise RemoteError(f"{msg}") from None
    except urllib.error.URLError as exc:
        raise RemoteError(f"Cannot reach {conf['url']}: {exc.reason}") from None


def call_json(method, path, body=None, **kw):
    _, _, raw = request(method, path, body=body, **kw)
    return json.loads(raw or b"{}")


# ---------------------------------------------------------------- login / logout / status

def login(url, username=None, name=None):
    url = url.rstrip("/")
    if not url.startswith(("https://", "http://")):
        url = "https://" + url
    if url.startswith("http://") and not urllib.parse.urlparse(url).hostname in ("127.0.0.1", "localhost"):
        raise RemoteError("Use an https:// address (the password would travel in the clear).")
    probe = {"url": url, "token": ""}
    me = call_json("GET", "/auth/me", conf=probe, auth=False)
    if not me.get("login"):
        raise RemoteError("That garage has no sign-in set up.")
    username = username or input("User name: ").strip()
    password = getpass.getpass("Password: ")
    name = name or f"CLI on {platform.node() or 'computer'}"
    res = call_json("POST", "/auth/token", {"username": username, "password": password, "name": name},
                    conf=probe, auth=False)
    _save({"url": url, "token": res["token"], "user": res["user"], "token_id": res["id"]})
    print(f"Signed in to {url} as {res['user']}. Commands now go to that garage (add --local to use ./data).")


def logout():
    conf = settings()
    if not conf or conf.get("source") == "environment":
        print("Not signed in to a remote garage" + (" (OPENGARAGE_URL is set in the environment)." if conf else "."))
        return
    try:
        if conf.get("token_id"):
            request("POST", "/api/cli", {"argv": ["token", "revoke", conf["token_id"]]})
    except RemoteError:
        pass
    CONFIG.unlink(missing_ok=True)
    print(f"Signed out of {conf['url']}; the token was revoked. Commands use ./data again.")


def status():
    conf = settings()
    if not conf:
        print(f"Local: commands use ./data. Sign in to a hosted garage with `{CLI} login <url>`.")
        return
    try:
        me = call_json("GET", "/auth/me")
        print(f"Remote: {conf['url']} as {me.get('user') or '?'} (from {conf['source']})")
        print(f"  MCP address for agents: {conf['url']}/mcp")
    except RemoteError as exc:
        print(f"Remote: {conf['url']} — {exc}")


# ---------------------------------------------------------------- uploads and downloads

def _put_direct(upload, data):
    req = urllib.request.Request(upload["url"], data=data, method=upload.get("method", "PUT"),
                                 headers=dict(upload.get("headers") or {}, **{"Content-Length": str(len(data))}))
    try:
        with urllib.request.urlopen(req, timeout=600) as res:
            res.read()
    except urllib.error.HTTPError as exc:
        raise RemoteError(f"Direct upload failed ({exc.code}): {exc.read()[:200]!r}") from None


def _at(path: str, vid=None) -> str:
    """An API address, for this vehicle when one was named."""
    return f"/api/v/{vid}{path[4:]}" if vid else path


def upload_document(vid, path: Path, name=None, category="other", link=None, date=None, notes=""):
    data = path.read_bytes()
    name = name or path.name
    meta = {"name": name, "category": category or "other", "link": link or "", "date": date or "",
            "notes": notes or ""}
    if len(data) > INLINE_MAX:
        slot = call_json("POST", _at("/api/upload-url", vid), {"name": name, "size": len(data)})
        if slot.get("upload"):
            _put_direct(slot["upload"], data)
            return call_json("POST", _at("/api/upload-complete", vid), dict(meta, stored=slot["stored"], size=len(data)))
    _, _, raw = request("POST", _at("/api/upload", vid), raw=data, query={k: v for k, v in meta.items() if v})
    return json.loads(raw)


def upload_manual(vid, path: Path, copy=False):
    from . import kb
    data, extra = path.read_bytes(), {"copy": "1"} if copy else {}        # a copy may go to an archived vehicle too
    if len(data) > INLINE_MAX:
        slot = call_json("POST", _at("/api/upload-url", vid), {"name": path.name, "size": len(data), "manual": True, **extra})
        if not slot.get("upload"):
            raise RemoteError("This server cannot take files that large.")
        _put_direct(slot["upload"], data)
        text = kb.pdf_text(data) if path.suffix.lower() == ".pdf" else None
        if text:
            request("POST", _at("/api/upload", vid), raw=text.encode(), query={"manual": "1", "name": f"{path.stem}.txt", **extra})
        return {"manual": slot["key"], "searchable_text": bool(text)}
    _, _, raw = request("POST", _at("/api/upload", vid), raw=data, query={"manual": "1", "name": path.name, **extra})
    res = json.loads(raw)
    if not res.get("searchable_text") and path.suffix.lower() == ".pdf":
        text = kb.pdf_text(data)        # the server may not have a PDF reader; this computer might
        if text:
            request("POST", _at("/api/upload", vid), raw=text.encode(), query={"manual": "1", "name": f"{path.stem}.txt", **extra})
            res["searchable_text"] = True
    return res


def download(vid: str, stored: str) -> Path:
    status, headers, raw = request("GET", f"/files/{vid}/{urllib.parse.quote(stored)}")
    if status in (301, 302, 303, 307, 308):
        with urllib.request.urlopen(headers["Location"], timeout=600) as res:   # signed link: no token sent
            raw = res.read()
    if "/" in stored or "\\" in stored or stored.startswith("."):
        raise RemoteError("The server sent a file name that can't be used here.")
    target = CACHE / vid / stored
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_bytes(raw)
    return target


# ---------------------------------------------------------------- running a command remotely

# `settings` and `export` are about one vehicle only when --vehicle is on the line itself, as they are locally
WHOLE_GARAGE = ("settings", "export")


def run_remote(argv: list) -> int:
    from . import cli, store
    clean, found = cli.split_globals(argv)
    as_json = found["json"]
    cmd = cli._command_of(clean)
    try:
        args = cli.build_parser().parse_args(clean)
    except SystemExit as exc:
        return exc.code if isinstance(exc.code, int) else 2
    args.json, args.vehicle = as_json, found["vehicle"]
    conf = settings()
    try:
        vid = cli.wanted_vehicle(found["vehicle"])
        vid = store.check_vehicle_id(vid) if vid else None
        if cmd == "vehicle" and args.action == "use":
            from . import cli_vehicle
            cli_vehicle.use_vehicle(args, [c["id"] for c in call_json("GET", "/api/garage")["vehicles"]])
            return 0
        if cmd == "open":
            import webbrowser
            webbrowser.open(conf["url"])
            return 0
        if cmd == "doc" and args.action == "add":
            added = []
            for p in args.paths:
                path = Path(p).expanduser()
                if not path.is_file():
                    raise RemoteError(f"No file at {path}.")
                added.append(upload_manual(vid, path) if args.manual else upload_document(
                    vid, path, args.name if len(args.paths) == 1 else None, args.category, args.link, args.date,
                    args.notes or ""))
            if as_json:
                print(json.dumps(added, indent=2, ensure_ascii=False))
            for d in ([] if as_json else added):
                if "manual" in d:
                    print(f"Manual stored as {d['manual']}" + (" and indexed for search." if d["searchable_text"]
                          else " (no text could be extracted for search)."))
                else:
                    print(f"Added {d['id']}: {d['name']} [{d['category']}]" + (f" → {d['link']}" if d.get("link") else ""))
            return 0
        if cmd == "doc" and args.action == "path":
            doc = _run_json(["doc", "show", args.id], vid)
            print(download(store.check_vehicle_id(doc["vehicle"]), doc["stored"]))
            return 0
        if cmd == "pack" and args.action == "validate":
            return cli.run_local(argv)
        if cmd == "pack" and args.action in ("export", "publish"):
            from . import cli_vehicle, packs
            _, _, raw = request("GET", _at("/api/pack/export", vid), query={k: v for k, v in {
                "id": args.id, "edits": "1" if args.with_my_edits else ""}.items() if v})
            secrets = call_json("GET", "/api/pack/private").get("strings", {}) if args.action == "publish" else {}
            args.json = as_json
            (cli_vehicle.export_files if args.action == "export" else cli_vehicle.publish_files)(args, packs.read_zip(raw), secrets)
            return 0
        if cmd == "pack" and args.action == "article" and not args.remove:
            from . import cli_vehicle
            res = call_json("POST", _at("/api/pack/article", vid), {"slug": args.slug, "text": cli_vehicle.read_text(args.file)})
            print(json.dumps(res, indent=2) if as_json else f"Saved {res['slug']}.")
            return 0
        if cmd == "pack" and args.action == "install" and Path(args.what).expanduser().exists():
            from . import cli_vehicle, packs
            files = cli_vehicle.read_path(args.what)
            res = json.loads(request("POST", "/api/pack/install", raw=packs.write_zip(files), ctype="application/zip")[2])
            print(json.dumps(res, indent=2) if as_json else f"Installed {res['id']} {res['version']}. Use it with: {CLI} vehicle add --pack {res['id']}")
            return 0
        if cmd == "export" and getattr(args, "out", None):
            data = call_json("GET", _at("/api/export", args.vehicle and vid))
            Path(args.out).expanduser().write_text(json.dumps(data, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
            print(f"Wrote {args.out}")
            return 0
        if cmd == "record" and args.action in ("add", "update") and args.attach:
            i = clean.index("--attach")
            files = list(args.attach)
            rest = clean[:i] + [a for a in clean[i + 1:] if a not in args.attach]
            res = _run_json(rest, vid)
            rec = res.get("record", res)
            kind = {"inspection": "inspection", "service": "service", "registration": "registration",
                    "insurance": "insurance", "purchase": "purchase"}.get(rec.get("type"), "invoice")
            docs = [upload_document(vid, Path(f).expanduser(), category=kind, link=rec["id"], date=rec.get("date"))
                    for f in files]
            if as_json:
                print(json.dumps({"record": rec, "documents": docs}, indent=2, ensure_ascii=False))
            else:
                print(f"{'Added' if args.action == 'add' else 'Updated'} {rec['id']}: {rec['title']}")
                for d in docs:
                    print(f"  attached {d['id']} {d['name']}")
            return 0
        if cmd == "finance" and args.action == "pay" and args.attach:
            i = clean.index("--attach")
            rest = clean[:i] + [a for a in clean[i + 1:] if a not in args.attach]
            res = _run_json(rest, vid)
            pay = res["payment"]
            docs = [upload_document(vid, Path(f).expanduser(), category="finance", link=pay["id"], date=pay["date"])
                    for f in args.attach]
            if as_json:
                print(json.dumps({"payment": pay, "documents": docs}, indent=2, ensure_ascii=False))
            else:
                print(f"Recorded {pay['id']}: {pay['amount']:,.2f} ({pay['kind']}) on {pay['date']}")
                for d in docs:
                    print(f"  attached {d['id']} {d['name']}")
            return 0
        if cmd == "mod":
            from . import cli_mods
            clean = cli_mods.inline_files(clean)
        if vid and not args.vehicle and cmd not in WHOLE_GARAGE:
            clean = ["--vehicle", vid, *clean]
        elif args.vehicle:
            clean = ["--vehicle", args.vehicle, *clean]
        res = call_json("POST", "/api/cli", {"argv": clean + (["--json"] if as_json else []), "colour": sys.stdout.isatty()})
        sys.stdout.write(res.get("stdout", ""))
        sys.stderr.write(res.get("stderr", ""))
        return int(res.get("code") or 0)
    except (RemoteError, PackError, store.GarageError) as exc:
        print(json.dumps({"error": str(exc)}) if as_json else f"✗ {exc}", file=sys.stdout if as_json else sys.stderr)
        return 1


def _run_json(argv, vid=None):
    res = call_json("POST", "/api/cli", {"argv": [*(["--vehicle", vid] if vid else []), *argv, "--json"]})
    if res.get("code"):
        msg = res.get("stdout") or res.get("stderr") or "failed"
        try:
            msg = json.loads(msg).get("error", msg)
        except Exception:
            pass
        raise RemoteError(msg.strip())
    return json.loads(res["stdout"])


# ---------------------------------------------------------------- moving local data up

def push(yes=False):
    from . import fleet, kb, packs, store
    conf = settings()
    if not conf:
        raise RemoteError(f"Sign in first: {CLI} login <url>")
    local = fleet.export()
    there = call_json("GET", "/api/garage")
    if (there["vehicles"] or there["archived"]) and not yes:
        raise RemoteError(f"{conf['url']} already holds {', '.join(c['id'] for c in there['vehicles'] + there['archived'])}. "
                          f"Run `{CLI} push --yes` to replace everything there with this computer's garage.")
    sent = set()
    for db in local["vehicles"].values():                       # packs the hosted garage does not ship
        ref = db.get("pack") or {}
        if ref.get("source") == "local" and ref["id"] not in sent:
            pack = store.pack(db)
            sent.add(ref["id"])
            request("POST", "/api/pack/install", raw=packs.write_zip(pack.files), ctype="application/zip",
                    query={"source": pack.source})
    call_json("POST", "/api/import", local)
    print(f"Copied the records of {len(local['vehicles'])} vehicle(s) to {conf['url']}.")
    for vid, db in local["vehicles"].items():
        print(vid)
        for doc in db["documents"]:
            data = store.document_bytes(db, doc)
            if len(data) > INLINE_MAX:
                slot = call_json("POST", _at("/api/upload-url", vid), {"stored": doc["stored"], "size": len(data)})
                if not slot.get("upload"):
                    raise RemoteError(f"{doc['name']} is too large for this server.")
                _put_direct(slot["upload"], data)
            else:
                request("POST", _at("/api/upload", vid), raw=data, query={"stored": doc["stored"]})
            print(f"  {doc['id']} {doc['name']}")
        with store.acting_on(vid):
            store.load()
            manuals = [(m["name"], store.BLOBS().path(m["path"])) for m in kb.manuals()]
        for name, path in manuals:
            print(f"  manual {name}: " + ("indexed" if upload_manual(vid, path, copy=True)["searchable_text"] else "stored"))
    print("Done.")
