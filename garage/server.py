"""Web server for the garage: dashboard API, sign-in, OAuth, MCP and the remote-CLI endpoint.

Runs two ways, with the same Handler:
  - locally:  `./opengarage serve` (ThreadingHTTPServer, 127.0.0.1 by default)
  - hosted:   as a Vercel Python function (api/index.py imports Handler as `handler`)

Everything about one vehicle is under /api/v/<vehicle id>/…, /files/<vehicle id>/… and so on. The id in the address
is checked and then holds for that request only; /api/garage, /api/vehicles, /api/settings and the like are about
the garage as a whole. An address without an id means the only vehicle, and is refused when there are several.

Sign-in is off until OPENGARAGE_USERNAME / OPENGARAGE_PASSWORD_HASH / OPENGARAGE_SECRET are set (see auth.py).
While it is off the server answers only on this computer.
"""
from __future__ import annotations

import base64
import errno
import hashlib
import hmac
import html
import json
import mimetypes
import os
import re
import sys
import traceback
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, quote, unquote, urlencode, urlparse

from . import (auth, backend, brand, finance, fleet, kb, kinds, makepack, mcp, mods, packops, packs, registry, store,
               units)

WEB = store.ROOT / "web"
PORT = int(os.environ.get("OPENGARAGE_PORT", "3190"))
MAX_UPLOAD = 300 * 1024 * 1024
# Vercel functions take at most 4.5 MB per request and response; bigger files go straight to Blob.
INLINE_LIMIT = 4 * 1024 * 1024 if os.environ.get("VERCEL") else MAX_UPLOAD

mimetypes.add_type("text/javascript", ".js")
mimetypes.add_type("text/markdown", ".md")
mimetypes.add_type("model/gltf-binary", ".glb")


def _page_policy(page: bytes) -> str:
    """Content Security Policy for the app's own pages: scripts only from this site (the inline import map by hash)."""
    inline = re.findall(rb"<script type=\"importmap\">(.*?)</script>", page, re.S)
    hashes = " ".join("'sha256-" + base64.b64encode(hashlib.sha256(x).digest()).decode() + "'" for x in inline)
    return ("default-src 'self'; script-src 'self' " + hashes + "; style-src 'self' 'unsafe-inline'; "
            "img-src 'self' data: blob:; connect-src 'self' blob: https://*.blob.vercel-storage.com https://vercel.com; "
            "object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'")


def _create(db, collection, body):
    if collection == "issues":
        return store.add_issue(db, body.get("title"), part=body.get("part"),
                               severity=body.get("severity") or "medium",
                               description=body.get("description", ""),
                               found_date=body.get("found_date"), found_reading=body.get("found_reading"),
                               estimate=body.get("estimate"), source=body.get("source"),
                               status=body.get("status") or "open")
    if collection == "records":
        return store.add_record(db, body.get("title"), type=body.get("type") or "service",
                                date=body.get("date"), reading=body.get("reading"),
                                vendor=body.get("vendor", ""), cost=body.get("cost"),
                                description=body.get("description", ""),
                                parts=body.get("parts"), items=body.get("items"),
                                resolves=body.get("resolves"))
    if collection == "fuel":
        return store.add_fuel(db, body.get("litres"), body.get("reading"), cost=body.get("cost"),
                              date=body.get("date"), full=body.get("full", True),
                              station=body.get("station", ""), ron=body.get("ron"),
                              notes=body.get("notes", ""))
    if collection == "reminders":
        return store.add_reminder(db, body.get("title"), due_date=body.get("due_date"),
                                  due_reading=body.get("due_reading"),
                                  repeat_months=body.get("repeat_months"),
                                  repeat_use=body.get("repeat_use"), part=body.get("part"),
                                  notes=body.get("notes", ""))
    if collection == "notes":
        return store.add_note(db, body.get("text"), part=body.get("part"), date=body.get("date"))
    if collection == "loans":
        return finance.add_loan(db, **{k: body.get(k) for k in _LOAN_FIELDS})
    if collection == "payments" and body.get("kind") == "monthly":
        parts = finance.add_monthly_payment(db, body.get("loan"), body.get("amount"), body.get("date"),
                                            body.get("method", ""), body.get("reference", ""), body.get("notes", ""))
        return dict(parts[0], parts=[p["id"] for p in parts])
    if collection == "payments":
        return finance.add_payment(db, body.get("loan"), body.get("amount"), body.get("date"),
                                   body.get("kind") or "instalment", body.get("method", ""),
                                   body.get("reference", ""), body.get("notes", ""))
    if collection == "mods":
        return mods.add_mod(db, body)
    if collection == "builds":
        return mods.add_build(db, body.get("name"), body.get("mods"), body.get("colours"), body.get("notes", ""))
    raise store.GarageError(f"Can't create in '{collection}'.")


_LOAN_FIELDS = ("lender", "product", "account", "contact", "principal", "term_months", "instalment", "rate_pa",
                "rate_type", "first_due", "start_date", "grace_days", "late_rate_pa", "settlement_fee_pct",
                "remind_days", "notes", "structure", "maturity", "plan_monthly", "plan_months")


_UPDATERS = {
    "issues": store.update_issue, "records": store.update_record,
    "fuel": store.update_fuel, "reminders": store.update_reminder,
    "documents": store.update_document,
    "loans": lambda db, i, body: finance.update_loan(db, i, {k: body[k] for k in _LOAN_FIELDS if k in body}),
    "payments": finance.update_payment, "mods": mods.update_mod, "builds": mods.update_build,
}


class HttpError(Exception):
    def __init__(self, code, message, headers=None):
        super().__init__(message)
        self.code, self.headers = code, headers or {}


