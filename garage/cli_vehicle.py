"""`setup`, `settings`, `vehicle …` (the owner's vehicles) and `pack …` (choosing, making, sharing and updating packs)."""
from __future__ import annotations

import json
import os
import re
import sys
from pathlib import Path

from . import brand, cli, fleet, kinds, makepack, packops, packs, store, units
from .packs import PackError

CLI = brand.CLI

# (field, question, hint) asked by the interactive setup, in order
NAMES = [("make", "Make", "e.g. Toyota or Honda"), ("model", "Model", "e.g. Corolla or CB125F"),
         ("generation", "Generation or frame code", "Enter to skip"),
         ("year_from", "First model year", "e.g. 2019"), ("year_to", "Last model year", "Enter if still on sale")]
SIZES = {
    "car": [("length", "Length in mm", ""), ("width", "Width in mm, without mirrors", ""), ("height", "Height in mm", ""),
            ("wheelbase", "Wheelbase in mm", ""), ("tyres_front", "Front tyre size", "e.g. 205/55 R16, Enter to skip"),
            ("tyres_rear", "Rear tyre size", "Enter if the same")],
    "motorcycle": [("length", "Length in mm", "Enter to skip"), ("wheelbase", "Wheelbase in mm", "Enter to skip"),
                   ("seat_height", "Seat height in mm", "Enter to skip"), ("tyres_front", "Front tyre size", "e.g. 110/70-17, Enter to skip"),
                   ("tyres_rear", "Rear tyre size", "Enter to skip")],
}
SOURCE = [("source_url", "Web page these figures came from", "Enter to skip")]


def _questions(fields) -> list:
    """What to ask next, given the type and fuel answered so far."""
    row = kinds.kind(fields.get("type"))
    shape, electric = row["shape"], fields.get("fuel") == "electric"
    out = []
    if electric:
        if shape == "car":
            out.append(("motors", "Driven axle", "front, rear or front,rear"))
        out.append(("capacity_kwh", "Battery size in kWh", "Enter to skip"))
    elif fields.get("fuel") != "none":
        if shape == "car":
            out += [("drive", "Driven wheels", "/".join(packs.DRIVES)),
                    ("engine_layout", "Engine position", "transverse = across the car, longitudinal = along it"),
                    ("aspiration", "Engine breathing", "/".join(packs.ASPIRATION)), ("cylinders", "Cylinders", "e.g. 4")]
        elif shape == "motorcycle":
            out += [("arrangement", "Engine", "/".join(packs.ARRANGEMENTS[:7])), ("cooling", "Cooled by", "/".join(packs.ENGINE_COOLING)),
                    ("final_drive", "Final drive", "chain, belt, shaft or cvt")]
        out.append(("displacement_cc", "Engine size in cc", "Enter to skip"))
    if not row["known"] or shape is None:
        out.append(("meter", "Do you count distance or engine hours", f"distance/hours, Enter for {row['meter']}"))
    return out + SIZES.get(shape, []) + SOURCE


def _line(r):
    y = r.get("years") or {}
    years = f"{y.get('from', '?')}–{y['to'] if y.get('to') and y.get('to') != y.get('from') else ('' if y.get('to') else 'now')}".rstrip("–")
    return [r["id"], r["name"], years, r.get("engine") or "", r.get("status") or "", r.get("source") or "", r["version"]]


def _table(rows):
    cli.table([_line(r) for r in rows], ["id", "name", "years", "engine", "status", "from", "version"])


# ------------------------------------------------------------------ setup

def _ask(question, hint="", default=""):
    tail = f" ({hint})" if hint else ""
    tail += f" [{default}]" if default else ""
    try:
        return input(f"{question}{tail}: ").strip() or default
    except EOFError:
        raise store.GarageError("Setup needs answers. Run it in a terminal, or give the flags (see --help).") from None


def _ask_all(rows, fields):
    for key, question, hint in rows:
        options = hint.split("/") if re.fullmatch(r"[a-z-]+(/[a-z-]+)+", hint) else []
        while not fields.get(key):
            fields[key] = _ask(question, hint)
            if not fields[key] or not options or fields[key].lower() in options:
                break
            print(f"  Use one of: {', '.join(options)}. Enter to skip.")
            fields[key] = ""
    return fields


