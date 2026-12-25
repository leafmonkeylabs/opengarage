"""What you can do with vehicle packs: find, use, create, install, update, export. Shared by the CLI and the web API."""
from __future__ import annotations

import json

from . import fleet, makepack, packs, registry, store
from .packs import PackError

# vehicle.json facts the setup form can send again when the owner edits their own vehicle
FORM_KEYS = ("type", "meter", "make", "model", "generation", "name", "year_from", "year_to", "body", "doors", "seats", "grille", "fuel",
             "drive", "engine_layout", "motors", "steering", "aspiration", "arrangement", "cooling", "final_drive", "engine", "engine_code", "cylinders",
             "displacement_cc", "power_kw", "torque_nm", "transmission", "tyres_front", "tyres_rear", "capacity_kwh",
             "usable_kwh", "range_km", "connector", "charge_port", "fuel_filler_side", "tailpipe_side", "battery_12v", "markets",
             "contributor", "source_title", "source_url", "id", "from", *(d[0] for d in packs.DIMENSIONS))


def find(text="", online=True, **filters) -> dict:
    """Packs at hand plus the registry's. A registry that can't be reached is a note, not a failure."""
    here = store.library().list()
    rows = packs.search(here, text, **filters)
    broken = [r for r in here if r.get("error")]
    out = {"packs": rows, "broken": broken, "registry": {"url": registry.url(), "error": None}}
    if online and registry.url():
        try:
            have = {(r["id"], r["version"]) for r in rows}
            best: dict = {}
            for r in packs.search(registry.index(), text, **filters):
                if r["id"] not in best or packs.version_key(r["version"]) > packs.version_key(best[r["id"]]["version"]):
                    best[r["id"]] = r
            out["packs"] = rows + [{**r, "source": "registry"} for r in best.values() if (r["id"], r["version"]) not in have]
        except PackError as exc:
            out["registry"]["error"] = str(exc)
    return out


def fetch(pack_id) -> packs.Pack:
    """A pack that is here, or else in the registry: then it is downloaded and checked first."""
    try:
        return store.library().get(pack_id)
    except PackError as exc:
        if exc.problems or not registry.url():
            raise
        return install(pack_id)


def add_vehicle(pack_id=None, fields=None, **about) -> dict:
    """Another vehicle in the garage, from a ready-made pack or from one made out of `fields`.
    `about`: nickname, vid, settings, reading."""
    if not pack_id and not fields:
        raise PackError("Give a pack, or the basics of the vehicle to make one.")
    if about.get("vid"):                       # before a pack is made for nothing
        store.check_vehicle_id(about["vid"])
    chosen = fetch(pack_id) if pack_id else make(fields)
    vid = fleet.add(chosen, **about)
    with store.acting_on(vid):
        db = store.load()
        return {"id": vid, "name": store.name_of(db), "pack": store.pack_status(db), "settings": store.settings_of(db)}


def use(pack_id) -> dict:
    """Switch the vehicle to another pack. Its records stay."""
    chosen = fetch(pack_id)
    with store.edit() as db:
        store.use_pack(db, chosen)
        return store.pack_status(db)


def install(pack_id) -> packs.Pack:
    row = registry.find(packs.check_id(pack_id))
    return store.library().save(registry.download(row), "installed", origin="registry")


def install_files(files: dict, source="installed") -> packs.Pack:
    """Keep a pack from a zip or folder. Never replaces a pack the owner made themselves without saying so."""
    packs.require_valid(files)
    lib = store.library()
    pack_id = json.loads(files["vehicle.json"])["id"]
    mine = lib.origin(pack_id)
    if source == "installed" and mine.get("source") == "created":
        raise PackError(f"You made your own {pack_id}. Remove it first (`pack remove {pack_id}`) if you want to replace it.")
    return lib.save(files, "created" if source == "created" else "installed", origin="file")