class Handler(BaseHTTPRequestHandler):
    server_version = f"{brand.NAME}/{brand.VERSION}"
    protocol_version = "HTTP/1.0"

    def log_message(self, fmt, *args):
        if os.environ.get("OPENGARAGE_QUIET"):
            return
        sys.__stderr__.write("%s %s\n" % (self.log_date_time_string(), fmt % args))

    # ------------------------------------------------------------ request basics
    def _parse(self):
        url = urlparse(self.path)
        query = {k: v[0] for k, v in parse_qs(url.query).items()}
        path = unquote(url.path)
        # Vercel rewrites send everything to /api/index; the original path rides along in __p.
        if path.rstrip("/") in ("/api/index", "/api/index.py") and "__p" in query:
            path = query.pop("__p")
        self.route, self.query = path, query

    def _base_url(self) -> str:
        if os.environ.get("OPENGARAGE_PUBLIC_URL"):
            return os.environ["OPENGARAGE_PUBLIC_URL"].rstrip("/")
        host = self.headers.get("X-Forwarded-Host") or self.headers.get("Host") or f"127.0.0.1:{PORT}"
        proto = self.headers.get("X-Forwarded-Proto") or ("https" if os.environ.get("VERCEL") else "http")
        return f"{proto.split(',')[0].strip()}://{host.split(',')[0].strip()}"

    def _ip(self) -> str:
        # Anyone can send these headers, so they only count behind a proxy that sets them; otherwise a
        # guesser could dodge the sign-in limit by making up addresses.
        trusted = os.environ.get("VERCEL") or os.environ.get("OPENGARAGE_TRUST_PROXY") == "1"
        fwd = (self.headers.get("X-Forwarded-For") or self.headers.get("X-Real-Ip")) if trusted else None
        return (fwd.split(",")[0].strip() if fwd else self.client_address[0]) or "?"

    def _local_host(self):
        host = (self.headers.get("Host") or "").rsplit(":", 1)[0]
        return host in ("127.0.0.1", "localhost", "[::1]")

    def _send(self, code, body: bytes, ctype="application/json", extra=None):
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        if "Cache-Control" not in (extra or {}):
            self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        for key, value in (extra or {}).items():
            if isinstance(value, list):
                for v in value:
                    self.send_header(key, v)
            else:
                self.send_header(key, value)
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)

    def _json(self, data, code=200, extra=None):
        self._send(code, json.dumps(data, ensure_ascii=False).encode(), "application/json", extra)

    def _html(self, text, code=200, extra=None):
        self._send(code, text.encode(), "text/html; charset=utf-8",
                   {"Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'",
                    "Referrer-Policy": "no-referrer",
                    **(extra or {})})

    def _redirect(self, location, extra=None):
        self._send(302, b"", "text/plain", {"Location": location, **(extra or {})})

    def _body(self, limit=MAX_UPLOAD):
        length = int(self.headers.get("Content-Length") or 0)
        if length > limit:
            raise HttpError(413, f"That is too large to send in one request ({length / 1e6:.1f} MB).")
        return self.rfile.read(length) if length else b""

    def _json_body(self):
        raw = self._body(16 * 1024 * 1024)
        if not raw:
            return {}
        try:
            data = json.loads(raw)
        except json.JSONDecodeError as exc:
            raise store.GarageError("Request body is not valid JSON.") from exc
        if not isinstance(data, (dict, list)):
            raise store.GarageError("Request body must be a JSON object.")
        return data

    def _form(self):
        ctype = self.headers.get("Content-Type", "")
        raw = self._body(64 * 1024)
        if "json" in ctype:
            return json.loads(raw or b"{}")
        return {k: v[0] for k, v in parse_qs(raw.decode()).items()}

    def _cookie(self, name):
        for part in (self.headers.get("Cookie") or "").split(";"):
            k, _, v = part.strip().partition("=")
            if k == name:
                return v
        return None

    def _set_cookie(self, value, max_age):
        secure = "; Secure" if self._base_url().startswith("https") else ""
        return f"{auth.COOKIE}={value}; Path=/; HttpOnly; SameSite=Lax; Max-Age={max_age}{secure}"

    def _file_bytes(self, data: bytes, name: str, extra=None):
        ctype = mimetypes.guess_type(name)[0] or "application/octet-stream"
        base = ctype
        if ctype.startswith("text/") or ctype in ("application/json", "text/javascript"):
            ctype += "; charset=utf-8"
        # Uploaded files: anything that could run script is sandboxed and offered as a download.
        active = base in ("text/html", "image/svg+xml", "application/xhtml+xml", "text/xml",
                          "application/xml", "text/javascript")
        headers = {"Content-Disposition": f'{"attachment" if active else "inline"}; '
                                          f'filename="{name.replace(chr(34), "").encode("ascii", "ignore").decode() or "file"}"'}
        if active:
            headers["Content-Security-Policy"] = "sandbox; default-src 'none'"
        headers.update(extra or {})
        self._send(200, data, ctype, headers)

    # ------------------------------------------------------------ who is asking
    def _who(self, need_header_for_cookie=False):
        """The signed-in user, or raise 401/403. ('local' in no-login local mode.)"""
        problem = auth.misconfigured()
        if problem:
            raise HttpError(503, problem)
        if not auth.enabled():
            if not self._local_host():
                raise HttpError(403, "Local access only (set up sign-in to use the garage remotely).")
            if need_header_for_cookie and self.headers.get("X-Garage") != "1":
                raise HttpError(403, "Missing X-Garage header")
            return "local", "local"
        header = self.headers.get("Authorization") or ""
        if header.lower().startswith("bearer "):
            try:
                return auth.user_from_bearer(header[7:].strip())
            except auth.AuthError as exc:
                raise self._unauthorized(str(exc))
        user = auth.user_from_session(self._cookie(auth.COOKIE) or "")
        if user:
            # Cookies ride along on cross-site requests: changes need a header other sites cannot send.
            if need_header_for_cookie and self.headers.get("X-Garage") != "1":
                raise HttpError(403, "Missing X-Garage header")
            return user, "session"
        raise self._unauthorized("Sign in first.")

    def _session_tag(self):
        import hashlib
        return hashlib.sha256((self._cookie(auth.COOKIE) or "anon").encode()).hexdigest()[:16]

    def _unauthorized(self, message):
        meta = f"{self._base_url()}/.well-known/oauth-protected-resource"
        return HttpError(401, message, {"WWW-Authenticate": f'Bearer resource_metadata="{meta}"'})

    # ------------------------------------------------------------ dispatch
    def do_HEAD(self):
        self.do_GET()

    def do_OPTIONS(self):
        self._send(204, b"", "text/plain", {
            "Access-Control-Allow-Origin": "*",
            "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
            "Access-Control-Allow-Headers": "Authorization, Content-Type, Mcp-Session-Id, MCP-Protocol-Version",
            "Access-Control-Max-Age": "86400"})

    def _guard(self, fn):
        store.forget_loaded()
        try:
            self._parse()
            fn()
        except HttpError as exc:
            self._json({"error": str(exc)}, exc.code, exc.headers)
        except (auth.AuthError,) as exc:
            self._json({"error": str(exc)}, 400)
        except store.GarageError as exc:
            self._json({"error": str(exc)}, 400)
        except packs.PackError as exc:
            self._json({"error": str(exc), "problems": exc.problems}, 400)
        except backend.BackendError as exc:
            self._json({"error": str(exc)}, 502)
        except (BrokenPipeError, ConnectionResetError):
            pass
        except Exception:
            traceback.print_exc()
            self._json({"error": "Server error — see the server log."}, 500)

    def do_GET(self):
        self._guard(self._get)

    def do_POST(self):
        self._guard(self._post)

    do_PUT = do_PATCH = do_DELETE = do_POST

    # ------------------------------------------------------------ GET
    def _get(self):
        path, q = self.route, self.query
        if path in ("/.well-known/oauth-protected-resource", "/.well-known/oauth-protected-resource/mcp"):
            base = self._base_url()
            return self._json({"resource": f"{base}/mcp", "authorization_servers": [base],
                               "bearer_methods_supported": ["header"], "scopes_supported": ["garage"],
                               "resource_name": brand.NAME}, extra=_cors())
        if path.startswith("/.well-known/oauth-authorization-server") or path.startswith("/.well-known/openid-configuration"):
            base = self._base_url()
            return self._json({"issuer": base, "authorization_endpoint": f"{base}/oauth/authorize",
                               "token_endpoint": f"{base}/oauth/token",
                               "registration_endpoint": f"{base}/oauth/register",
                               "revocation_endpoint": f"{base}/oauth/revoke",
                               "response_types_supported": ["code"],
                               "grant_types_supported": ["authorization_code", "refresh_token"],
                               "code_challenge_methods_supported": ["S256"],
                               "token_endpoint_auth_methods_supported": ["none"],
                               "scopes_supported": ["garage"]}, extra=_cors())
        if path == "/oauth/authorize":
            return self._authorize_page(q)
        if path == "/mcp":
            return self._json({"error": "Use POST for MCP requests."}, 405, {"Allow": "POST", **_cors()})
        if path == "/auth/me":
            try:
                user, how = self._who()
            except HttpError as exc:
                if exc.code == 401:
                    return self._json({"user": None, "login": True, "app": _app()})
                raise
            return self._json({"user": user, "via": how, "login": auth.enabled(),
                               "base_url": self._base_url(), "hosted": backend.hosted(), "app": _app()})
        if path == "/login" or path == "/login.html":
            return self._static("login.html")
        if path == "/manifest.webmanifest":
            return self._send(200, json.dumps(_manifest()).encode(), "application/manifest+json", {"Cache-Control": "no-cache"})
        if path == "/calendar.ics":
            # calendar apps cannot sign in, so the feed has its own revocable key (`./opengarage calendar`)
            idx = fleet.index()
            key = idx["settings"].get("calendar_key")
            if not key or not hmac.compare_digest(str(q.get("key", "")).encode(), key.encode()):
                raise HttpError(404, "Not found")
            return self._send(200, finance.calendar(list(fleet.records(fleet.ids(idx), idx).values())).encode(), "text/calendar; charset=utf-8",
                              {"Cache-Control": "no-store"})
        if path == "/api/cron/notify":
            secret = os.environ.get("CRON_SECRET")
            given = self.headers.get("Authorization", "")
            if not secret or not hmac.compare_digest(given, f"Bearer {secret}"):
                raise HttpError(401, "Unauthorized")
            from . import notify
            res = notify.run()
            return self._json({"sent": len(res["sent"]), "already_sent": len(res["already_sent"]),
                               "problems": len(res["problems"]), "channel": res["channel"]})

        if path.startswith("/api/") or path.startswith(("/files/", "/manuals/", "/pack/")):
            self._who()
            return self._in_scope(path, lambda path: self._api_get(path, q))
        return self._static(path)

    def _in_scope(self, path, act):
        """Take the vehicle id out of the address and run `act` for that vehicle only."""
        m = re.match(r"^/(api/v|files|manuals|pack)/([^/]*)/(.+)$", path)
        if not m:
            return act(path)
        area, vid, rest = m.groups()
        vid = fleet.current(store.check_vehicle_id(vid))[0]           # unknown ids stop here
        with store.acting_on(vid):
            return act(f"/{'api' if area == 'api/v' else area}/{rest}")

    def _static(self, path):
        rel = "index.html" if path in ("/", "") else path.lstrip("/")
        target = (WEB / rel).resolve()
        if WEB.resolve() not in target.parents:
            raise HttpError(403, "Forbidden")
        if not target.is_file():
            raise HttpError(404, "Not found")
        ctype = mimetypes.guess_type(target.name)[0] or "application/octet-stream"
        if ctype.startswith("text/") or ctype == "text/javascript":
            ctype += "; charset=utf-8"
        body = target.read_bytes()
        extra = {"Referrer-Policy": "same-origin", "X-Frame-Options": "DENY"}
        if ctype.startswith("text/html"):
            extra["Content-Security-Policy"] = _page_policy(body)
        self._send(200, body, ctype, extra)

    def _api_get(self, path, query):
        if path == "/api/state":
            return self._json(store.snapshot(store.load()))
        if path == "/api/rev":
            return self._json(fleet.revisions())
        if path == "/api/garage":
            return self._json(fleet.overview())
        if path == "/api/catalog":
            pack = store.pack()
            return self._json({"info": pack.info if pack else None, "model": bool(pack and pack.has_model),
                               "shape": kinds.kind(pack.type)["shape"] if pack else None,
                               "parts": store.parts_catalog(), "schedule": store.schedule_catalog(),
                               "schedule_note": pack.schedule.get("note", "") if pack else "",
                               "tours": pack.tours if pack else [], "modding": mods.catalog(store.load())})
        if path == "/api/setup":
            return self._json({"types": kinds.listing(), "countries": units.country_list(), "templates": packops.templates(),
                               "choices": {"fuel": packs.FUELS, "drive": packs.DRIVES, "engine_layout": packs.ENGINE_LAYOUTS,
                                           "aspiration": packs.ASPIRATION, "arrangement": packs.ARRANGEMENTS,
                                           "cooling": packs.ENGINE_COOLING, "final_drive": packs.FINAL_DRIVES,
                                           "charge_port": packs.CHARGE_PORTS, "side": packs.SIDES, "distance": units.DISTANCES,
                                           "volume": units.VOLUMES, "economy": units.ECONOMIES, "meter": kinds.METERS}})
        if path == "/api/packs":
            keys = ("type", "make", "model", "year", "engine", "fuel")
            if query.get("year") and not query["year"].isdigit():
                raise store.GarageError("The year is a number.")
            return self._json(packops.find(query.get("text", ""), **{k: query.get(k) or ("" if k != "year" else None) for k in keys}))
        if path.startswith("/api/pack/"):
            return self._pack_get(path[len("/api/pack/"):], query)
        if path == "/pack/model.glb":
            pack = store.pack()
            if not pack or not pack.has_model:
                raise HttpError(404, "This pack has no 3D model file.")
            return self._send(200, pack.files["model.glb"], "model/gltf-binary", {"Cache-Control": "private, no-cache"})
        if path == "/api/kb":
            arts = [{k: a[k] for k in ("slug", "title", "category", "tags", "parts", "verified")}
                    | {"sections": [s["heading"] for s in a["sections"] if s["heading"]]}
                    for a in kb.articles()]
            return self._json({"articles": arts, "manuals": kb.manuals()})
        if path == "/api/kb/search":
            return self._json({"results": kb.search(query.get("q", ""), int(query.get("n", 12)))})
        if path.startswith("/api/kb/doc/"):
            art = kb.get(path.rsplit("/", 1)[1])
            return self._json({k: art[k] for k in ("slug", "title", "category", "tags", "parts", "verified", "body")})
        if path == "/api/access":
            return self._json(auth.list_access() if auth.enabled() else {"tokens": [], "grants": []})
        if path == "/api/export":
            return self._json(fleet.export(store.asked_for()))
        if path.startswith("/files/"):
            stored, db = path[len("/files/"):], store.load()
            doc = next((d for d in db["documents"] if d["stored"] == stored), None)      # only this vehicle's documents
            if not doc:
                raise HttpError(404, "Not found")
            return self._blob(store.document_key(db, stored), doc["name"], doc.get("size", 0))
        if path.startswith("/manuals/"):
            store.load()
            name = path[len("/manuals/"):]
            item = next((m for m in store.BLOBS().list(store.folder("manuals")) if Path(m["key"]).name == name), None)
            if not item:
                raise HttpError(404, "Not found")
            return self._blob(item["key"], name, item["size"])
        raise HttpError(404, "Unknown endpoint")

    def _pack_get(self, what, query):
        edits = query.get("edits") == "1"
        if what == "form":
            pack = store.pack()
            return self._json(packops.form_values(pack.info) if pack else {})
        if what == "update":
            return self._json(packops.check_update())
        if what == "private":
            return self._json({"strings": packops.secrets()})
        if what == "export":
            files = packops.export(query.get("id"), edits)
            return self._zip(files)
        if what in ("review", "download"):
            files = makepack.ready_to_publish(packops.export(query.get("id"), edits), query.get("contributor", ""))
            review = makepack.review(files, packops.secrets())
            if what == "download":
                if review["blocked"]:
                    raise store.GarageError("Fix the problems in the review first.")
                return self._zip(files)
            info = json.loads(files["vehicle.json"])
            review["texts"] = {n: b.decode("utf-8") for n, b in files.items() if not n.endswith(".glb")}
            review["steps"] = makepack.pull_request_steps(info, f"vehicles/{info['id']} from the zip")
            return self._json(review)
        raise HttpError(404, "Unknown endpoint")

    def _zip(self, files):
        info = json.loads(files["vehicle.json"])
        name = f"{info['id'].replace('/', '--')}-{info['version']}.zip"
        self._send(200, packs.write_zip(files, prefix=f"vehicles/{info['id']}/"), "application/zip",
                   {"Content-Disposition": f'attachment; filename="{name}"'})

    def _pack_post(self, what, query):
        """Choosing, making and changing vehicle packs. These lock the vehicle's record themselves."""
        if what == "install" and "zip" in (self.headers.get("Content-Type") or ""):
            files = packs.read_zip(self._body(min(INLINE_LIMIT, packs.LIMITS["zip"])))
            return packops.install_files(files, query.get("source", "installed")).summary()
        body = self._json_body()
        if not isinstance(body, dict):
            raise store.GarageError("Request body must be a JSON object.")
        if what == "install":
            return packops.install(body.get("id")).summary()
        if what == "use":
            return packops.use(body.get("id"))
        if what == "create":
            return packops.create(body, use_it=bool(body.get("use")))
        if what == "edit":
            return packops.edit_pack(body)
        if what == "copy":
            return packops.copy_mine(body.get("id"), body.get("new_id"))
        if what == "update":
            return packops.update()
        if what == "remove":
            packops.remove(body.get("id"))
            return {"removed": body.get("id")}
        if what == "article":
            return packops.set_article(body.get("slug") or body.get("title"), None if body.get("remove") else str(body.get("text") or ""))
        if what == "part":
            return packops.set_part(body.get("id"), None if body.get("remove") else body)
        raise HttpError(404, "Unknown endpoint")

    def _blob(self, key, name, size):
        blobs = store.BLOBS()
        if size > INLINE_LIMIT or self.query.get("redirect") == "1":
            url = blobs.download_url(key, name)
            if url:
                return self._redirect(url)
        data = blobs.get(key)
        if data is None:
            raise HttpError(404, "The file is missing from storage.")
        self._file_bytes(data, name)

    # ------------------------------------------------------------ POST / PUT / PATCH / DELETE
    def _post(self):
        path = self.route
        if path == "/mcp":
            return self._mcp()
        if path == "/oauth/register":
            return self._oauth_register()
        if path == "/oauth/authorize":
            return self._authorize_submit()
        if path == "/oauth/token":
            return self._oauth_token()
        if path == "/oauth/revoke":
            return self._send(200, b"", "text/plain", _cors())
        if path == "/auth/login":
            return self._login()
        if path == "/auth/logout":
            return self._json({"ok": True}, extra={"Set-Cookie": self._set_cookie("", 0)})
        if path == "/auth/token":
            return self._token_login()
        if not path.startswith("/api/"):
            raise HttpError(404, "Unknown endpoint")
        user, how = self._who(need_header_for_cookie=True)
        return self._in_scope(path, lambda path: self._mutate(path, user, how))

    def _login(self):
        form = self._form()
        user = auth.login(form.get("username", ""), form.get("password", ""), self._ip())
        return self._json({"ok": True, "user": user},
                          extra={"Set-Cookie": self._set_cookie(auth.session_cookie(user), auth.SESSION_TTL)})

    def _token_login(self):
        """For `./opengarage login`: user name + password → a named personal API token."""
        form = self._form()
        user = auth.login(form.get("username", ""), form.get("password", ""), self._ip())
        token, meta = auth.create_api_token(form.get("name") or "CLI", user)
        return self._json({"token": token, "id": meta["id"], "user": user}, 201)

    def _mcp(self):
        try:
            if auth.enabled() and not (self.headers.get("Authorization") or "").lower().startswith("bearer "):
                raise self._unauthorized("MCP needs a bearer token (connect through OAuth, or use an ogg_ token).")
            self._who()
        except HttpError as exc:
            exc.headers.update(_cors())
            raise
        body = self._json_body()
        status, res = mcp.handle(body)
        if res is None:
            return self._send(202, b"", "text/plain", _cors())
        return self._json(res, status, _cors())

    # ------------------------------------------------------------ OAuth
    def _oauth_register(self):
        meta = self._json_body()
        try:
            return self._json(auth.register_client(meta if isinstance(meta, dict) else {}), 201, _cors())
        except auth.AuthError as exc:
            return self._json({"error": "invalid_redirect_uri", "error_description": str(exc)}, 400, _cors())

    def _check_authorize(self, q):
        """Validate an authorization request; returns (client, error page or None)."""
        try:
            client = auth.client(q.get("client_id", ""))
        except Exception:
            return None, "This app is not registered with the garage (unknown client)."
        if q.get("redirect_uri") not in client["redirect_uris"]:
            return None, "The redirect address does not match what the app registered."
        if q.get("response_type") != "code":
            return None, "Only the authorization-code flow is supported."
        if q.get("code_challenge_method") != "S256" or not q.get("code_challenge"):
            return None, "PKCE (S256) is required."
        return client, None

    def _authorize_page(self, q, error=""):
        if auth.misconfigured() or not auth.enabled():
            return self._html(_page("Not available", "<p>Sign-in is not set up on this garage.</p>"), 503)
        client, problem = self._check_authorize(q)
        if problem:
            return self._html(_page("Cannot connect", f"<p>{html.escape(problem)}</p>"), 400)
        user = auth.user_from_session(self._cookie(auth.COOKIE) or "")
        hidden = "".join(f'<input type="hidden" name="{html.escape(k)}" value="{html.escape(v)}">'
                         for k, v in q.items() if k in ("client_id", "redirect_uri", "response_type", "state",
                                                        "code_challenge", "code_challenge_method", "scope",
                                                        "resource"))
        consent = auth.sign("consent", {"c": q.get("client_id", "")[-24:], "s": self._session_tag()}, 600)
        who = (f"<p class=muted>Signed in as <b>{html.escape(user)}</b>.</p>" if user else
               '<label>User name<input name="username" autocomplete="username" required autofocus></label>'
               '<label>Password<input name="password" type="password" autocomplete="current-password" required></label>')
        body = (f"<p><b>{html.escape(client['name'])}</b> wants to read and update the records, articles and "
                f"dashboard of every vehicle in your garage.</p>"
                f'<p class=muted>It will be sent back to {html.escape(urlparse(q["redirect_uri"]).netloc or q["redirect_uri"])}.</p>'
                + (f'<p class=err>{html.escape(error)}</p>' if error else "") +
                f'<form method="post" action="/oauth/authorize">{hidden}'
                f'<input type="hidden" name="consent" value="{html.escape(consent)}">{who}'
                '<div class=row><button name="decision" value="deny" class=ghost>Deny</button>'
                '<button name="decision" value="allow">Allow</button></div></form>')
        return self._html(_page("Connect an app to your garage", body))

    def _authorize_submit(self):
        form = self._form()
        q = {k: v for k, v in form.items() if k not in ("username", "password", "decision", "consent")}
        client, problem = self._check_authorize(q)
        if problem:
            return self._html(_page("Cannot connect", f"<p>{html.escape(problem)}</p>"), 400)
        try:
            seal = auth.unsign("consent", form.get("consent", ""))
            if seal.get("s") != self._session_tag() or seal.get("c") != q["client_id"][-24:]:
                raise auth.AuthError("mismatch")
        except auth.AuthError:
            return self._authorize_page(q, "That form expired. Try again.")
        back = q["redirect_uri"]
        sep = "&" if "?" in back else "?"
        state = {"state": q["state"]} if q.get("state") else {}
        if form.get("decision") != "allow":
            return self._redirect(back + sep + urlencode({"error": "access_denied", **state}))
        user = auth.user_from_session(self._cookie(auth.COOKIE) or "")
        extra = {}
        if not user:
            try:
                user = auth.login(form.get("username", ""), form.get("password", ""), self._ip())
            except auth.AuthError as exc:
                return self._authorize_page(q, str(exc))
            extra["Set-Cookie"] = self._set_cookie(auth.session_cookie(user), auth.SESSION_TTL)
        code = auth.issue_code(q["client_id"], back, q["code_challenge"], user,
                               q.get("resource") or f"{self._base_url()}/mcp")
        return self._redirect(back + sep + urlencode({"code": code, **state}), extra)

    def _oauth_token(self):
        form = self._form()
        try:
            if form.get("grant_type") == "authorization_code":
                tokens = auth.exchange_code(form.get("code", ""), form.get("client_id", ""),
                                            form.get("redirect_uri", ""), form.get("code_verifier", ""))
            elif form.get("grant_type") == "refresh_token":
                tokens = auth.refresh(form.get("refresh_token", ""))
            else:
                return self._json({"error": "unsupported_grant_type"}, 400, _cors())
        except auth.AuthError as exc:
            return self._json({"error": "invalid_grant", "error_description": str(exc)}, 400, _cors())
        return self._json(tokens, 200, _cors())

    def _writable(self, asked):
        """Refuse a manual for an archived vehicle, unless the whole garage is being copied here with `push`."""
        vid, idx = fleet.current()
        store.load()
        if not asked.get("copy") and fleet.row(idx, vid)["archived"]:
            raise store.GarageError(f"{vid} is archived, so it is read-only.")

    # ------------------------------------------------------------ data changes
    def _owner_only(self, how, what):
        """Connected apps (AI assistants) work on records; they don't get to take whole vehicles away."""
        if how == "oauth":
            raise HttpError(403, f"A connected app can't {what}. The owner does that in the dashboard or on the command line.")

    def _vehicles(self, parts, body, method, how):
        """/api/vehicles: add one, or rename, archive, restore or remove one."""
        if len(parts) == 2 and method == "POST":
            new = body.get("new") if isinstance(body.get("new"), dict) else None
            settings = {k: body[k] for k in (*store.SETTING_KEYS, "currency") if body.get(k)}
            return packops.add_vehicle(body.get("pack"), new, nickname=body.get("nickname") or "", vid=body.get("id") or None,
                                       settings=settings, reading=body.get("reading"))
        vid = store.check_vehicle_id(parts[2]) if len(parts) > 2 else None
        if len(parts) == 3 and method in ("PUT", "PATCH"):
            return fleet.rename(vid, body.get("name") or "")
        if len(parts) == 4 and method == "POST" and parts[3] in ("archive", "restore"):
            (fleet.archive if parts[3] == "archive" else fleet.restore)(vid)
            return {"id": vid, "done": parts[3]}
        if len(parts) == 4 and method == "POST" and parts[3] == "remove":
            self._owner_only(how, "remove a vehicle")
            return fleet.remove(vid, body.get("confirm"))
        raise store.GarageError("Unknown endpoint.")

    def _mutate(self, path, user, how):
        parts = [p for p in path.strip("/").split("/")]
        query, method = self.query, self.command
        res = parts[1] if len(parts) > 1 else ""

        if res == "cli" and method == "POST":
            body = self._json_body()
            from . import cli
            code, out, err = cli.run_captured(body.get("argv") or [], colour=bool(body.get("colour")), via="mcp" if how == "oauth" else "cli")
            return self._json({"code": code, "stdout": out, "stderr": err})

        if res == "access" and method == "POST":
            if not auth.enabled():
                raise store.GarageError("Sign-in is not set up, so there are no tokens to make.")
            token, meta = auth.create_api_token(self._json_body().get("name") or "token", user)
            return self._json({"token": token, **meta}, 201)
        if res == "access" and method == "DELETE" and len(parts) == 3:
            return self._json(auth.revoke(parts[2]))

        if res == "upload" and method == "POST":
            data = self._body(INLINE_LIMIT)
            if not data:
                raise store.GarageError("The upload was empty.")
            if query.get("manual") == "1":
                name = store.plain_name(query.get("name") or "manual.pdf")
                self._writable(query)
                if name.lower().endswith(".txt"):           # text extracted by the CLI for a manual
                    key = f"{store.folder('manuals')}/{name}"
                    store.BLOBS().put(key, data, "text/plain")
                    return self._json({"manual": key, "searchable_text": True}, 201)
                return self._json(kb.add_manual(name, data), 201)
            if query.get("stored"):                          # `./opengarage push`: the file for an existing document
                stored, db = query["stored"], store.load()
                doc = next((d for d in db["documents"] if d["stored"] == stored), None)
                if not doc:
                    raise store.GarageError("No document uses that stored name.")
                store.BLOBS().put(store.document_key(db, stored), data, doc.get("mime") or "application/octet-stream")
                return self._json({"ok": True, "stored": stored}, 201)
            with store.edit() as db:
                doc = store.add_document(db, query.get("name") or "upload", data=data,
                                         category=query.get("category") or "other",
                                         link=query.get("link") or None, date=query.get("date") or None,
                                         notes=query.get("notes", ""))
            return self._json(doc, 201)

        if res == "upload-url" and method == "POST":
            # Big file: hand out a signed link straight to the blob store (Vercel), or null locally.
            body = self._json_body()
            size = int(body.get("size") or 0)
            if not store.BLOBS().hosted:      # local disk: no size limit, send it through /api/upload
                return self._json({"upload": None})
            if body.get("manual"):
                self._writable(body)
                key, ctype = f"{store.folder('manuals')}/{store.plain_name(body.get('name') or 'manual.pdf')}", "application/pdf"
                up = store.BLOBS().upload_url(key, ctype, size + 1024, overwrite=True)
                return self._json({"upload": up, "key": key})
            if body.get("stored"):
                stored, db = str(body["stored"]), store.load()
                if not any(d["stored"] == stored for d in db["documents"]):
                    raise store.GarageError("No document uses that stored name.")
                ctype = mimetypes.guess_type(stored)[0] or "application/octet-stream"
                return self._json({"upload": store.BLOBS().upload_url(store.document_key(db, stored), ctype, size + 1024,
                                                                  overwrite=True),
                                   "stored": stored})
            with store.edit() as db:
                slot = store.plan_document(db, body.get("name"))
            ctype = mimetypes.guess_type(slot["stored"])[0] or "application/octet-stream"
            up = store.BLOBS().upload_url(store.document_key(db, slot["stored"]), ctype, size + 1024)
            return self._json({"upload": up, "stored": slot["stored"]})

        if res == "upload-complete" and method == "POST":
            body = self._json_body()
            stored = str(body.get("stored") or "")
            if not store.BLOBS().exists(store.document_key(store.load(), stored)):
                raise store.GarageError("The file did not arrive in storage; upload it again.")
            with store.edit() as db:
                doc = store.add_document(db, body.get("name") or stored, category=body.get("category") or "other",
                                         link=body.get("link") or None, date=body.get("date") or None,
                                         notes=body.get("notes", ""), presized=int(body.get("size") or 0),
                                         stored_as=stored)
            return self._json(doc, 201)

        if res == "import" and method == "POST":
            self._owner_only(how, "replace the whole garage")
            fleet.replace_all(self._json_body())
            return self._json({"ok": True})

        if res == "pack" and len(parts) == 3 and method == "POST":
            return self._json(self._pack_post(parts[2], query), 201)

        body = self._json_body() if method != "DELETE" else {}
        if not isinstance(body, dict):
            raise store.GarageError("Request body must be a JSON object.")
        if res == "vehicles":
            return self._json(self._vehicles(parts, body, method, how), 201 if method == "POST" else 200)
        if res == "calendar" and len(parts) == 2 and method == "POST":
            return self._json({"key": fleet.calendar_key(reset=bool(body.get("reset")))}, 201)
        if res == "settings" and method in ("PUT", "PATCH"):       # under /api/v/<id>/ they are that vehicle's own
            fields = {k: body[k] for k in (*store.SETTING_KEYS, "currency") if k in body}
            if not store.asked_for():
                return self._json(fleet.set_defaults(fields))
            with store.edit() as db:
                return self._json(store.set_settings(db, fields))
        with store.edit() as db:
            if res == "vehicle" and method in ("PUT", "PATCH"):
                out = store.set_vehicle(db, body)
            elif res == "reading" and method == "POST":
                out = store.set_reading(db, body.get("value"), body.get("date"))
            elif res == "focus" and method == "POST":
                steps = body.get("steps") or [{"part": body.get("part"), "note": body.get("note")}]
                out = store.set_focus(db, steps, body.get("title", ""))
            elif res == "focus" and method == "DELETE":
                store.clear_focus(db)
                out = {"ok": True}
            elif res == "parts" and len(parts) == 4 and parts[3] == "text" and method in ("PUT", "PATCH"):
                out = store.set_part_override(db, parts[2], body)
            elif res == "parts" and len(parts) == 3 and method in ("PUT", "PATCH"):
                out = store.set_part_status(db, parts[2], body.get("status"), body.get("note", ""),
                                            body.get("date"))
            elif res == "schedule" and len(parts) == 3 and method in ("PUT", "PATCH"):
                out = store.set_schedule_override(db, parts[2], body)
            elif res == "schedule" and len(parts) == 3 and method == "DELETE":
                store.reset_schedule_override(db, parts[2])
                out = {"ok": True}
            elif res == "fitted" and len(parts) == 3 and method in ("PUT", "PATCH"):
                out = mods.set_fitted(db, parts[2], body.get("mod"), body.get("colour"))
            elif res == "standard" and len(parts) == 2 and method in ("PUT", "PATCH"):
                out = mods.set_standard(db, body)
            elif res in store.COLLECTIONS and len(parts) == 2 and method == "POST":
                out = _create(db, res, body)
            elif res in store.COLLECTIONS and len(parts) == 3 and method in ("PATCH", "PUT"):
                if res not in _UPDATERS:
                    raise store.GarageError(f"Can't edit {res}.")
                out = _UPDATERS[res](db, parts[2], body)
            elif res in store.COLLECTIONS and len(parts) == 3 and method == "DELETE":
                store.find(db, res, parts[2])
                out = store.delete(db, parts[2])
            elif res == "issues" and len(parts) == 4 and method == "POST" and parts[3] == "resolve":
                out = store.resolve_issue(db, parts[2], record=body.get("record") or None,
                                          date=body.get("date"), note=body.get("note"),
                                          status=body.get("status") or "fixed")
            elif res == "issues" and len(parts) == 4 and method == "POST" and parts[3] == "note":
                out = store.note_issue(db, parts[2], body.get("text"), body.get("date"))
            elif res == "loans" and len(parts) == 5 and method == "POST" and parts[3] == "steps":
                out = finance.step(db, parts[2], parts[4], body.get("done", True), body.get("date"),
                                   body.get("title"))
            elif res == "loans" and len(parts) == 5 and method in ("PUT", "PATCH") and parts[3] == "instalments":
                out = finance.set_instalment(db, parts[2], parts[4], body.get("amount"), body.get("due"))
            elif res == "renewals" and len(parts) == 3 and method in ("POST", "PUT"):
                out = store.set_renewal(db, parts[2], body.get("expires"), provider=body.get("provider"),
                                        ref=body.get("ref"), notes=body.get("notes"))
            elif res == "reminders" and len(parts) == 4 and method == "POST" and parts[3] == "done":
                rem, follow = store.complete_reminder(db, parts[2], body.get("date"))
                out = {"reminder": rem, "next": follow}
            else:
                raise store.GarageError("Unknown endpoint.")
        return self._json(out, 201 if method == "POST" else 200)