def _new_fields(args) -> dict:
    return {k: getattr(args, k, None) for k in packops.FORM_KEYS if getattr(args, k, None) not in (None, "")}


def _ask_type() -> str:
    print("What kind of vehicle?")
    rows = kinds.listing()
    for n, r in enumerate(rows, 1):
        print(f"  {n}. {r['label']}" + ("" if r["shape"] else cli.col("  parts list, no 3D view", "dim")))
    answer = _ask("Number, or your own word for it", default="1")
    return rows[int(answer) - 1]["id"] if answer.isdigit() and 1 <= int(answer) <= len(rows) else makepack.slugify(answer, 30)


def _wizard_new(fields):
    print("\nYour own vehicle. Sizes come from the maker's specification page or the owner's handbook.")
    row = kinds.kind(fields["type"])
    fuel = [("fuel", "Fuel", "/".join(packs.FUELS if row["shape"] is None else packs.FUELS[:-1]))]
    body = [("body", "Body", "/".join(row["bodies"]))] if len(row["bodies"]) > 1 else []
    _ask_all(NAMES + body + fuel, fields)
    return _ask_all(_questions(fields), fields)


def _pick(text, vtype):
    """Search until the owner picks a pack; None means make a new one."""
    while True:
        found = packops.find(text, type=vtype)
        rows = found["packs"]
        if found["registry"]["error"]:
            print(cli.col(f"  (the online list can't be reached: {found['registry']['error']})", "dim"))
        if rows:
            print()
            for n, r in enumerate(rows, 1):
                bits = _line(r)
                print(f"  {n}. {bits[1]}  {cli.col(' · '.join(x for x in bits[2:6] if x), 'dim')}")
        else:
            print("  Nothing matches.")
        answer = _ask("\nNumber to use it, words to search again, or n to make your own")
        if answer.lower() in ("n", "new"):
            return None
        if answer.isdigit() and 1 <= int(answer) <= len(rows):
            return rows[int(answer) - 1]["id"]
        text = answer


def _settings_given(args) -> dict:
    out = {k: getattr(args, k, None) for k in ("country", "distance", "volume", "economy", "currency", "paperwork_label")}
    return {k: v for k, v in {**out, "steering": args.side}.items() if v is not None}


def cmd_setup(args):
    """The first vehicle and every one after it: `setup` and `vehicle add` are the same."""
    fields, settings = _new_fields(args), _settings_given(args)
    about = {"nickname": args.nickname or "", "vid": args.short_id, "reading": args.reading}
    here = fleet.index()["vehicles"]
    ask = not args.pack and not args.new and sys.stdin.isatty() and not args.json
    pack_id = args.pack
    if not ask and not args.pack and not args.new:
        if settings and args.cmd == "setup" and not here:
            return cmd_settings(args)
        raise store.GarageError(f"Give --pack ID, or --new with the vehicle's basics. List packs with `{CLI} pack search`."
                                + (f" To change country or units, use `{CLI} settings`." if settings else ""))
    if ask:
        if here:
            print("This adds another vehicle to your garage.\n")
        fields["type"] = fields.get("type") or _ask_type()
        pack_id = _pick(_ask("Which one do you have", "make, model, year or engine"), fields["type"])
        if not pack_id:
            fields = _wizard_new(fields)
        about["nickname"] = about["nickname"] or _ask("\nWhat do you call it", "Enter to use the model name")
        while not settings.get("country") and not here:
            code = _ask("Your country, as a two-letter code", "sets currency and units; Enter to skip")
            if not code or (len(code) == 2 and code.isalpha()):
                settings["country"] = code.upper()
                break
            print("  Two letters, such as GB, US or IN.")
        about["reading"] = about["reading"] or _ask("Meter reading now, km, miles or engine hours", "Enter to skip")
    res = packops.add_vehicle(pack_id, None if pack_id else fields, settings=settings, **about)
    info, vid = res["pack"], res["id"]
    more = fleet.several()
    cli.out(args, res, lambda: (
        print(f"\nAdded {res['name']} as `{vid}`, using the pack {info['name']} ({info['id']} {info['version']})."),
        info["status"] in ("draft", "starter") and print(cli.col(
            "  This pack is a start, not a full guide. Check intervals and figures against the owner's handbook.", "dim")),
        more and print(f"  Work on it with --vehicle {vid}, or choose it on this computer: {CLI} vehicle use {vid}"),
        print(f"  Open the dashboard: {CLI} serve")))