def make(fields: dict) -> packs.Pack:
    """A new pack from a template."""
    lib = store.library()
    fields = {k: v for k, v in (fields or {}).items() if k in FORM_KEYS}
    files = makepack.create(lib, fields)
    pack_id = json.loads(files["vehicle.json"])["id"]
    if pack_id in lib.local_ids():
        raise PackError(f"You already have a pack called {pack_id}. Give another generation or id, or edit that one.")
    return lib.save(files, "created", origin="template")


def create(fields: dict, use_it=True) -> dict:
    if use_it:
        fleet.current()                        # before a pack is made for nothing
    chosen = make(fields)
    if use_it:
        with store.edit() as db:
            store.use_pack(db, chosen)
    return chosen.summary()


def own_copy(db) -> packs.Pack:
    """The pack in use, if the owner made it: only those can be changed in place."""
    chosen = store.pack(db)
    if not chosen:
        raise PackError("This vehicle has no pack.")
    if chosen.source != "created":
        raise PackError("This pack came from someone else. Your changes to intervals and part notes are kept on top of it; "
                        "to change the pack itself, make your own copy of it first.")
    return chosen


def edit_pack(fields: dict) -> dict:
    """Change the basics or dimensions of a vehicle the owner created."""
    with store.edit() as db:
        mine = own_copy(db)
        now = form_values(mine.info)
        fields = {**now, **{k: v for k, v in (fields or {}).items() if k in FORM_KEYS and k not in ("id", "from", "type")}}
        files = makepack.create(store.library(), fields, existing=mine)
        files = _bumped(files, mine.version)
        chosen = store.library().save(files, "created", origin="template")
        store.use_pack(db, chosen, fill=False)
        return store.pack_status(db)


def form_values(info: dict) -> dict:
    """vehicle.json flattened back into setup-form fields."""
    eng, dr, bat = info.get("engine") or {}, info.get("drivetrain") or {}, info.get("battery") or {}
    body, lay, years, tyres = info.get("body") or {}, info.get("layout") or {}, info.get("years") or {}, info.get("tyres") or {}
    out = {"type": info["type"], "meter": info.get("meter"), "make": info["make"], "model": info["model"], "generation": info.get("generation"), "name": info["name"],
           "year_from": years.get("from"), "year_to": years.get("to"), "body": body.get("style"), "doors": body.get("doors"),
           "seats": body.get("seats"), "grille": body.get("grille"), "fuel": info.get("fuel"), "drive": dr.get("drive"),
           "engine_layout": eng.get("layout"), "motors": dr.get("motors"), "steering": info.get("steering"),
           "aspiration": eng.get("aspiration"), "arrangement": eng.get("arrangement"),
           "cooling": eng.get("cooling"), "final_drive": dr.get("final_drive"), "engine": eng.get("description"), "engine_code": eng.get("code"),
           "cylinders": eng.get("cylinders"), "displacement_cc": eng.get("displacement_cc"),
           "power_kw": eng.get("power_kw") or dr.get("power_kw"), "torque_nm": eng.get("torque_nm") or dr.get("torque_nm"),
           "transmission": dr.get("transmission"), "tyres_front": tyres.get("front"), "tyres_rear": tyres.get("rear"),
           "markets": info.get("markets"), **{k: bat.get(k) for k in ("capacity_kwh", "usable_kwh", "range_km", "connector")},
           **{k: lay.get(k) for k in ("charge_port", "fuel_filler_side", "tailpipe_side", "battery_12v")},
           **(info.get("dimensions") or {})}
    return {k: v for k, v in out.items() if v not in (None, "", [])}


def _bumped(files: dict, version: str) -> dict:
    info = json.loads(files["vehicle.json"])
    info["version"] = makepack.bump(version)
    return {**files, "vehicle.json": makepack.dump(info)}


