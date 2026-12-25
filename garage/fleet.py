"""The garage as a whole: which vehicles it holds, what they share, and moving one in or out.

data/garage.json (or one Redis key) is the list of vehicles plus the shared settings: country, currency, units
and the calendar key. Everything about one vehicle is in a record of its own (see store.py), so this list only
changes when a vehicle is added, archived or removed, or a shared setting changes.

`current()` is the one place that decides which vehicle is meant: the one asked for, or the only one there is.
With several and none named it raises WhichVehicle. The choice is never kept on the server.
"""
from __future__ import annotations

import datetime as dt
import json
import re
from contextlib import ExitStack, contextmanager

from . import brand, finance, kinds, packs, store, units
from .store import GarageError, WhichVehicle

CLI = brand.CLI
VERSION = 2
RESERVED = {"all", "none", "new", "default", "vehicle"}
FOLDERS = ("files", "manuals", "trash")


# ---------------------------------------------------------------- the list

def _empty() -> dict:
    return {"version": VERSION, "rev": 0, "settings": {}, "vehicles": [], "trash": []}


def index() -> dict:
    raw = store.KV().get("garage")
    if not raw:
        return _empty()
    data = json.loads(raw)
    if data.get("version") == 1:
        _move_from_one_vehicle()
        data = json.loads(store.KV().get("garage"))
    if data.get("version") != VERSION:
        raise GarageError("This garage was saved by a newer version of the app. Update the app to open it.")
    return {**_empty(), **data}


def _save(idx: dict) -> None:
    idx["rev"] = int(idx.get("rev", 0)) + 1
    idx["updated"] = store.now()
    store.KV().set("garage", json.dumps(idx, indent=2, ensure_ascii=False) + "\n")


@contextmanager
def edit_index():
    index()                                    # moves an older garage over first, under the same lock
    with store.KV().lock("garage"):
        idx = index()
        yield idx
        _save(idx)


def row(idx: dict, vid) -> dict:
    vid = store.check_vehicle_id(vid)
    hit = next((r for r in idx["vehicles"] if r["id"] == vid), None)
    if not hit:
        known = _choices(idx)
        raise GarageError(f"There is no vehicle '{vid}' in this garage." + (f" There is: {known}." if known else f" Add one with `{CLI} vehicle add`."))
    return hit


def ids(idx: dict | None = None, archived=False) -> list:
    """The vehicles in use, oldest first. With `archived`, the put-away ones as well."""
    idx = idx or index()
    return [r["id"] for r in idx["vehicles"] if archived or not r["archived"]]


def current(vid=None) -> tuple:
    """(vehicle id, the list): the vehicle this thread is about."""
    idx = index()
    vid = vid or store.asked_for()
    if vid:
        return row(idx, vid)["id"], idx
    active = ids(idx)
    if len(active) == 1:
        return active[0], idx
    if active:
        raise WhichVehicle(f"There are several vehicles here, so say which one: {_choices(idx)}.")
    raise GarageError(f"Every vehicle here is archived. Name one with --vehicle, or bring it back with `{CLI} vehicle restore`."
                      if idx["vehicles"] else f"No vehicle is set up yet. Run `{CLI} setup`.")


def several() -> bool:
    return len(ids()) > 1


def records(vids: list, idx: dict) -> dict:
    """The records of these vehicles, by id. One that is missing is left out."""
    raws = store.KV().get_many([store.record_name(v) for v in vids])
    return {v: store.read_record(raw, v, idx) for v, raw in zip(vids, raws) if raw}


def label(vid: str, name: str) -> str:
    """How a vehicle is written where the reader has to pick or recognise it: leaf ("Family car")."""
    return vid if slug(name) == vid else f"{vid} ({json.dumps(name, ensure_ascii=False)})"


def slug(text) -> str:
    return re.sub(r"[^a-z0-9]+", "-", str(text or "").lower()).strip("-")


def _choices(idx: dict) -> str:
    return ", ".join(label(v, store.name_of(db)) for v, db in records(ids(idx) or ids(idx, True), idx).items())