def cmd_settings(args):
    """The garage's country, currency and units; with --vehicle on the line, one vehicle's own."""
    fields = _settings_given(args)
    if args.vehicle:
        if fields:
            with store.edit() as db:
                store.set_settings(db, fields)
        db = store.load()
        own, data = store.own_settings(db), store.settings_of(db)
        rows = [[k.replace("_", " "), v or "not set", "its own" if k in own else "the garage's"] for k, v in data.items()]
        return cli.out(args, {"settings": data, "own": own}, lambda: (
            cli.table(rows, ["setting", "value", "from"]),
            print(cli.col("  Give `default` as the value to go back to the garage's.", "dim"))))
    data = fleet.set_defaults(fields) if fields else fleet.defaults()
    idx = fleet.index()
    own = {v: o for v, db in fleet.records(fleet.ids(idx), idx).items() if (o := store.own_settings(db))}
    cli.out(args, {"settings": data, "vehicles_with_their_own": own}, lambda: (
        cli.table([[k.replace("_", " "), v or "not set"] for k, v in data.items()], ["setting", "value"]),
        [print(f"  {v} has its own: " + ", ".join(f"{k} {x}" for k, x in o.items())) for v, o in own.items()]))


# ------------------------------------------------------------------ the owner's vehicles

def cmd_vehicle(args):
    act = args.action or "list"
    if act == "list":
        data = fleet.overview()
        data["chosen"] = None if cli.CAPTURED else cli.wanted_vehicle()

        def human():
            rows = [[("* " if c["id"] == data["chosen"] else "") + c["id"], c["name"], c["title"], c["meter"]["text"] or "—", c["issues"]["open"], len(c["due"]),
                     ("archived " + c["archived"]) if c["archived"] else ""] for c in data["vehicles"] + data["archived"]]
            cli.table(rows, ["id", "name", "vehicle", "meter", "open issues", "due", ""])
            if any(c["id"] == data["chosen"] for c in data["vehicles"]):
                print(cli.col("  * chosen on this computer", "dim"))
            for r in data["removed"]:
                print(cli.col(f"  In the trash since {r['removed'][:10]}: {r['id']} ({r['name']}). `{CLI} vehicle restore {r['id']}` brings it back.", "dim"))
            if not rows:
                print(f"  Add your first with `{CLI} setup`.")
        return cli.out(args, data, human)
    if act == "add":
        return cmd_setup(args)
    if act == "use":
        return use_vehicle(args, [c["id"] for c in fleet.overview()["vehicles"]] if not cli.CAPTURED else [])
    if act == "rename":
        res = fleet.rename(args.id, " ".join(args.name))
        return cli.out(args, res, lambda: print(f"{res['id']} is now called {res['name']}. Its id stays {res['id']}."))
    if act == "archive":
        fleet.archive(args.id)
        return cli.out(args, {"archived": args.id}, lambda: print(
            f"{args.id} is archived: you can still read it, it can't be changed, and it sends no alerts. `{CLI} vehicle restore {args.id}` brings it back."))
    if act == "restore":
        fleet.restore(args.id)
        return cli.out(args, {"restored": args.id}, lambda: print(f"{args.id} is back in use."))
    # remove
    if cli.CAPTURED == "mcp":
        raise store.GarageError("Removing a vehicle can't be done from here. The owner does it in the dashboard or on the command line. "
                                "Archiving is possible: vehicle archive ID.")
    vid = fleet.row(fleet.index(), args.id)["id"]
    if not args.yes:
        raise store.GarageError(f"This takes {vid} and all its records out of the garage. Usually `{CLI} vehicle archive {vid}` is what you want. "
                                "If you are sure, add --yes. The data goes to a trash folder, not away for good.")
    gone = fleet.remove(vid, vid)
    cli.out(args, gone, lambda: print(f"Removed {gone['name']} ({vid}). Its data is in {'' if store.KV().hosted else 'data/'}{gone['place']}; "
                                      f"`{CLI} vehicle restore {vid}` brings it back."))