def set_article(slug: str, text: str | None) -> dict:
    """Add, replace or (with None) remove an article in a vehicle the owner created."""
    slug = makepack.slugify(slug)
    if not slug:
        raise PackError("Give the article a short name, such as wheel-nut-torque.")
    with store.edit() as db:
        mine = own_copy(db)
        name = f"knowledge/{slug}.md"
        files = dict(mine.files)
        if text is None:
            if name not in files:
                raise PackError(f"There is no article '{slug}'.")
            files.pop(name)
            parts = json.loads(files["parts.json"])
            for p in parts["parts"]:
                if slug in (p.get("kb") or []):
                    p["kb"] = [k for k in p["kb"] if k != slug]
            files["parts.json"] = makepack.dump(parts)
        else:
            if not text.lstrip().startswith("---"):
                title = next((ln.lstrip("# ").strip() for ln in text.splitlines() if ln.startswith("#")), slug.replace("-", " ").capitalize())
                text = f"---\ntitle: {title}\ncategory: general\ntags: []\nparts: []\n---\n\n{text.strip()}\n"
            files[name] = text.encode("utf-8")
        files = _bumped(files, mine.version)
        store.use_pack(db, store.library().save(files, "created", origin="template"), fill=False)
    return {"slug": slug, "removed": text is None}


def set_part(part_id: str, fields: dict | None) -> dict:
    """Add a part to a vehicle the owner created, or (with None) take one out with everything that points at it."""
    pid = str(part_id or "").strip().lower()
    if not packs.PART_RE.match(pid):
        raise PackError("A part id is lower-case letters, digits and underscores, e.g. bilge_pump.")
    with store.edit() as db:
        mine = own_copy(db)
        files = dict(mine.files)
        have = {p["id"] for p in mine.parts["parts"]}
        if fields is None:
            if pid not in have:
                raise PackError(f"There is no part '{pid}'.")
            files = makepack.drop_parts(files, {pid})
        else:
            if pid in have:
                raise PackError(f"There is already a part '{pid}'. Change its text instead.")
            parts = json.loads(files["parts.json"])
            name = makepack._clean(fields.get("name"), 100)
            sys_name = makepack._clean(fields.get("system") or parts["systems"][0]["id"], 60)
            system = next((s for s in parts["systems"] if sys_name.lower() in (s["id"], s["name"].lower())), None)
            if not system:
                system = {"id": makepack.slugify(sys_name, 30).replace("-", "_"), "name": sys_name}
                parts["systems"].append(system)
            parts["parts"].append({k: v for k, v in {"id": pid, "name": name, "system": system["id"], **{
                f: str(fields.get(f) or "").strip() for f in ("summary", "learn", "watch", "service")}}.items() if v})
            files["parts.json"] = makepack.dump(parts)
        files = _bumped(files, mine.version)
        store.use_pack(db, store.library().save(files, "created", origin="template"), fill=False)
        if fields is None:
            db["part_status"].pop(pid, None)
            db["part_overrides"].pop(pid, None)
    return {"part": pid, "removed": fields is None}


def copy_mine(pack_id: str | None = None, new_id: str | None = None) -> dict:
    """An editable copy of a pack, with the owner's own changes written in, that takes its place."""
    with store.edit() as db:
        src = store.library().get(pack_id) if pack_id else store.pack(db)
        if not src:
            raise PackError("This vehicle has no pack.")
        files = src.files
        if (db.get("pack") or {}).get("id") == src.id:
            files = makepack.with_edits(files, db["schedule_overrides"], db["part_overrides"])
        info = json.loads(files["vehicle.json"])
        info["id"] = packs.check_id(new_id) if new_id else info["id"]
        info["based_on"] = src.id
        info["version"] = makepack.bump(src.version)
        files = {**files, "vehicle.json": makepack.dump(info)}
        if info["id"] in store.library().local_ids() and store.library().origin(info["id"]).get("source") == "created":
            raise PackError(f"You already have your own {info['id']}.")
        others = [v for v in users(info["id"]) if v != db["id"]]
        if others:
            raise PackError(f"{', '.join(others)} also uses the installed pack {info['id']}, and would change along. "
                            "Give your copy an id of its own.")
        chosen = store.library().save(files, "created", origin="copy")
        store.use_pack(db, chosen, fill=False)
        db["schedule_overrides"], db["part_overrides"] = {}, {}      # they are part of the pack now
        return store.pack_status(db)