def highest_id(prefix: str) -> int:
    idx = index()
    return max([store.highest_id(db, prefix) for db in records(ids(idx, True), idx).values()] or [0])


# ---------------------------------------------------------------- shared settings

def set_defaults(fields: dict) -> dict:
    """Country, currency and units for every vehicle that has none of its own."""
    fields = store.read_settings(fields)
    with edit_index() as idx:
        for key, value in fields.items():
            if value:
                idx["settings"][key] = value
            else:
                idx["settings"].pop(key, None)
    return defaults(idx)


def defaults(idx: dict | None = None) -> dict:
    idx = idx or index()
    keys = (*store.SETTING_KEYS, "currency")
    return {**units.DEFAULTS, "currency": "", "paperwork_label": "", **{k: v for k, v in idx["settings"].items() if k in keys and v}}


def calendar_key(reset=False) -> str:
    """The secret in the calendar feed's address. Making a new one stops the old address working."""
    import secrets
    key = index()["settings"].get("calendar_key")
    if key and not reset:
        return key
    with edit_index() as idx:
        if reset or not idx["settings"].get("calendar_key"):
            idx["settings"]["calendar_key"] = secrets.token_urlsafe(24)
    return idx["settings"]["calendar_key"]


# ---------------------------------------------------------------- adding, renaming, archiving, removing

def _pick_id(idx: dict, wanted, db: dict) -> str:
    """A short id that stays the same for good. Ids of removed vehicles are not used again, so an old link or a
    choice saved on someone's computer never lands on a different vehicle."""
    taken = {r["id"] for r in idx["vehicles"]} | {r["id"] for r in idx["trash"]}
    if wanted:
        wanted = store.check_vehicle_id(wanted)
        if wanted in RESERVED:
            raise GarageError(f"'{wanted}' can't be used as a vehicle id.")
        if wanted in taken:
            raise GarageError(f"The id '{wanted}' is " + ("in the trash" if wanted not in {r['id'] for r in idx["vehicles"]} else "taken") + ". Choose another.")
        return wanted
    v = db["vehicle"]
    base = next((s for x in (v["nickname"], v["model"], v["make"]) if (s := slug(x)[:24].strip("-"))), "vehicle")
    names = [base] if base not in RESERVED else []
    return next(n for n in [*names, *(f"{base}-{i}" for i in range(2, len(taken) + 4))] if n not in taken)


def add(chosen: packs.Pack, nickname="", vid=None, settings: dict | None = None, reading=None) -> str:
    """Put a vehicle in the garage. The first one's country and units become the garage's; a later one keeps
    only what differs from those, or the whole set if it is from another country."""
    settings = store.read_settings({k: v for k, v in (settings or {}).items() if v})
    with edit_index() as idx:
        db = store.default_db()
        if not idx["vehicles"]:
            idx["settings"].update(settings)
        db["_garage"] = idx["settings"]
        shared = store.settings_of(db)
        store.set_settings(db, {k: v for k, v in settings.items() if shared.get(k) != v})
        with store.acting_on(None):
            store.use_pack(db, chosen)
            store.set_vehicle(db, {"nickname": nickname})
            if reading not in (None, ""):
                store.set_reading(db, round(store.units_for(db).to_base(store.to_number(reading, "meter reading"))))
        db["id"] = vid = _pick_id(idx, vid, db)
        db["rev"], db["updated"] = 1, store.now()
        store.save_record(db)
        idx["vehicles"].append({"id": vid, "added": store.today(), "archived": None})
    return vid


def rename(vid, name: str) -> dict:
    """Change what it is called. The id stays, so links and saved choices keep working."""
    with store.edit(vid) as db:
        store.set_vehicle(db, {"nickname": name})
    return {"id": db["id"], "name": store.name_of(db)}