def use_vehicle(args, known: list):
    """Remember a choice in this computer's config folder. Never on the server: other clients must not notice."""
    if cli.CAPTURED:
        raise store.GarageError("`vehicle use` is a choice on your own computer. Here, name the vehicle each time.")
    if args.clear or not args.id:
        if not args.clear:
            raise store.GarageError(f"Give a vehicle id, or --clear to forget the choice. See `{CLI} vehicle list`.")
        cli.save_choice(None)
        return cli.out(args, {"chosen": None}, lambda: print("No vehicle is chosen on this computer now."))
    vid = store.check_vehicle_id(args.id)
    if vid not in known:
        raise store.GarageError(f"There is no vehicle '{vid}' in use here. There is: {', '.join(known) or 'none yet'}.")
    cli.save_choice(vid)
    other = os.environ.get("OPENGARAGE_VEHICLE")
    cli.out(args, {"chosen": vid}, lambda: (print(f"Commands on this computer now work on {vid}."),
                                            other and other != vid and print(cli.col(f"  OPENGARAGE_VEHICLE={other} is set and goes first.", "yellow"))))


# ------------------------------------------------------------------ files

def read_path(path) -> dict:
    """The files of a pack folder or zip on this computer."""
    p = cli.own_path(path)
    if p.is_dir():
        return packs.read_folder(p)
    if not p.is_file():
        raise PackError(f"Nothing at {p}.")
    if p.stat().st_size > packs.LIMITS["zip"]:
        raise PackError(f"The zip is too big (the limit is {packs.LIMITS['zip'] // packs.MB} MB).")
    return packs.read_zip(p.read_bytes())


def export_files(args, files, secrets=None):
    res = makepack.write_out(files, cli.own_path(args.out or "pack-export"))
    cli.out(args, {k: str(v) for k, v in res.items()}, lambda: (
        print(f"Wrote {res['folder']}/"), print(f"Wrote {res['zip']} ({res['size'] / 1024:.0f} KB)"),
        print(cli.col(f"  The vehicle definition only, none of your own data. To install it elsewhere: {CLI} pack install {res['zip'].name}", "dim"))))


def publish_files(args, files, secrets):
    files = makepack.ready_to_publish(files, args.contributor or "")
    rev = makepack.review(files, secrets)
    info = json.loads(files["vehicle.json"])
    if args.json:
        return _publish_json(args, files, rev, info)
    print(cli.col(f"{info['name']}  ({info['id']} {info['version']})", "bold"))
    print("These files, and nothing else, would be shared:")
    cli.table([[f["name"], f"{f['size']:,} bytes"] for f in rev["files"]], ["file", "size"])
    if not args.brief:
        for name, data in sorted(files.items()):
            print(cli.col(f"\n--- {name} ---", "bold"))
            print("(3D model, binary)" if name.endswith(".glb") else data.decode("utf-8"))
        print()
    for e in rev["errors"]:
        print(cli.col(f"✗ {e}", "red"))
    for w in rev["warnings"]:
        print(cli.col(f"! {w}", "yellow"))
    for h in rev["private"]:
        print(cli.col(f"{'✗' if h['sure'] else '!'} {h['file']} line {h['line']}: looks like a {h['kind']}: {h['text']}" if not h["sure"]
                      else f"✗ {h['file']} line {h['line']} contains {h['kind']}: {h['text']}", "red" if h["sure"] else "yellow"))
    if rev["blocked"]:
        raise PackError("Not prepared: fix the lines marked ✗ first.")
    if rev["private"]:
        print("Check the lines marked ! above. They may be harmless, but they look like personal details.")
    if not args.yes:
        if not sys.stdin.isatty():
            print(f"\nNothing written. When you have read the files, run the same command with --yes.")
            return
        if input("\nHave you read the files and are they right to share? (yes/no): ").strip().lower() not in ("y", "yes"):
            return print("Nothing written.")
    res = makepack.write_out(files, cli.own_path(args.out or "pack-export"))
    print(f"\nWrote {res['folder']}/ and {res['zip'].name}. Nothing has been sent anywhere.")
    print("To share it, open a pull request:")
    for n, step in enumerate(makepack.pull_request_steps(info, res["folder"]), 1):
        print(f"  {n}. {step}")