def _cors():
    return {"Access-Control-Allow-Origin": "*", "Access-Control-Expose-Headers": "WWW-Authenticate, Mcp-Session-Id"}


def _page(title, body):
    return f"""<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>{html.escape(title)} · {html.escape(brand.NAME)}</title>
<style>
body{{margin:0;min-height:100vh;display:grid;place-items:center;background:#0e1115;color:#e6e9ee;
font:15px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",Inter,sans-serif}}
.card{{width:min(420px,92vw);background:#151a20;border:1px solid #262d36;border-radius:14px;padding:28px}}
h1{{font-size:19px;margin:0 0 14px}}
label{{display:block;margin:12px 0 0;color:#aab2bd;font-size:13px}}
input{{display:block;width:100%;box-sizing:border-box;margin-top:5px;padding:10px 12px;border-radius:9px;
border:1px solid #303844;background:#0e1115;color:#e6e9ee;font:inherit}}
.row{{display:flex;gap:10px;justify-content:flex-end;margin-top:20px}}
button{{padding:9px 18px;border-radius:9px;border:0;background:#4da3ff;color:#06121f;font-weight:600;font:inherit;cursor:pointer}}
button.ghost{{background:transparent;color:#aab2bd;border:1px solid #303844}}
.muted{{color:#8b95a3;font-size:13px}} .err{{color:#ff6b6b}}
</style></head><body><div class="card">
<h1>{html.escape(title)}</h1>{body}</div></body></html>"""