def archive(vid) -> dict:
    """Put a vehicle away: it can still be read, but not changed, and sends no alerts."""
    vid = store.check_vehicle_id(vid)
    with store.KV().lock(store.record_name(vid)), edit_index() as idx:
        hit = row(idx, vid)
        if hit["archived"]:
            raise GarageError(f"{vid} is archived already.")
        hit["archived"] = store.today()
    return hit


def restore(vid) -> dict:
    """Bring back an archived vehicle, or a removed one whose data is still in the trash."""
    vid = store.check_vehicle_id(vid)
    gone = next((r for r in index()["trash"] if r["id"] == vid), None)
    if gone:
        with store.KV().lock(store.record_name(vid)):
            _move_data(gone["place"], store.place(vid))
            with edit_index() as idx:
                idx["trash"] = [r for r in idx["trash"] if r["id"] != vid]
                if vid not in ids(idx, True):
                    idx["vehicles"].append({"id": vid, "added": gone.get("added"), "archived": None})
        return row(idx, vid)
    with edit_index() as idx:
        hit = row(idx, vid)
        if not hit["archived"]:
            raise GarageError(f"{vid} is not archived.")
        hit["archived"] = None
    return hit


def remove(vid, confirm) -> dict:
    """Take a vehicle out of the garage. Its record and files go to a trash folder; nothing is erased."""
    vid = store.check_vehicle_id(vid)
    if confirm != vid:
        raise GarageError(f"Removing a vehicle needs its id typed out ({vid}) to confirm.")
    with store.KV().lock(store.record_name(vid)):
        with edit_index() as idx:                       # out of the list first, so nothing can reach it half-moved
            hit = row(idx, vid)
            name = store.name_of(records([vid], idx).get(vid) or {"vehicle": {}, "id": vid})
            gone = {"id": vid, "name": name, "added": hit.get("added"), "removed": store.now(),
                    "place": f"trash/{vid}-{dt.datetime.now():%Y%m%d-%H%M%S}"}
            idx["vehicles"].remove(hit)
            idx["trash"].append(gone)
        _move_data(store.place(vid), gone["place"])
    return gone


def _move_data(src: str, dst: str) -> None:
    """Move a vehicle's record and files. Safe to run again after an interruption."""
    kv, blobs = store.KV(), store.BLOBS()
    for name in FOLDERS:
        for item in blobs.list(f"{src}/{name}"):
            blobs.move(item["key"], f"{dst}/{name}/{item['key'].rsplit('/', 1)[1]}")
    raw = kv.get(f"{src}/record")
    if raw:
        kv.set(f"{dst}/record", raw)
        kv.delete(f"{src}/record")
    blobs.tidy(src)


# ---------------------------------------------------------------- from a garage that held one vehicle

def _move_from_one_vehicle() -> None:
    """The first version kept one vehicle in data/garage.json with its files in data/files. Give it a place of its
    own. The old record is kept as a backup. The new list is written last, so an interrupted move starts over."""
    kv, blobs = store.KV(), store.BLOBS()
    with kv.lock("garage"):
        raw = kv.get("garage")
        old = json.loads(raw)
        if old.get("version") != 1:
            return                             # another process was first
        idx, settings = _empty(), dict(old.get("settings") or {})
        idx["rev"] = int(old.get("rev", 0))
        if old["vehicle"].get("currency"):
            settings["currency"] = old["vehicle"]["currency"]
        blank = not old.get("pack") and not old["vehicle"].get("make") and not any(old.get(c) for c in store.COLLECTIONS)
        idx["settings"] = {k: v for k, v in settings.items() if v}
        kv.set("backup/garage-one-vehicle", raw)
        if not blank:
            db = store.default_db()
            db["vehicle"].update(old["vehicle"], currency="")
            db.update({k: v for k, v in old.items() if k in db and k not in ("version", "vehicle", "settings", "id")})
            db["counters"] = old.get("counters") or {}
            db["id"] = vid = _pick_id(idx, None, db)
            home = store.place(vid)
            for name in FOLDERS:
                for item in blobs.list(name):
                    blobs.move(item["key"], f"{home}/{name}/{item['key'].rsplit('/', 1)[1]}")
                blobs.tidy(name)
            if json.loads(kv.get("garage")).get("version") != 1:       # the lock ran out and someone else finished
                return
            store.save_record(db)
            for prefix in store.COLLECTIONS.values():
                kv.serial_from(prefix, store.highest_id(db, prefix))
            idx["vehicles"].append({"id": vid, "added": (old.get("pack") or {}).get("since") or store.today(), "archived": None})
        _save(idx)