def _publish_json(args, files, rev, info):
    out = {**rev, "written": None}
    if args.yes and not rev["blocked"]:
        res = makepack.write_out(files, cli.own_path(args.out or "pack-export"))
        out["written"] = {k: str(v) for k, v in res.items()}
        out["steps"] = makepack.pull_request_steps(info, res["folder"])
    print(json.dumps(out, indent=2, ensure_ascii=False))
    if rev["blocked"]:
        raise SystemExit(1)


# ------------------------------------------------------------------ vehicle packs

def _changes(ch):
    if not ch:
        return
    for i in ch["intervals"]:
        def say(v):
            return "new" if v is None else " / ".join(x for x in (cli.use(v[0]) if v[0] else "", f"{v[1]} months" if v[1] else "") if x) or "by condition"
        print(f"  {i['id']}: {say(i['before'])} → {say(i['after'])}"
              + (cli.col("  (you set your own interval, which stays)", "dim") if i["yours"] else ""))
    for key, label in (("items_removed", "Service items gone"), ("parts_added", "New parts"), ("parts_removed", "Parts gone")):
        if ch[key]:
            print(f"  {label}: {', '.join(ch[key])}")


def cmd_pack(args):
    act = args.action or "status"
    if act == "status":
        db = store.load()
        st = store.pack_status(db)
        return cli.out(args, st, lambda: (
            print(cli.col(st.get("name", st["id"]), "bold") + cli.col(f"  {st['id']} {st['version']}", "dim")),
            print(cli.col(f"  ✗ {st['error']}", "red")) if st.get("error") else
            print(f"  {st['status']} pack, {st['origin']} · {st['engine']} · your changes: "
                  f"{st['edits']['schedule']} service items, {st['edits']['parts']} parts")))
    if act in ("list", "search"):
        text = " ".join(getattr(args, "text", None) or [])
        filters = {k: getattr(args, k, None) or ("" if k != "year" else None) for k in ("type", "make", "model", "year", "engine", "fuel")}
        found = packops.find(text, online=not getattr(args, "offline", False) and act == "search", **filters)

        def human():
            _table(found["packs"])
            for r in found["broken"]:
                print(cli.col(f"  ✗ {r['id']}: {r['error']}", "red"))
            reg = found["registry"]
            if act == "search":
                print(cli.col("  " + (f"The online list can't be reached: {reg['error']}" if reg["error"] else
                                      "Includes the online list." if reg["url"] else
                                      "Bundled packs only: no online list is set up (OPENGARAGE_REGISTRY_URL)."), "dim"))
            print(cli.col(f"  Use one: {CLI} vehicle add --pack <id>. Not there? {CLI} vehicle add --new …", "dim"))
        return cli.out(args, found, human)
    if act == "templates":
        rows = packops.templates()
        return cli.out(args, rows, lambda: _table(rows))
    if act == "show":
        p = store.library().get(args.id) if args.id else store.pack()
        data = {**p.info, "source": p.source, "parts": len(p.parts["parts"]), "items": len(p.schedule["items"]), "articles": sorted(p.articles)}
        return cli.out(args, data, lambda: print(json.dumps(data, indent=1, ensure_ascii=False)))
    if act == "use":
        st = packops.use(args.id)
        return cli.out(args, st, lambda: print(f"Now using {st['name']} ({st['id']} {st['version']})."))
    if act == "create":
        res = packops.create(_new_fields(args), use_it=args.use)
        return cli.out(args, res, lambda: (print(f"Created {res['id']} {res['version']}."), print(cli.col(
            f"  Edit it on the Vehicle page or in {store.DATA / 'vehicles' / res['id']}/. Share it with: {CLI} pack publish {res['id']}", "dim"))))
    if act == "edit":
        st = packops.edit_pack(_new_fields(args))
        return cli.out(args, st, lambda: print(f"Saved {st['id']} {st['version']}."))
    if act == "copy":
        st = packops.copy_mine(args.id, args.new_id)
        return cli.out(args, st, lambda: print(f"{st['id']} {st['version']} is now your own copy. Your changes are written into it."))
    if act == "article":
        res = packops.set_article(args.slug, None if args.remove else read_text(args.file))
        return cli.out(args, res, lambda: print(("Removed " if res["removed"] else "Saved ") + res["slug"] + "."))
    if act == "part":
        res = packops.set_part(args.part_id, None if args.remove else {k: getattr(args, k) for k in ("name", "system", "summary", "learn", "watch", "service")})
        return cli.out(args, res, lambda: print(("Removed " if res["removed"] else "Added ") + res["part"] + "."))
    if act == "install":
        p = packops.install_files(read_path(args.what)) if not cli.CAPTURED and Path(args.what).expanduser().exists() else packops.install(args.what)
        res = p.summary()
        return cli.out(args, res, lambda: print(f"Installed {res['id']} {res['version']}. Use it with: {CLI} vehicle add --pack {res['id']}"))
    if act == "update":
        res = packops.check_update() if args.check else packops.update()

        def human():
            if not res["from"]:
                print(res["note"] or f"{res['id']} {res['using']} is the newest version here.")
            else:
                print(f"{res['id']} {res['using']} → {res['latest']}" + ("" if args.check else ". Your own changes were kept."))
                _changes(res["changes"])
        return cli.out(args, res, human)
    if act == "remove":
        packops.remove(args.id)
        return cli.out(args, {"removed": args.id}, lambda: print(f"Removed {args.id}."))
    if act == "validate":
        return _validate(args)
    files = packops.export(args.id, args.with_my_edits)
    if act == "export":
        return export_files(args, files)
    return publish_files(args, files, packops.secrets())