def check_update(db=None) -> dict:
    """The newest version there is of the pack in use, from the app itself or the registry."""
    db = db or store.load()
    ref = db.get("pack")
    if not ref:
        raise PackError("This vehicle has no pack.")
    lib = store.library()
    now = ref["version"]
    out = {"id": ref["id"], "using": now, "latest": now, "from": None, "changes": None, "note": ""}
    current = store.pack(db)
    if current.source == "created":
        if packs.version_key(current.version) > packs.version_key(now):
            out.update(latest=current.version, **{"from": "your copy"}, changes=store.pack_changes(db, current))
        else:
            out["note"] = "This is your own pack, so there is nothing to update from."
        return out
    options = []
    for source in ("bundled", "local"):
        try:
            options.append((packs.version_key((p := lib.get(ref["id"], source)).version), source, p))
        except PackError:
            pass
    if registry.url():
        try:
            row = registry.find(ref["id"])
            if packs.version_key(row["version"]) > max([o[0] for o in options] + [packs.version_key(now)]):
                out.update(latest=row["version"], **{"from": "registry"})
                return out
        except PackError as exc:
            out["note"] = str(exc)
    if options:
        key, source, p = max(options, key=lambda o: o[0])
        if key > packs.version_key(now):
            out.update(latest=p.version, **{"from": source}, changes=store.pack_changes(db, p))
    return out


def update() -> dict:
    """Move to the newest version. The owner's intervals, part notes and vehicle details are not touched."""
    info = check_update()
    if not info["from"]:
        return {**info, "updated": False}
    lib = store.library()
    if info["from"] == "registry":
        chosen = install(info["id"])
    elif info["from"] == "bundled":
        chosen = lib.get(info["id"], "bundled")
    else:
        chosen = lib.get(info["id"], "local")
    with store.edit() as db:
        changes = store.pack_changes(db, chosen)
        store.use_pack(db, chosen, fill=False)
    return {**info, "updated": True, "changes": changes}


def users(pack_id) -> list:
    """The vehicles that use the owner's copy of this pack, archived ones too."""
    idx = fleet.index()
    return [vid for vid, db in fleet.records(fleet.ids(idx, True), idx).items()
            if (ref := db.get("pack") or {}).get("id") == pack_id and ref.get("source") != "bundled"]


def remove(pack_id) -> None:
    pack_id = packs.check_id(pack_id)
    lib, using = store.library(), users(pack_id)
    if using:
        try:
            shipped = lib.get(pack_id, "bundled")
        except PackError:
            raise PackError(f"{', '.join(using)} {'uses' if len(using) == 1 else 'use'} that pack. Choose another one there first.") from None
    lib.remove(pack_id)
    archived = set(fleet.ids(archived=True)) - set(fleet.ids())
    for vid in using:
        if vid not in archived:                # an archived one stays untouched and falls back to the app's copy by itself
            with store.acting_on(vid), store.edit() as db:
                store.use_pack(db, shipped, fill=False)


def export(pack_id=None, with_my_edits=False) -> dict:
    """The files of a pack: the vehicle definition only. With `with_my_edits`, the owner's intervals and part texts are written in."""
    db = store.load() if with_my_edits or not pack_id else {}
    chosen = store.library().get(pack_id) if pack_id else store.pack(db)
    if not chosen:
        raise PackError("Give a pack id.")
    files = dict(chosen.files)
    if with_my_edits and (db.get("pack") or {}).get("id") == chosen.id:
        files = makepack.with_edits(files, db["schedule_overrides"], db["part_overrides"])
        if files != chosen.files:
            files = _bumped(files, chosen.version)
    packs.require_valid(files)
    return files


def secrets() -> dict:
    """Private strings of every vehicle here: a published pack must hold none of them, whoever they belong to."""
    idx = fleet.index()
    dbs = fleet.records(fleet.ids(idx, True), idx)
    return {f"{label} of {vid}" if len(dbs) > 1 else label: text
            for vid, db in dbs.items() for label, text in makepack.owner_secrets(db).items()}


def templates() -> list:
    return store.library().list(templates=True)