# ---------------------------------------------------------------- the whole garage in one file

def export(only=None) -> dict:
    """Every record as one JSON document, or just one vehicle's."""
    idx = index()
    wanted = [row(idx, only)["id"]] if only else ids(idx, True)
    return {"app": brand.SLUG, "version": VERSION, "exported": store.now(), "whole": not only,
            "garage": {k: v for k, v in idx.items() if k in ("settings", "rev")} | {
                "vehicles": [r for r in idx["vehicles"] if r["id"] in wanted]},
            "vehicles": {v: store.saved_form(db) for v, db in records(wanted, idx).items()}}


def replace_all(data: dict) -> None:
    """Put an export in place of what is here (used to move a garage to a host). What was here is kept as a backup."""
    if not isinstance(data, dict) or data.get("app") != brand.SLUG or not isinstance(data.get("vehicles"), dict):
        raise GarageError("That is not an export from this app.")
    if data.get("version") != VERSION:
        raise GarageError("That export comes from another version of the app, so it can't be loaded here.")
    if not data.get("whole"):
        raise GarageError("That export holds one vehicle, not a whole garage.")
    rows = [{"id": store.check_vehicle_id(r.get("id")), "added": r.get("added"), "archived": r.get("archived")} for r in data["garage"]["vehicles"]]
    docs = data["vehicles"]
    for r in rows:
        db = docs.get(r["id"])
        if not isinstance(db, dict) or not isinstance(db.get("vehicle"), dict) or not all(isinstance(db.get(c), list) for c in store.COLLECTIONS):
            raise GarageError(f"The record of {r['id']} is missing or not complete.")
        for doc in db["documents"]:
            store.document_key({"id": r["id"]}, doc.get("stored"))        # refuses a name that points anywhere else
    if len({r["id"] for r in rows}) != len(rows):
        raise GarageError("Two vehicles in that export have the same id.")
    kv = store.KV()
    with ExitStack() as locks:
        for r in sorted(rows, key=lambda r: r["id"]):           # vehicles first, then the list: the order used everywhere
            locks.enter_context(kv.lock(store.record_name(r["id"])))
        idx = locks.enter_context(edit_index())
        kv.set(f"backup/garage-{dt.datetime.now():%Y%m%d-%H%M%S}", json.dumps(export(), ensure_ascii=False) + "\n")
        old = records(ids(idx, True), idx)
        for r in rows:
            db = {**store.default_db(), **store.saved_form(docs[r["id"]]), "id": r["id"]}
            db["rev"] = int(db.get("rev", 0)) + int((old.get(r["id"]) or {}).get("rev", 0)) + 1
            store.save_record(db)
            for prefix in store.COLLECTIONS.values():
                kv.serial_from(prefix, store.highest_id(db, prefix))
        idx["vehicles"], idx["settings"] = rows, dict(data["garage"].get("settings") or {})


# ---------------------------------------------------------------- all vehicles at a glance