def read_text(path):
    if not path:
        raise store.GarageError("Give the Markdown file.")
    p = cli.own_path(path)
    if not p.is_file() or p.stat().st_size > packs.LIMITS["md"]:
        raise store.GarageError(f"{p} is not a readable Markdown file of at most {packs.LIMITS['md'] // 1024} KB.")
    return p.read_text(encoding="utf-8")


def _validate(args):
    """Check packs by path. With no path, every pack in vehicles/."""
    paths = [cli.own_path(p) for p in args.path] or sorted(p.parent for p in packs.BUNDLED.glob("*/*/*/vehicle.json"))
    results, bad = [], False
    for path in paths:
        try:
            files = read_path(path)
            expect = None
            if path.is_dir() and path.resolve().parents[2].name == "vehicles":
                expect = "/".join(path.resolve().parts[-3:])
            rep = packs.validate(files, expect)
            errors, warnings = rep.errors, rep.warnings
            errors += [f"{h['file']} line {h['line']}: looks like a {h['kind']}: {h['text']}"
                       for h in makepack.scan_private(files) if h["kind"] in ("VIN", "email")]
        except PackError as exc:
            errors, warnings = [str(exc), *exc.problems], []
        results.append({"path": str(path), "ok": not errors, "errors": errors, "warnings": warnings})
        bad = bad or bool(errors)

    def human():
        for r in results:
            print((cli.col("✓", "green") if r["ok"] else cli.col("✗", "red")) + f" {r['path']}")
            for e in r["errors"]:
                print(cli.col(f"    error: {e}", "red"))
            for w in r["warnings"]:
                print(cli.col(f"    note: {w}", "yellow"))
    cli.out(args, results, human)
    if bad:
        raise SystemExit(1)


# ------------------------------------------------------------------ flags