def _app():
    return {"name": brand.NAME, "short": brand.SHORT, "cli": brand.CLI, "version": brand.VERSION, "tagline": brand.TAGLINE}


def _manifest():
    icon = lambda name, size, kind="image/png", purpose="any": {   # noqa: E731
        "src": f"/icons/{name}", "sizes": size, "type": kind, "purpose": purpose}
    small = [{"src": "/icons/icon-192.png", "sizes": "192x192"}]
    return {"id": "/", "name": brand.NAME, "short_name": brand.SHORT, "description": brand.TAGLINE + ".",
            "start_url": "/", "scope": "/", "display": "standalone", "orientation": "any",
            "background_color": "#0b0d10", "theme_color": "#13161b", "categories": ["utilities", "productivity"], "lang": "en",
            "icons": [icon("icon-192.png", "192x192"), icon("icon-512.png", "512x512"),
                      icon("maskable-192.png", "192x192", purpose="maskable"), icon("maskable-512.png", "512x512", purpose="maskable"),
                      icon("icon.svg", "any", "image/svg+xml")],
            "shortcuts": [{"name": n, "url": f"/#/go/{u}", "icons": small} for n, u in
                          (("Fuel and charging", "fuel"), ("Issues", "issues"), ("Service schedule", "schedule"), ("Finance", "finance"))]}