def due_items(db: dict) -> list:
    """What is overdue or due soon on one vehicle, worded for a list that mixes vehicles."""
    u, prefix = store.units_for(db), units.currency_prefix(store.currency_of(db))

    def words(r):
        bits = []
        if r.get("use_left") is not None:
            bits.append(f"{u.use(abs(r['use_left']))} {'over' if r['use_left'] < 0 else 'left'}")
        if r.get("days_left") is not None:
            d = r["days_left"]
            bits.append("today" if d == 0 else f"{abs(d)} day{'' if abs(d) == 1 else 's'} {'over' if d < 0 else 'left'}")
        return ", ".join(bits)
    rows = [("service", r["id"], r["name"], r) for r in store.schedule_status(db)]
    rows += [("renewal" if r.get("renewal") else "reminder", r["id"], r["title"], r) for r in store.reminder_status(db)]
    rows += [("finance", r["loan"], f"{r['title']}: {prefix}{r['amount']:,.2f}", r) for r in finance.due_items(db)]
    out = [{"vehicle": db["id"], "kind": kind, "id": i, "title": title, "state": r["state"], "due_date": r.get("due_date"),
            "days_left": r.get("days_left"), "when": words(r)} for kind, i, title, r in rows if r["state"] in ("overdue", "soon")]
    return sorted(out, key=_urgency)


def _urgency(r):
    return r["state"] != "overdue", r["days_left"] if r["days_left"] is not None else 0, r["vehicle"], r["title"]


def card(db: dict, archived=None) -> dict:
    """One vehicle in a few lines."""
    v, u, reading = db["vehicle"], store.units_for(db), store.meter(db)
    out = {"id": db["id"], "name": store.name_of(db), "archived": archived, "rev": db["rev"],
           "title": " ".join(str(x) for x in (v.get("year"), v.get("make"), v.get("model"), v.get("variant")) if x),
           "plate": v.get("rego", ""), "paint": v.get("paint_hex", ""), "type": None, "shape": None, "error": None,
           "meter": {**reading, "name": u.meter_name, "text": u.use(reading["value"]) if reading["value"] is not None else ""},
           "currency": store.currency_of(db), "electric": u.electric}
    issues = [i for i in db["issues"] if i["status"] in ("open", "monitoring")]
    out["issues"] = {"open": len(issues), **{s: sum(1 for i in issues if i["severity"] == s) for s in store.SEVERITIES}}
    try:
        p = store.pack(db)
        out.update(type=p.type, shape=kinds.kind(p.type)["shape"], pack=p.id)
        out["due"] = [] if archived else due_items(db)
    except GarageError as exc:
        out.update(error=str(exc), due=[])
    split = store.spend(db)
    out["spend"] = {"total": split["mine"]["total"], "this_year": split["mine"]["by_year"].get(store.today()[:4], 0),
                    "finance": split["finance_costs"]["total"]}
    return out


def overview() -> dict:
    """The whole garage on one page. Money is totalled per currency and never across them."""
    idx = index()
    dbs = records(ids(idx, True), idx)
    cards = []
    for r in idx["vehicles"]:
        if r["id"] in dbs:
            with store.acting_on(r["id"]):
                cards.append(card(dbs[r["id"]], r["archived"]))
    active = [c for c in cards if not c["archived"]]
    totals: dict = {}
    for c in active:
        t = totals.setdefault(c["currency"], {"currency": c["currency"], "total": 0.0, "this_year": 0.0, "finance": 0.0, "vehicles": []})
        for key in ("total", "this_year", "finance"):
            t[key] = round(t[key] + c["spend"][key], 2)
        t["vehicles"].append(c["id"])
    return {"rev": idx["rev"], "today": store.today(), "settings": defaults(idx), "vehicles": active,
            "archived": [c for c in cards if c["archived"]],
            "removed": [{k: r[k] for k in ("id", "name", "removed")} for r in idx["trash"]],
            "due": sorted((d for c in active for d in c["due"]), key=_urgency),
            "costs": sorted(totals.values(), key=lambda t: t["currency"]),
            "app": {"name": brand.NAME, "short": brand.SHORT, "cli": brand.CLI, "version": brand.VERSION}}


def revisions() -> dict:
    """What an open page needs to notice a change or a pointer, on any vehicle."""
    idx = index()
    out = {}
    for vid, db in records(ids(idx, True), idx).items():
        focus = db.get("focus")
        out[vid] = {"rev": db["rev"], "name": store.name_of(db), "focus": {k: focus[k] for k in ("id", "title", "time")} if focus else None}
    return {"rev": idx["rev"], "vehicles": out}