def _vehicle_flags(a):
    g = a.add_argument_group("the vehicle")
    g.add_argument("--type", help=f"{', '.join(kinds.KINDS)}, or your own word (default car)")
    g.add_argument("--meter", choices=kinds.METERS, help="what intervals count: distance or engine hours")
    for flag in ("make", "model", "generation", "name"):
        g.add_argument(f"--{flag}")
    g.add_argument("--year-from", type=int); g.add_argument("--year-to", type=int)
    g.add_argument("--body", choices=sorted({*kinds.CAR_BODIES, *kinds.BIKE_BODIES})); g.add_argument("--fuel", choices=packs.FUELS)
    g.add_argument("--drive", choices=packs.DRIVES)
    g.add_argument("--engine-layout", choices=packs.ENGINE_LAYOUTS, help="transverse = across the vehicle, longitudinal = along it")
    g.add_argument("--motors", help="electric vehicles: front, rear or front,rear")
    g.add_argument("--arrangement", choices=packs.ARRANGEMENTS); g.add_argument("--cooling", choices=packs.ENGINE_COOLING)
    g.add_argument("--final-drive", choices=packs.FINAL_DRIVES)
    g.add_argument("--aspiration", choices=packs.ASPIRATION); g.add_argument("--cylinders", type=int)
    g.add_argument("--displacement-cc", type=int); g.add_argument("--engine", help="short description, e.g. '1.8 L four-cylinder petrol'")
    g.add_argument("--engine-code"); g.add_argument("--power-kw"); g.add_argument("--torque-nm"); g.add_argument("--transmission")
    g.add_argument("--capacity-kwh"); g.add_argument("--range-km"); g.add_argument("--charge-port", choices=packs.CHARGE_PORTS)
    g.add_argument("--doors", type=int); g.add_argument("--seats", type=int)
    g.add_argument("--grille", choices=["single", "twin", "closed"])
    g.add_argument("--steering", help="sides it was sold with: left, right or left,right")
    g.add_argument("--fuel-filler-side", choices=packs.SIDES); g.add_argument("--tailpipe-side", choices=packs.SIDES)
    g.add_argument("--battery-12v", choices=["engine-bay", "boot", "under-seat"])
    g.add_argument("--tyres-front", help="e.g. 205/55R16"); g.add_argument("--tyres-rear")
    for key, need, *_ in packs.DIMENSIONS:
        g.add_argument(f"--{key.replace('_', '-')}", help="mm" + (" (needed for a car, van or pickup)" if need else ""))
    g.add_argument("--markets", help="comma-separated"); g.add_argument("--contributor", help="your name or handle, as you want it shown")
    g.add_argument("--source-url", help="the page the figures came from"); g.add_argument("--source-title")
    g.add_argument("--id", dest="id", help="type/make/model-generation; made from the names if you leave it out")


def _setting_flags(a, reset=False):
    more = ["default"] if reset else []
    a.add_argument("--country", help="two-letter code; sets currency, units and steering side")
    a.add_argument("--distance", choices=[*units.DISTANCES, *more]); a.add_argument("--volume", choices=[*units.VOLUMES, *more])
    a.add_argument("--economy", choices=[*units.ECONOMIES, *more]); a.add_argument("--currency", help="three-letter code")
    a.add_argument("--side", choices=[*units.STEERING, *more], help="which side your steering wheel is on")


def _add_flags(s):
    s.add_argument("--pack", metavar="ID", help="use this pack")
    s.add_argument("--new", action="store_true", help="create your own from a template")
    s.add_argument("--nickname", help="what you call it")
    s.add_argument("--short-id", metavar="ID", help="the id used on the command line and in links; made from the nickname or model if you leave it out")
    s.add_argument("--reading", help="meter reading now, in your distance unit or engine hours")
    _setting_flags(s); _vehicle_flags(s)
    s.set_defaults(fn=cmd_setup)