def is_loopback(host: str) -> bool:
    """True only for addresses that nobody else can reach."""
    import ipaddress
    if host == "localhost":
        return True
    try:
        return ipaddress.ip_address(host).is_loopback
    except ValueError:
        return False


def serve(port: int | None = None, host: str | None = None):
    host = host or os.environ.get("OPENGARAGE_HOST") or "127.0.0.1"
    port = PORT if port is None else port
    problem = auth.misconfigured()
    if problem:
        sys.exit(problem)
    if not is_loopback(host) and not auth.enabled():
        sys.exit(f"Refusing to listen on {host}: other computers could open your garage without signing in.\n"
                 f"Run `{brand.CLI} auth init` and set the three values it prints, or leave out --host.")
    try:
        server = _server_class(host)((host, port), Handler)
    except OSError as exc:
        if exc.errno != errno.EADDRINUSE:
            raise
        sys.exit(f"Port {port} is already in use. {brand.NAME} may be running in another window: open http://127.0.0.1:{port} to see. "
                 f"To use another port: {brand.CLI} serve --port {port + 1}")
    shown = "127.0.0.1" if host in ("0.0.0.0", "::") else f"[{host}]" if ":" in host else host
    print(f"{brand.NAME} → http://{shown}:{server.server_address[1]}"
          + ("  (sign-in on)" if auth.enabled() else "") + "  (Ctrl+C to stop)", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nStopped.")


def _server_class(host):
    import socket
    if ":" not in host:
        return ThreadingHTTPServer
    return type("Server6", (ThreadingHTTPServer,), {"address_family": socket.AF_INET6})


if __name__ == "__main__":
    serve(int(sys.argv[1]) if len(sys.argv) > 1 else PORT)