def register(sub):
    s = sub.add_parser("setup", help="add a vehicle: choose a pack or create your own, and set units (same as `vehicle add`)")
    _add_flags(s)

    s = sub.add_parser("settings", help="country, currency and units of the garage; with --vehicle, one vehicle's own")
    _setting_flags(s, reset=True); s.add_argument("--paperwork-label", help="what the yearly registration is called where you live")
    s.set_defaults(fn=cmd_settings)

    s = sub.add_parser("vehicle", help="your vehicles: list, add, use, rename, archive, restore, remove")
    ss = s.add_subparsers(dest="action")
    ss.add_parser("list", help="every vehicle, with its id")
    _add_flags(ss.add_parser("add", help="add a vehicle, from a pack or from scratch"))
    a = ss.add_parser("use", help="choose the vehicle that commands on this computer work on"); a.add_argument("id", nargs="?")
    a.add_argument("--clear", action="store_true", help="choose none")
    a = ss.add_parser("rename", help="change its nickname; the id stays"); a.add_argument("id"); a.add_argument("name", nargs="+")
    a = ss.add_parser("archive", help="put it away: readable, no changes, no alerts"); a.add_argument("id")
    a = ss.add_parser("restore", help="bring back an archived or removed vehicle"); a.add_argument("id")
    a = ss.add_parser("remove", help="take it out of the garage; its data goes to a trash folder"); a.add_argument("id")
    a.add_argument("--yes", action="store_true", help="you are sure")
    s.set_defaults(fn=cmd_vehicle, action=None)

    s = sub.add_parser("pack", help="vehicle packs: search, use, create, install, update, validate, export, publish")
    ss = s.add_subparsers(dest="action")
    ss.add_parser("status", help="the pack a vehicle uses")
    ss.add_parser("list", help="packs on this computer")
    ss.add_parser("templates", help="templates a new pack starts from")
    a = ss.add_parser("search", help="find a pack"); a.add_argument("text", nargs="*")
    a.add_argument("--type"); a.add_argument("--make"); a.add_argument("--model"); a.add_argument("--year", type=int); a.add_argument("--engine")
    a.add_argument("--fuel", choices=packs.FUELS); a.add_argument("--offline", action="store_true", help="skip the online list")
    a = ss.add_parser("show", help="a pack's vehicle.json"); a.add_argument("id", nargs="?")
    a = ss.add_parser("use", help="switch a vehicle to another pack; its records stay"); a.add_argument("id")
    a = ss.add_parser("create", help="make a new pack from a template"); _vehicle_flags(a)
    a.add_argument("--from", dest="from", metavar="ID", help="start from this pack instead of a template")
    a.add_argument("--use", action="store_true", help="switch the vehicle to it as well")
    a = ss.add_parser("edit", help="change a pack you created"); _vehicle_flags(a)
    a = ss.add_parser("copy", help="make an editable copy of a pack, with your own changes written in")
    a.add_argument("id", nargs="?"); a.add_argument("--new-id")
    a = ss.add_parser("article", help="add or replace an article in a pack you created"); a.add_argument("slug")
    a.add_argument("file", nargs="?", help="Markdown file"); a.add_argument("--remove", action="store_true")
    a = ss.add_parser("part", help="add or remove a part in a pack you created"); a.add_argument("part_id")
    a.add_argument("--name"); a.add_argument("--system", help="group it belongs to, e.g. engine or hull")
    for flag in ("summary", "learn", "watch", "service"):
        a.add_argument(f"--{flag}")
    a.add_argument("--remove", action="store_true")
    a = ss.add_parser("install", help="install a pack from the registry, a zip or a folder"); a.add_argument("what", metavar="ID|ZIP|FOLDER")
    a = ss.add_parser("update", help="move to the newest version; your own changes stay"); a.add_argument("--check", action="store_true")
    a = ss.add_parser("remove", help="delete one of your own or installed packs"); a.add_argument("id")
    a = ss.add_parser("validate", help="check pack folders or zips (all bundled packs by default)"); a.add_argument("path", nargs="*")
    for name, text in (("export", "write the pack as a folder and a zip"),
                       ("publish", "review a pack and prepare it for a pull request; sends nothing")):
        a = ss.add_parser(name, help=text); a.add_argument("id", nargs="?")
        a.add_argument("--out", help="folder to write to (default ./pack-export)")
        a.add_argument("--with-my-edits", action="store_true", help="write your own intervals and part texts into it")
        if name == "publish":
            a.add_argument("--contributor", help="your name or handle, as you want it shown")
            a.add_argument("--yes", action="store_true", help="you have read the files; write them")
            a.add_argument("--brief", action="store_true", help="list the files without printing them")
    s.set_defaults(fn=cmd_pack, action=None)
