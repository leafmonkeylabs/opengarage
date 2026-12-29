"""Data store for the garage.

A garage holds any number of vehicles. Each has a record of its own (data/garage/<id>/record.json) with
its files beside it (files/, manuals/, trash/) and its own lock, so work on one never touches or waits for
another. data/garage.json lists the vehicles and holds what they share: see fleet.py, which also decides
which vehicle a command means. The web server and the CLI both go through this module, so the rules
(ids, validation, derived status) are the same whichever way a change is made.

Everything here works on one vehicle's record, called `db`. It carries its vehicle's `id`, and `_garage` holds
the garage's shared settings while it is in memory (names starting with _ are not saved).

What kind of vehicle it is (parts, service schedule, articles, dimensions) comes from a
vehicle pack (see packs.py). The record only stores the pack's id and version, plus the
owner's own changes on top of it, so a pack update never overwrites those.

How much a vehicle has been used is one number, its meter reading: kilometres for most, engine
hours for a boat or a tractor (the pack says which). Fields called `reading` and `…_use` hold it.
Fuel is stored in litres (kWh for an electric vehicle). units.py turns all of it into what the owner reads.
"""
from __future__ import annotations

import datetime as dt
import json
import mimetypes
import os
import re
import threading
from contextlib import contextmanager
from pathlib import Path

from . import backend, brand, kinds, packs, units

ROOT = Path(__file__).resolve().parent.parent
DATA = Path(os.environ.get("OPENGARAGE_DATA") or ROOT / "data").expanduser()
CLI = brand.CLI

SEVERITIES = ["low", "medium", "high"]
ISSUE_STATUS = ["open", "monitoring", "fixed", "wontfix"]
PART_STATUS = ["ok", "advisory", "attention", "critical"]
RECORD_TYPES = ["service", "repair", "inspection", "tyres", "modification",
                "registration", "insurance", "purchase", "detailing", "other"]
DOC_CATEGORIES = ["inspection", "invoice", "service", "registration", "insurance",
                  "manual", "photo", "purchase", "finance", "model", "other"]
SEVERITY_TO_STATUS = {"low": "advisory", "medium": "attention", "high": "critical"}
STATUS_RANK = {None: -1, "ok": 0, "advisory": 1, "attention": 2, "critical": 3}

COLLECTIONS = {
    "issues": "ISS", "records": "REC", "fuel": "FUEL",
    "reminders": "REM", "documents": "DOC", "notes": "NOTE",
    "loans": "LN", "payments": "PAY", "mods": "MOD", "builds": "BLD",
}
LINKABLE = ("records", "issues", "loans", "payments")


class GarageError(Exception):
    """A problem the user can fix (bad id, bad value, missing file)."""


class WhichVehicle(GarageError):
    """Several vehicles, and nobody said which one. Nothing is ever guessed."""


# ---------------------------------------------------------------- catalogue

# What this thread is working on: `vid`, the vehicle asked for (None: implied when there is only one), `db`, the
# record loaded last, so catalogue lookups need no second read, and `used`, the vehicle whose record was opened.
_ctx = threading.local()

EMPTY_CATALOG = {"systems": [], "parts": []}
PART_TEXT_FIELDS = ("name", "summary", "learn", "watch", "service")


def library() -> packs.Library:
    return packs.Library(DATA, BLOBS(), KV())


def _db(db=None) -> dict:
    if db is not None:
        return db
    return getattr(_ctx, "db", None) or load()


def forget_loaded() -> None:
    """Forget the vehicle this thread was working on (the server calls this before each request)."""
    _ctx.vid = _ctx.db = _ctx.used = None


def asked_for():
    return getattr(_ctx, "vid", None)


def used():
    """The vehicle whose record was read or changed, if any."""
    return getattr(_ctx, "used", None)


def untouched() -> None:
    """Start noting afresh whose record is opened."""
    _ctx.used = None


@contextmanager
def acting_on(vid):
    """Everything inside is about this vehicle."""
    before = asked_for(), getattr(_ctx, "db", None), used()
    _ctx.vid, _ctx.db, _ctx.used = vid, None, None
    try:
        yield
    finally:
        _ctx.vid, _ctx.db, _ctx.used = before


def pack(db: dict | None = None):
    """The pack of this vehicle."""
    ref = _db(db).get("pack")
    if not ref:
        return None
    try:
        return library().get(ref["id"], "bundled" if ref.get("source") == "bundled" else "local")
    except packs.PackError as exc:
        try:                                     # e.g. the owner's copy was removed but the app ships one
            return library().get(ref["id"])
        except packs.PackError:
            raise GarageError(f"The vehicle pack {ref['id']} can't be loaded: {exc}") from exc


def parts_catalog(db: dict | None = None) -> dict:
    """The pack's parts with the owner's own text changes on top."""
    db = _db(db)
    p = pack(db)
    if not p:
        return EMPTY_CATALOG
    over = db.get("part_overrides") or {}
    if not over:
        return p.parts
    return {"systems": p.parts["systems"],
            "parts": [{**part, **over[part["id"]], "edited": True} if over.get(part["id"]) else part
                      for part in p.parts["parts"]]}


def parts_by_id(db: dict | None = None) -> dict:
    return {p["id"]: p for p in parts_catalog(db)["parts"]}


def schedule_catalog(db: dict | None = None) -> list:
    """The pack's service items with the owner's changes on top, and any items the owner added."""
    db = _db(db)
    p = pack(db)
    over = db.get("schedule_overrides") or {}
    items = [{**item, **over.get(item["id"], {}), **({"edited": True} if over.get(item["id"]) else {})}
             for item in (p.intervals() if p else [])]
    known = {i["id"] for i in items}
    items += [{"interval_use": None, "interval_months": None, "part": None, "note": "", **o, "id": i, "edited": True}
              for i, o in over.items() if i not in known and o.get("custom")]
    return items


def articles_text(db: dict | None = None) -> dict:
    p = pack(db)
    return p.articles if p else {}


def is_electric(db: dict | None = None) -> bool:
    p = pack(db)
    return bool(p and p.electric)


def meter_kind(db: dict | None = None) -> str:
    """'distance' or 'hours'."""
    p = pack(db)
    return p.meter if p else "distance"


def units_for(db: dict | None = None) -> units.Units:
    db = _db(db)
    try:
        electric, hours = is_electric(db), meter_kind(db) == "hours"
    except GarageError:
        electric = hours = False
    return units.Units(settings_of(db), electric, hours)


def settings_of(db: dict) -> dict:
    """The settings in force for a vehicle: its own where it has them, else the garage's."""
    shared = db.get("_garage") or {}
    own = {**(db.get("settings") or {}), "currency": db["vehicle"].get("currency")}
    out = {**units.DEFAULTS, "currency": "", "paperwork_label": ""}
    for layer in (shared, own):
        out.update({k: v for k, v in layer.items() if k in out and v})
    return out


def currency_of(db: dict) -> str:
    return settings_of(db)["currency"]


def name_of(db: dict) -> str:
    """What the owner calls it."""
    v = db["vehicle"]
    return v.get("nickname") or " ".join(x for x in (v.get("make"), v.get("model")) if x) or db.get("id") or "Vehicle"


# ---------------------------------------------------------------- basics

def today() -> str:
    return dt.date.today().isoformat()


def now() -> str:
    return dt.datetime.now().replace(microsecond=0).isoformat()


def parse_date(value) -> str:
    """Accept YYYY-MM-DD, DD/MM/YYYY (day first), 'today', 'yesterday'."""
    if value in (None, ""):
        return today()
    s = str(value).strip().lower()
    if s == "today":
        return today()
    if s == "yesterday":
        return (dt.date.today() - dt.timedelta(days=1)).isoformat()
    m = re.fullmatch(r"(\d{4})-(\d{1,2})-(\d{1,2})", s)
    if m:
        y, mo, d = map(int, m.groups())
    else:
        m = re.fullmatch(r"(\d{1,2})[/.](\d{1,2})[/.](\d{2,4})", s)
        if not m:
            raise GarageError(f"Can't read date '{value}'. Use YYYY-MM-DD or DD/MM/YYYY.")
        d, mo, y = map(int, m.groups())
        if y < 100:
            y += 2000
    try:
        return dt.date(y, mo, d).isoformat()
    except ValueError as exc:
        raise GarageError(f"'{value}' is not a real date.") from exc


def opt_date(value):
    return None if value in (None, "") else parse_date(value)


def to_number(value, name="value", integer=False):
    if value in (None, ""):
        return None
    try:
        num = float(str(value).replace(",", "").replace("$", "").strip())
    except ValueError as exc:
        raise GarageError(f"{name} must be a number, got '{value}'.") from exc
    if num < 0:
        raise GarageError(f"{name} can't be negative.")
    return int(round(num)) if integer else round(num, 2)


def check_number(value, name, lo, hi):
    """A number between two limits, which may be negative. For figures that are not money or meter readings."""
    try:
        num = float("nan" if isinstance(value, bool) else value)
    except (TypeError, ValueError):
        num = float("nan")
    if not lo <= num <= hi:
        raise GarageError(f"{name} must be a number from {lo} to {hi}.")
    return int(num) if num == int(num) else num


def as_list(value) -> list:
    if value in (None, ""):
        return []
    if isinstance(value, str):
        return [v.strip() for v in value.split(",") if v.strip()]
    return [str(v).strip() for v in value if str(v).strip()]


def default_db() -> dict:
    return {
        "version": 2,
        "id": "",
        "rev": 0,
        "pack": None,             # {"id", "version", "source"} of the vehicle pack in use
        "vehicle": {
            "nickname": "",
            "make": "", "model": "", "variant": "", "year": None,
            "chassis": "", "body": "", "market": "",
            "engine": "", "power_kw": None, "torque_nm": None,
            "transmission": "", "drive": "",
            "vin": "", "rego": "", "rego_state": "", "rego_expiry": "",
            "colour": "", "paint_hex": "#b9bdc2", "upholstery": "",
            "build_date": "", "purchase_date": "", "purchase_price": None,
            "purchase_reading": None, "insurer": "", "insurance_expiry": "",
            "wheels": "", "tyres_front": "", "tyres_rear": "",
            "currency": "", "notes": "",
        },
        "meter_log": [],
        "issues": [], "records": [], "fuel": [], "reminders": [],
        "documents": [], "notes": [],
        "loans": [], "payments": [], "settings": {},
        "mods": [], "builds": [],              # parts to try on the vehicle, and sets of them
        "fitted": {"mods": {}, "colours": {}}, # the ones that are really on it
        "standard": {},           # figures of the standard vehicle that its pack doesn't have
        "showroom": None,         # a build an assistant asked the dashboard to show
        "part_status": {},
        "schedule_overrides": {}, # the owner's own intervals and items, kept through pack updates
        "part_overrides": {},     # the owner's own wording for parts, likewise
        "focus": None,
    }


def KV():
    return backend.kv(DATA)


def BLOBS():
    return backend.blobs(DATA)


VEHICLE_ID = re.compile(r"[a-z0-9](?:[a-z0-9-]{0,30}[a-z0-9])?")


def check_vehicle_id(vid) -> str:
    """Every vehicle id that reaches a file path, a storage key or a link passes through here."""
    vid = str(vid or "").strip().lower()
    if not VEHICLE_ID.fullmatch(vid):
        raise GarageError("A vehicle id is up to 32 lower-case letters, digits and hyphens, e.g. leaf or cb500f.")
    return vid


def place(vid) -> str:
    """Where a vehicle's record and files are kept."""
    return f"garage/{check_vehicle_id(vid)}"


def record_name(vid) -> str:
    return f"{place(vid)}/record"


def load(vid=None) -> dict:
    """The record of the vehicle asked for."""
    from . import fleet
    vid, garage = fleet.current(vid)
    raw = KV().get(record_name(vid))
    if not raw:
        raise GarageError(f"The record of {vid} is missing.")
    db = read_record(raw, vid, garage)
    _ctx.db, _ctx.used = db, vid
    return db


def read_record(raw: str, vid: str, garage: dict) -> dict:
    db = json.loads(raw)
    base = default_db()
    for key, value in base.items():
        db.setdefault(key, value)
    for key, value in base["vehicle"].items():
        db["vehicle"].setdefault(key, value)
    db["id"], db["_garage"] = vid, garage["settings"]
    return db


def saved_form(db: dict) -> dict:
    return {k: v for k, v in db.items() if not k.startswith("_")}


def save_record(db: dict) -> None:
    KV().set(record_name(db["id"]), json.dumps(saved_form(db), indent=2, ensure_ascii=False) + "\n")


@contextmanager
def edit(vid=None):
    """Load, let the caller change, then save. Each vehicle has its own lock (a file locally, Redis when hosted)."""
    from . import fleet
    vid, _ = fleet.current(vid)
    with KV().lock(record_name(vid)):
        if fleet.row(fleet.index(), vid)["archived"]:          # read again: it may have changed while we waited
            raise GarageError(f"{vid} is archived, so it is read-only. Bring it back first: `{CLI} vehicle restore {vid}`.")
        db = load(vid)
        try:
            yield db
        except BaseException:
            _ctx.db = None              # the changes were not saved: do not serve them to later lookups
            raise
        db["rev"] = int(db.get("rev", 0)) + 1
        db["updated"] = now()
        save_record(db)


def _next_id(db: dict, collection: str) -> str:
    """Record ids are numbered across the whole garage, so REC-014 means one record, whichever vehicle it is on."""
    from . import fleet
    prefix = COLLECTIONS[collection]
    n = KV().serial(prefix)
    if n == 1:                          # a new series, or the counters were lost: carry on after what is there
        top = max(fleet.highest_id(prefix), highest_id(db, prefix))
        if top:
            KV().serial_from(prefix, top)
            n = KV().serial(prefix)
    return f"{prefix}-{n:03d}"


def highest_id(db: dict, prefix: str) -> int:
    collection = next(c for c, p in COLLECTIONS.items() if p == prefix)
    used_ids = [int(m.group(1)) for x in db.get(collection, []) if (m := re.fullmatch(prefix + r"-(\d+)", str(x.get("id"))))]
    return max([int((db.get("counters") or {}).get(prefix, 0)), *used_ids])


def find(db: dict, collection: str, item_id: str) -> dict:
    wanted = str(item_id).strip().upper()
    for item in db[collection]:
        if item["id"].upper() == wanted:
            return item
    raise GarageError(f"No {collection[:-1] if collection.endswith('s') else collection} with id {item_id}.")


def find_any(db: dict, item_id: str):
    wanted = str(item_id).strip().upper()
    for collection, prefix in COLLECTIONS.items():
        if wanted.startswith(prefix + "-"):
            return collection, find(db, collection, wanted)
    raise GarageError(f"Don't recognise id {item_id}.")


def check_part(part):
    if part in (None, ""):
        return None
    part = str(part).strip().lower()
    known = parts_by_id()
    if not known:
        raise GarageError("This vehicle has no parts list.")
    if part not in known:
        import difflib
        near = difflib.get_close_matches(part, known.keys(), n=4, cutoff=0.5)
        hint = f" Did you mean: {', '.join(near)}?" if near else f" Run `{CLI} part list` for ids."
        raise GarageError(f"Unknown part '{part}'.{hint}")
    return part


def check_choice(value, choices, name):
    if value in (None, ""):
        return None
    value = str(value).strip().lower()
    if value not in choices:
        raise GarageError(f"{name} must be one of: {', '.join(choices)} (got '{value}').")
    return value


def _log_reading(db: dict, value, date, source):
    if value is None:
        return
    db["meter_log"].append({"date": date, "value": int(value), "source": source})
    db["meter_log"].sort(key=lambda e: (e["date"], e["value"]))


# ---------------------------------------------------------------- vehicle

def set_vehicle(db: dict, fields: dict) -> dict:
    v = db["vehicle"]
    for key, value in fields.items():
        if key in ("purchase_price",):
            value = to_number(value, key)
        elif key in ("purchase_reading", "year", "power_kw", "torque_nm"):
            value = to_number(value, key, integer=True)
        elif key in ("rego_expiry", "insurance_expiry", "purchase_date"):
            value = opt_date(value) or ""
        elif key == "vin":
            value = str(value or "").strip().upper()
            if value and not re.fullmatch(r"[A-Z0-9][A-Z0-9 -]{3,24}", value):
                raise GarageError("A VIN, frame or hull number is 4 to 25 letters, digits and hyphens.")
            if len(value) == 17 and re.search(r"[IOQ]", value):
                raise GarageError("A 17-character VIN has no I, O or Q. Check it for a 1 or a 0.")
        elif key == "currency":
            value = check_currency(value)
        elif key == "nickname":
            value = " ".join(str(value or "").split())[:60]
        elif key == "paint_hex":
            value = str(value or "").strip()
            if value and not re.fullmatch(r"#[0-9a-fA-F]{6}", value):
                raise GarageError("paint_hex must look like #1c69d4.")
        v[key] = value
    # the vehicle's expiry fields and the Renewals reminders are the same facts: keep them in step
    for field, kind, who in (("insurance_expiry", "insurance", "insurer"), ("rego_expiry", "licence", None)):
        if v.get(field) and (field in fields or (who and who in fields)):
            cur = active_renewal(db, kind)
            provider = v.get(who) if who and who in fields else None
            if not cur or cur.get("due_date") != v[field] or (provider is not None and provider != cur.get("provider")):
                set_renewal(db, kind, v[field], provider=provider)
    return v


currency_prefix = units.currency_prefix


def set_reading(db: dict, value, date=None, source="manual") -> dict:
    value = to_number(value, "meter reading", integer=True)
    if value is None:
        raise GarageError("Give the meter reading.")
    date = parse_date(date)
    _log_reading(db, value, date, source)
    return {"value": value, "date": date}


def meter(db: dict) -> dict:
    """Latest known reading: the highest on record (meters only go up)."""
    best = None
    for e in db["meter_log"]:
        if best is None or e["value"] > best["value"]:
            best = {"value": e["value"], "date": e["date"]}
    return best or {"value": None, "date": None}


def driving_rate(db: dict, window_days=365):
    """Average use a day (km or hours) over the last `window_days` before the latest reading, or None
    when the readings span under 30 days, 100 km or 5 hours (too little to go on)."""
    points = sorted({(e["date"], e["value"]) for e in db["meter_log"] if e.get("date") and e.get("value") is not None})
    if len(points) < 2:
        return None
    last_date, last = max(points, key=lambda p: (p[1], p[0]))
    start = (dt.date.fromisoformat(last_date) - dt.timedelta(days=window_days)).isoformat()
    first_date, first = min((p for p in points if p[0] >= start), key=lambda p: (p[0], p[1]))
    days = (dt.date.fromisoformat(last_date) - dt.date.fromisoformat(first_date)).days
    if days < 30 or last - first < (5 if meter_kind(db) == "hours" else 100):
        return None
    return {"use_per_day": (last - first) / days, "from": first_date, "to": last_date, "reading": last}


def date_for_reading(db: dict, due_reading, rate=None):
    """Rough date the vehicle reaches `due_reading` at its recent rate (None without a rate)."""
    rate = rate or driving_rate(db)
    if due_reading is None or not rate:
        return None
    days = (due_reading - rate["reading"]) / rate["use_per_day"]
    return (dt.date.fromisoformat(rate["to"]) + dt.timedelta(days=round(days))).isoformat()


# ---------------------------------------------------------------- issues

def add_issue(db: dict, title, part=None, severity="medium", description="",
              found_date=None, found_reading=None, estimate=None, source=None,
              status="open") -> dict:
    title = str(title or "").strip()
    if not title:
        raise GarageError("An issue needs a title.")
    issue = {
        "id": _next_id(db, "issues"),
        "title": title,
        "part": check_part(part),
        "severity": check_choice(severity, SEVERITIES, "severity") or "medium",
        "status": check_choice(status, ISSUE_STATUS, "status") or "open",
        "description": str(description or "").strip(),
        "found_date": parse_date(found_date),
        "found_reading": to_number(found_reading, "meter", integer=True),
        "estimate": to_number(estimate, "estimate"),
        "source": str(source or "").strip().upper() or None,
        "resolved_date": None, "resolved_by": None,
        "log": [], "attachments": [],
        "created": now(),
    }
    if issue["source"]:
        find_any(db, issue["source"])
    _log_reading(db, issue["found_reading"], issue["found_date"], issue["id"])
    db["issues"].append(issue)
    return issue


def update_issue(db: dict, issue_id, fields: dict) -> dict:
    issue = find(db, "issues", issue_id)
    for key, value in fields.items():
        if value is None:
            continue
        if key == "part":
            issue["part"] = check_part(value) if value != "none" else None
        elif key == "severity":
            issue["severity"] = check_choice(value, SEVERITIES, "severity")
        elif key == "status":
            status = check_choice(value, ISSUE_STATUS, "status")
            if status in ("fixed", "wontfix") and issue["status"] not in ("fixed", "wontfix"):
                issue["resolved_date"] = issue.get("resolved_date") or today()
            if status in ("open", "monitoring"):
                issue["resolved_date"] = None
                issue["resolved_by"] = None
            issue["status"] = status
        elif key == "estimate":
            issue["estimate"] = to_number(value, "estimate")
        elif key == "found_date":
            issue["found_date"] = parse_date(value)
        elif key == "found_reading":
            issue["found_reading"] = to_number(value, "meter", integer=True)
        elif key in ("title", "description"):
            issue[key] = str(value).strip()
        elif key == "resolved_date":
            issue["resolved_date"] = opt_date(value)
    return issue


def note_issue(db: dict, issue_id, text, date=None) -> dict:
    issue = find(db, "issues", issue_id)
    text = str(text or "").strip()
    if not text:
        raise GarageError("The note is empty.")
    issue["log"].append({"date": parse_date(date), "text": text})
    return issue


def resolve_issue(db: dict, issue_id, record=None, date=None, note=None,
                  status="fixed") -> dict:
    issue = find(db, "issues", issue_id)
    if record:
        rec = find(db, "records", record)
        issue["resolved_by"] = rec["id"]
        if issue["id"] not in rec.setdefault("resolves", []):
            rec["resolves"].append(issue["id"])
        date = date or rec["date"]
    issue["status"] = check_choice(status, ["fixed", "wontfix"], "status")
    issue["resolved_date"] = parse_date(date)
    if note:
        issue["log"].append({"date": issue["resolved_date"], "text": str(note).strip()})
    return issue


# ---------------------------------------------------------------- records

def add_record(db: dict, title, type="service", date=None, reading=None, vendor="",
               cost=None, description="", parts=None, items=None, resolves=None) -> dict:
    title = str(title or "").strip()
    if not title:
        raise GarageError("A record needs a title.")
    known_items = {i["id"] for i in schedule_catalog(db)}
    items = as_list(items)
    for item in items:
        if item not in known_items:
            raise GarageError(f"Unknown service item '{item}'. Run `{CLI} schedule` for ids.")
    rec = {
        "id": _next_id(db, "records"),
        "type": check_choice(type, RECORD_TYPES, "type") or "service",
        "title": title,
        "date": parse_date(date),
        "reading": to_number(reading, "meter", integer=True),
        "vendor": str(vendor or "").strip(),
        "cost": to_number(cost, "cost"),
        "description": str(description or "").strip(),
        "parts": [check_part(p) for p in as_list(parts)],
        "items": items,
        "resolves": [],
        "attachments": [],
        "created": now(),
    }
    _log_reading(db, rec["reading"], rec["date"], rec["id"])
    db["records"].append(rec)
    for issue_id in as_list(resolves):
        resolve_issue(db, issue_id, record=rec["id"])
    db["records"].sort(key=lambda r: (r["date"], r["id"]))
    return rec


def update_record(db: dict, record_id, fields: dict) -> dict:
    rec = find(db, "records", record_id)
    known_items = {i["id"] for i in schedule_catalog(db)}
    for key, value in fields.items():
        if value is None:
            continue
        if key == "type":
            rec["type"] = check_choice(value, RECORD_TYPES, "type")
        elif key == "date":
            rec["date"] = parse_date(value)
        elif key == "reading":
            rec["reading"] = to_number(value, "meter", integer=True)
            _log_reading(db, rec["reading"], rec["date"], rec["id"])
        elif key == "cost":
            rec["cost"] = to_number(value, "cost")
        elif key == "parts":
            rec["parts"] = [check_part(p) for p in as_list(value)]
        elif key == "items":
            items = as_list(value)
            for item in items:
                if item not in known_items:
                    raise GarageError(f"Unknown service item '{item}'.")
            rec["items"] = items
        elif key in ("title", "vendor", "description"):
            rec[key] = str(value).strip()
        elif key == "owner_cost":
            # whose cost it is: True = the owner's even before the purchase date (a pre-purchase
            # inspection), False = not the owner's; "auto" goes back to the purchase-date rule
            if value == "auto":
                rec.pop("owner_cost", None)
            else:
                rec["owner_cost"] = bool(value)
        elif key == "resolves":
            for issue_id in as_list(value):
                resolve_issue(db, issue_id, record=rec["id"])
    db["records"].sort(key=lambda r: (r["date"], r["id"]))
    return rec


# ---------------------------------------------------------------- fuel

def add_fuel(db: dict, litres, reading, cost=None, date=None, full=True, station="",
             ron=None, notes="") -> dict:
    litres = to_number(litres, "litres")
    reading = to_number(reading, "meter", integer=True)
    if not litres or reading is None:
        raise GarageError("A fill needs the amount and the meter reading.")
    entry = {
        "id": _next_id(db, "fuel"),
        "date": parse_date(date),
        "reading": reading,
        "litres": litres,
        "cost": to_number(cost, "cost"),
        "full": bool(full),
        "station": str(station or "").strip(),
        "ron": to_number(ron, "RON", integer=True),
        "notes": str(notes or "").strip(),
    }
    _log_reading(db, reading, entry["date"], entry["id"])
    db["fuel"].append(entry)
    db["fuel"].sort(key=lambda f: (f["reading"], f["date"]))
    return entry


def update_fuel(db: dict, fuel_id, fields: dict) -> dict:
    entry = find(db, "fuel", fuel_id)
    for key, value in fields.items():
        if value is None:
            continue
        if key in ("litres", "cost"):
            entry[key] = to_number(value, key)
        elif key in ("reading", "ron"):
            entry[key] = to_number(value, key, integer=True)
        elif key == "date":
            entry["date"] = parse_date(value)
        elif key == "full":
            entry["full"] = bool(value)
        elif key in ("station", "notes"):
            entry[key] = str(value).strip()
    db["fuel"].sort(key=lambda f: (f["reading"], f["date"]))
    return entry


def fuel_stats(db: dict) -> dict:
    """Full-to-full consumption: litres added since the previous full fill, per 100 km or 100 hours."""
    fills = sorted(db["fuel"], key=lambda f: (f["reading"], f["date"]))
    points, pending, last_full = [], 0.0, None
    for f in fills:
        if last_full is None:
            if f["full"]:
                last_full = f
            continue
        pending += f["litres"]
        if f["full"]:
            used = f["reading"] - last_full["reading"]
            if used > 0:
                points.append({"id": f["id"], "date": f["date"], "reading": f["reading"],
                               "use": used, "litres": round(pending, 2),
                               "per_100": round(pending / used * 100, 2)})
            pending, last_full = 0.0, f
    total_l = sum(p["litres"] for p in points)
    total_use = sum(p["use"] for p in points)
    cost = sum(f["cost"] or 0 for f in fills)
    litres = sum(f["litres"] for f in fills)
    return {
        "fills": len(fills),
        "litres": round(litres, 1),
        "cost": round(cost, 2),
        "avg_per_100": round(total_l / total_use * 100, 2) if total_use else None,
        "avg_price": round(cost / litres, 3) if litres and cost else None,
        "measured_use": total_use,
        "points": points,
    }


# ---------------------------------------------------------------- reminders

def add_reminder(db: dict, title, due_date=None, due_reading=None, repeat_months=None,
                 repeat_use=None, part=None, notes="") -> dict:
    title = str(title or "").strip()
    if not title:
        raise GarageError("A reminder needs a title.")
    due_date = opt_date(due_date)
    due_reading = to_number(due_reading, "meter", integer=True)
    if not due_date and due_reading is None:
        raise GarageError("A reminder needs a due date, a due meter reading, or both.")
    rem = {
        "id": _next_id(db, "reminders"),
        "title": title,
        "due_date": due_date,
        "due_reading": due_reading,
        "repeat_months": to_number(repeat_months, "repeat months", integer=True),
        "repeat_use": to_number(repeat_use, "repeat distance or hours", integer=True),
        "part": check_part(part),
        "notes": str(notes or "").strip(),
        "done": False, "done_date": None,
        "created": now(),
    }
    db["reminders"].append(rem)
    return rem


def _add_months(date_iso: str, months: int) -> str:
    d = dt.date.fromisoformat(date_iso)
    month = d.month - 1 + months
    year, month = d.year + month // 12, month % 12 + 1
    day = min(d.day, [31, 29 if year % 4 == 0 and (year % 100 or year % 400 == 0) else 28,
                      31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1])
    return dt.date(year, month, day).isoformat()


def complete_reminder(db: dict, reminder_id, date=None):
    rem = find(db, "reminders", reminder_id)
    rem["done"], rem["done_date"] = True, parse_date(date)
    follow = None
    if rem.get("repeat_months") or rem.get("repeat_use"):
        reading = meter(db)["value"]
        follow = add_reminder(
            db, rem["title"],
            due_date=_add_months(rem["due_date"] or rem["done_date"], rem["repeat_months"])
            if rem.get("repeat_months") else None,
            due_reading=(rem["due_reading"] or reading or 0) + rem["repeat_use"] if rem.get("repeat_use") else None,
            repeat_months=rem.get("repeat_months"), repeat_use=rem.get("repeat_use"),
            part=rem.get("part"), notes=rem.get("notes", ""))
        for key in ("renewal", "provider", "ref"):
            if rem.get(key):
                follow[key] = rem[key]
    return rem, follow


def update_reminder(db: dict, reminder_id, fields: dict) -> dict:
    rem = find(db, "reminders", reminder_id)
    for key, value in fields.items():
        if value is None:
            continue
        if key == "due_date":
            rem["due_date"] = opt_date(value)
        elif key in ("due_reading", "repeat_months", "repeat_use"):
            rem[key] = to_number(value, key, integer=True)
        elif key == "part":
            rem["part"] = check_part(value)
        elif key in ("title", "notes", "provider", "ref"):
            rem[key] = str(value).strip()
        elif key == "done":
            rem["done"] = bool(value)
            rem["done_date"] = today() if value else None
    return rem


# ---------------------------------------------------------------- renewals

RENEWALS = {
    "insurance": {
        "title": "Insurance renewal",
        "label": "Insurance",
        "provider_label": "Insurer",
        "ref_label": "Policy number",
        "alert_days": [45, 30, 14, 7, 3, 1, 0],
        "tip": ("Compare quotes a few weeks before the expiry date. If the vehicle is on finance, the lender may "
                "require comprehensive cover and a copy of the new certificate."),
    },
    "licence": {
        "title": "Registration renewal",
        "label": "Registration or road tax",
        "provider_label": "Issued by",
        "ref_label": "Reference",
        "alert_days": [45, 30, 14, 7, 3, 1, 0],
        "tip": ("Check what your authority asks for: often valid insurance and a recent roadworthiness or "
                "emissions test. Book any test a couple of weeks before the expiry date."),
    },
}


def renewal_meta(db: dict, kind: str) -> dict:
    """Wording for a renewal: the country's usual name for the paperwork, or the owner's own label."""
    meta = RENEWALS[kind]
    if kind != "licence":
        return meta
    label = next((x for s in (db.get("settings") or {}, db.get("_garage") or {})
                  if (x := s.get("paperwork_label") or units.country_defaults(s.get("country", "")).get("paperwork"))), None)
    return {**meta, "label": label, "title": f"{label} renewal"} if label else meta


def _check_renewal(kind) -> str:
    kind = str(kind or "").strip().lower()
    kind = {"license": "licence", "registration": "licence", "rego": "licence", "tax": "licence", "road-tax": "licence",
            "inspection": "licence", "insure": "insurance"}.get(kind, kind)
    if kind not in RENEWALS:
        raise GarageError(f"Unknown renewal '{kind}': use {' or '.join(RENEWALS)}.")
    return kind


def active_renewal(db: dict, kind) -> dict | None:
    kind = _check_renewal(kind)
    rows = [r for r in db["reminders"] if r.get("renewal") == kind and not r.get("done")]
    return min(rows, key=lambda r: r.get("due_date") or "9999") if rows else None


def set_renewal(db: dict, kind, expires, provider=None, ref=None, notes=None) -> dict:
    """Set when the insurance or registration expires. Renewing it later is the same call with the new date:
    the old reminder is marked done and a new one is made, so the history stays."""
    kind = _check_renewal(kind)
    expires = opt_date(expires)
    if not expires:
        raise GarageError("Give the expiry date (YYYY-MM-DD).")
    cur = active_renewal(db, kind)
    if cur and cur.get("due_date") and expires > cur["due_date"]:
        cur["done"], cur["done_date"] = True, today()           # renewed: close the old period
        provider = cur.get("provider") if provider is None else provider
        ref = cur.get("ref") if ref is None else ref
        cur = None
    if cur is None:
        cur = add_reminder(db, renewal_meta(db, kind)["title"], due_date=expires, repeat_months=12,
                           notes=notes or "")
        cur["renewal"] = kind
    else:
        cur["due_date"] = expires
        if notes is not None:
            cur["notes"] = str(notes).strip()
    if provider is not None:
        cur["provider"] = str(provider).strip()
    if ref is not None:
        cur["ref"] = str(ref).strip()
    v = db["vehicle"]
    if kind == "insurance":
        v["insurance_expiry"] = expires
        if cur.get("provider"):
            v["insurer"] = cur["provider"]
    else:
        v["rego_expiry"] = expires
    return cur


def renewal_status(db: dict) -> list:
    rows = {r["id"]: r for r in reminder_status(db)}
    out = []
    for kind in RENEWALS:
        meta = renewal_meta(db, kind)
        cur = active_renewal(db, kind)
        row = rows.get(cur["id"]) if cur else None
        last = max((r for r in db["reminders"] if r.get("renewal") == kind and r.get("done")),
                   key=lambda r: r.get("done_date") or "", default=None)
        out.append({"kind": kind, "label": meta["label"], "tip": meta["tip"],
                    "provider_label": meta["provider_label"], "ref_label": meta["ref_label"],
                    "reminder": row, "state": row["state"] if row else "unknown",
                    "last_renewed": last.get("done_date") if last else None})
    return out


# ---------------------------------------------------------------- notes

def add_note(db: dict, text, part=None, date=None) -> dict:
    text = str(text or "").strip()
    if not text:
        raise GarageError("The note is empty.")
    note = {"id": _next_id(db, "notes"), "date": parse_date(date),
            "text": text, "part": check_part(part)}
    db["notes"].append(note)
    return note


# ---------------------------------------------------------------- documents

def _slug(name: str) -> str:
    stem = re.sub(r"[^a-zA-Z0-9]+", "-", name).strip("-").lower()
    return stem[:60] or "file"


def add_document(db: dict, name, data: bytes | None = None, src: Path | None = None,
                 category="other", link=None, date=None, notes="", presized=None,
                 stored_as: str | None = None) -> dict:
    """Store a file. Give either raw bytes (upload) or a source path (CLI)."""
    if src is not None:
        src = Path(src).expanduser()
        if not src.is_file():
            raise GarageError(f"No file at {src}.")
        name = name or src.name
    name = str(name or "").strip()
    if not name:
        raise GarageError("The file needs a name.")
    ext = _ext(src.name if src else name)
    if not Path(name).suffix and ext:
        display = name
    else:
        display = name
        ext = _ext(name) or ext
    if stored_as:
        m = re.match(r"^(DOC-\d+)-[a-z0-9-]+(\.[a-z0-9]+)?$", stored_as)
        if not m or any(d["id"] == m.group(1) for d in db["documents"]):
            raise GarageError("That upload slot is not valid any more; upload the file again.")
        doc_id, stored = m.group(1), stored_as
    else:
        doc_id = _next_id(db, "documents")
        stored = f"{doc_id}-{_slug(Path(display).stem)}{ext}"
    mime = mimetypes.guess_type(stored)[0] or "application/octet-stream"
    if src is not None:
        data = src.read_bytes()
    if presized is not None:
        size = int(presized)          # the bytes already went straight to the blob store
    else:
        size = BLOBS().put(document_key(db, stored), data or b"", mime)
    link_id = None
    if link:
        collection, item = find_any(db, link)
        if collection not in LINKABLE:
            raise GarageError("Files can be linked to a record (REC-…), an issue (ISS-…), a loan (LN-…) "
                              "or a payment (PAY-…).")
        item.setdefault("attachments", []).append(doc_id)
        link_id = item["id"]
    doc = {
        "id": doc_id,
        "name": display,
        "stored": stored,
        "size": size,
        "mime": mime,
        "category": check_choice(category, DOC_CATEGORIES, "category") or "other",
        "date": parse_date(date),
        "link": link_id,
        "notes": str(notes or "").strip(),
        "added": now(),
    }
    db["documents"].append(doc)
    return doc


def update_document(db: dict, doc_id, fields: dict) -> dict:
    doc = find(db, "documents", doc_id)
    for key, value in fields.items():
        if value is None:
            continue
        if key == "category":
            doc["category"] = check_choice(value, DOC_CATEGORIES, "category")
        elif key == "date":
            doc["date"] = parse_date(value)
        elif key in ("name", "notes"):
            doc[key] = str(value).strip()
        elif key == "link":
            if doc.get("link"):
                _, old = find_any(db, doc["link"])
                old["attachments"] = [a for a in old.get("attachments", []) if a != doc["id"]]
                doc["link"] = None
            if value:
                collection, item = find_any(db, value)
                if collection not in LINKABLE:
                    raise GarageError("Files can be linked to a record, an issue, a loan or a payment.")
                item.setdefault("attachments", []).append(doc["id"])
                doc["link"] = item["id"]
    return doc


def _ext(name) -> str:
    """The file ending, in the letters and digits a stored name may have."""
    ext = re.sub(r"[^a-z0-9]", "", Path(str(name)).suffix.lower())[:12]
    return f".{ext}" if ext else ""


def plain_name(name) -> str:
    """A file name with no folders in it."""
    name = re.split(r"[/\\]", str(name or ""))[-1].strip()
    if not name or name.startswith(".") or "\0" in name:
        raise GarageError("The file needs a plain name.")
    return name


def document_key(db: dict, stored) -> str:
    """The storage key of one of this vehicle's documents. The vehicle's own folder is part of it, so the name of
    another vehicle's file finds nothing here."""
    if not re.fullmatch(r"DOC-\d+-[^/\\\0]+", str(stored or "")):
        raise GarageError("That is not the name of a stored document.")
    return f"{place(db['id'])}/files/{stored}"


def folder(what: str) -> str:
    """A folder of the vehicle being worked on, e.g. its manuals."""
    return f"{place(_db()['id'])}/{what}"


def document_path(db: dict, doc: dict):
    """Where the file is on disk (local mode), or its key in the blob store (hosted)."""
    blobs, key = BLOBS(), document_key(db, doc["stored"])
    return blobs.path(key) if not blobs.hosted else f"blob:{key}"


def document_bytes(db: dict, doc: dict) -> bytes:
    data = BLOBS().get(document_key(db, doc["stored"]))
    if data is None:
        raise GarageError(f"The file for {doc['id']} is missing.")
    return data


def plan_document(db: dict, name: str) -> dict:
    """Reserve an id and storage key for a file that will be uploaded straight to the blob store."""
    name = str(name or "").strip()
    if not name:
        raise GarageError("The file needs a name.")
    ext = _ext(name)
    doc_id = _next_id(db, "documents")
    return {"id": doc_id, "stored": f"{doc_id}-{_slug(Path(name).stem)}{ext}", "name": name}


# ---------------------------------------------------------------- delete

def delete(db: dict, item_id) -> dict:
    """Remove an entry. Uploaded files are moved to the vehicle's trash folder, not erased."""
    collection, item = find_any(db, item_id)
    if collection == "loans" and any(p["loan"] == item["id"] for p in db["payments"]):
        raise GarageError(f"{item['id']} has payments recorded; delete those first.")
    db[collection] = [i for i in db[collection] if i["id"] != item["id"]]
    if collection in ("loans", "payments"):
        for doc in db["documents"]:
            if doc.get("link") == item["id"]:
                doc["link"] = None
        if collection == "payments":
            loan = next((x for x in db["loans"] if x["id"] == item["loan"]), None)
            if loan and loan["status"] != "active" and loan.get("settled_date") == item["date"]:
                loan["status"], loan["settled_date"] = "active", None
                for step in loan["steps"]:
                    if step["id"] == "final_payment":
                        step["done"], step["date"] = False, None
    if collection == "documents":
        BLOBS().move(document_key(db, item["stored"]), f"{place(db['id'])}/trash/{item['stored']}")
        for coll in LINKABLE:
            for other in db[coll]:
                if item["id"] in other.get("attachments", []):
                    other["attachments"].remove(item["id"])
    if collection in ("documents", "mods", "builds"):
        from . import mods
        mods.forget(db, collection, item["id"])
    elif collection == "records":
        for issue in db["issues"]:
            if issue.get("resolved_by") == item["id"]:
                issue["resolved_by"] = None
        for doc in db["documents"]:
            if doc.get("link") == item["id"]:
                doc["link"] = None
    elif collection == "issues":
        for rec in db["records"]:
            if item["id"] in rec.get("resolves", []):
                rec["resolves"].remove(item["id"])
        for doc in db["documents"]:
            if doc.get("link") == item["id"]:
                doc["link"] = None
    db["meter_log"] = [e for e in db["meter_log"] if e.get("source") != item["id"]]
    return item


# ---------------------------------------------------------------- parts

def set_part_status(db: dict, part, status, note="", date=None) -> dict:
    part = check_part(part)
    if status in ("clear", "none", None, ""):
        db["part_status"].pop(part, None)
        return {"part": part, "status": None}
    entry = {"status": check_choice(status, PART_STATUS, "status"),
             "note": str(note or "").strip(), "date": parse_date(date)}
    db["part_status"][part] = entry
    return {"part": part, **entry}


def part_states(db: dict) -> dict:
    """Status of every part: the worst of its open issues and any manual mark."""
    states = {}
    for part in parts_by_id(db):
        manual = db["part_status"].get(part)
        states[part] = {
            "status": manual["status"] if manual else None,
            "note": manual["note"] if manual else "",
            "checked": manual["date"] if manual else None,
            "issues": [],
        }
    for issue in db["issues"]:
        if issue["status"] not in ("open", "monitoring") or not issue.get("part"):
            continue
        state = states.get(issue["part"])
        if state is None:
            continue
        state["issues"].append(issue["id"])
        derived = SEVERITY_TO_STATUS[issue["severity"]]
        if STATUS_RANK[derived] > STATUS_RANK[state["status"]]:
            state["status"] = derived
    return states


# ---------------------------------------------------------------- focus

def set_focus(db: dict, steps, title="") -> dict:
    """Point the dashboard's 3D view at one or more parts, each with a note."""
    clean = []
    for step in steps:
        part = check_part(step.get("part"))
        if not part:
            raise GarageError("Each step needs a part id.")
        clean.append({"part": part, "note": str(step.get("note") or "").strip()})
    if not clean:
        raise GarageError("Nothing to point at.")
    db["focus"] = {"id": int(db.get("rev", 0)) + 1, "title": str(title or "").strip(),
                   "steps": clean, "time": now()}
    return db["focus"]


def clear_focus(db: dict) -> None:
    db["focus"] = None


# ---------------------------------------------------------------- schedule

def _days_until(date_iso):
    return (dt.date.fromisoformat(date_iso) - dt.date.today()).days


def _due_state(db, use_left, days_left, known=True, interval=None, months=None):
    """Soon = within 1,500 km (or 15 hours) or 45 days, and less for something that comes round often."""
    near = min(15 if meter_kind(db) == "hours" else 1500, (interval or 10**9) * 0.15)
    close = min(45, (months or 999) * 30 * 0.15)
    if not known:
        return "unknown"
    if (use_left is not None and use_left < 0) or (days_left is not None and days_left < 0):
        return "overdue"
    if (use_left is not None and use_left <= near) or (days_left is not None and days_left <= close):
        return "soon"
    return "ok"


def schedule_status(db: dict) -> list:
    reading = meter(db)["value"]
    out = []
    for item in schedule_catalog(db):
        if item.get("disabled"):
            continue
        last = None
        for rec in db["records"]:
            if item["id"] in rec.get("items", []):
                if last is None or rec["date"] >= last["date"]:
                    last = rec
        row = {**item, "last_date": None, "last_reading": None, "last_record": None,
               "due_date": None, "due_reading": None, "use_left": None, "days_left": None}
        if last:
            row.update(last_date=last["date"], last_reading=last["reading"], last_record=last["id"])
            if item.get("interval_use") and last["reading"] is not None:
                row["due_reading"] = last["reading"] + item["interval_use"]
                if reading is not None:
                    row["use_left"] = row["due_reading"] - reading
            if item.get("interval_months"):
                row["due_date"] = _add_months(last["date"], item["interval_months"])
                row["days_left"] = _days_until(row["due_date"])
        has_interval = bool(item.get("interval_use") or item.get("interval_months"))
        if not has_interval:
            row["state"] = "condition"
        else:
            row["state"] = _due_state(db, row["use_left"], row["days_left"], bool(last), item.get("interval_use"), item.get("interval_months"))
        out.append(row)
    return out


def reminder_status(db: dict) -> list:
    reading = meter(db)["value"]
    out = []
    for rem in db["reminders"]:
        row = dict(rem)
        row["use_left"] = rem["due_reading"] - reading if rem.get("due_reading") is not None and reading is not None else None
        row["days_left"] = _days_until(rem["due_date"]) if rem.get("due_date") else None
        row["state"] = "done" if rem["done"] else _due_state(db, row["use_left"], row["days_left"], True, rem.get("repeat_use"), rem.get("repeat_months"))
        out.append(row)
    order = {"overdue": 0, "soon": 1, "ok": 2, "done": 3}
    out.sort(key=lambda r: (order[r["state"]], r["due_date"] or "9999", r["due_reading"] or 10**9))
    return out


# ---------------------------------------------------------------- totals

def spend(db: dict) -> dict:
    by_type, by_year, by_month = {}, {}, {}
    total = 0.0
    for rec in db["records"]:
        if rec["type"] == "purchase" or not rec.get("cost"):
            continue
        total += rec["cost"]
        by_type[rec["type"]] = round(by_type.get(rec["type"], 0) + rec["cost"], 2)
        by_year[rec["date"][:4]] = round(by_year.get(rec["date"][:4], 0) + rec["cost"], 2)
        key = rec["date"][:7]
        by_month.setdefault(key, {})
        by_month[key][rec["type"]] = round(by_month[key].get(rec["type"], 0) + rec["cost"], 2)
    fuel_total = 0.0
    for f in db["fuel"]:
        if not f.get("cost"):
            continue
        fuel_total += f["cost"]
        by_year[f["date"][:4]] = round(by_year.get(f["date"][:4], 0) + f["cost"], 2)
        key = f["date"][:7]
        by_month.setdefault(key, {})
        by_month[key]["fuel"] = round(by_month[key].get("fuel", 0) + f["cost"], 2)
    if fuel_total:
        by_type["fuel"] = round(fuel_total, 2)
    return {"total": round(total + fuel_total, 2), "by_type": by_type,
            "by_year": dict(sorted(by_year.items())),
            "by_month": dict(sorted(by_month.items())),
            **_owner_split(db)}


def _owner_split(db: dict) -> dict:
    """Running costs since the owner bought the vehicle (`mine`) and the previous owner's recorded work (`before`),
    plus what the vehicle's finance has cost so far (interest and charges; capital is not a running cost)."""
    since = db["vehicle"].get("purchase_date")
    mine = {"total": 0.0, "by_type": {}, "by_year": {}, "count": 0}
    before = {"total": 0.0, "count": 0, "first": None, "last": None}
    items = [(r["date"], r["type"], r.get("cost"), r.get("owner_cost"))
             for r in db["records"] if r["type"] != "purchase"]
    items += [(f["date"], "fuel", f.get("cost"), None) for f in db["fuel"]]
    for date, kind, cost, owner_cost in items:
        if not cost:
            continue
        # a record marked owner_cost overrides the date rule (e.g. the pre-purchase inspection)
        if owner_cost is False or (owner_cost is None and since and date < since):
            before["total"] += cost
            before["count"] += 1
            before["first"] = min(before["first"] or date, date)
            before["last"] = max(before["last"] or date, date)
        else:
            mine["total"] += cost
            mine["count"] += 1
            mine["by_type"][kind] = round(mine["by_type"].get(kind, 0) + cost, 2)
            mine["by_year"][date[:4]] = round(mine["by_year"].get(date[:4], 0) + cost, 2)
    mine["total"], before["total"] = round(mine["total"], 2), round(before["total"], 2)
    days = (dt.date.fromisoformat(today()) - dt.date.fromisoformat(since)).days if since else None
    mine["days"] = days
    mine["per_month"] = round(mine["total"] / days * 30.4375, 2) if days and days >= 60 else None
    interest = sum(p["amount"] for p in db.get("payments", []) if p["kind"] == "instalment"
                   and any(l["id"] == p["loan"] and l.get("structure") == "revolving" for l in db.get("loans", [])))
    charges = sum(p["amount"] for p in db.get("payments", []) if p["kind"] == "charge")
    return {"since": since, "mine": mine, "before": before,
            "finance_costs": {"interest": round(interest, 2), "charges": round(charges, 2),
                              "total": round(interest + charges, 2)}}


def finance_snapshot(db: dict) -> dict:
    from . import finance
    snap = finance.snapshot(db)
    snap["due"] = finance.due_items(db)
    return snap


def snapshot(db: dict) -> dict:
    """Everything the dashboard needs, including derived values."""
    from . import mods
    status = pack_status(db)
    if status and status.get("error"):         # enough to say what is wrong and choose another pack
        return {"id": db["id"], "name": name_of(db), "rev": db["rev"], "today": today(), "vehicle": db["vehicle"],
                "meter": meter(db), "issues": db["issues"], "focus": None, "pack": status, "settings": settings_of(db),
                "own_settings": own_settings(db), "app": {"name": brand.NAME, "short": brand.SHORT, "cli": brand.CLI, "version": brand.VERSION}}
    states = part_states(db)
    open_issues = [i for i in db["issues"] if i["status"] in ("open", "monitoring")]
    return {
        "id": db["id"],
        "name": name_of(db),
        "rev": db["rev"],
        "updated": db.get("updated"),
        "today": today(),
        "vehicle": db["vehicle"],
        "meter": meter(db),
        "meter_log": db["meter_log"],
        "issues": db["issues"],
        "records": db["records"],
        "fuel": db["fuel"],
        "documents": db["documents"],
        "notes": db["notes"],
        "reminders": reminder_status(db),
        "renewals": renewal_status(db),
        "schedule": schedule_status(db),
        "part_states": states,
        "focus": db.get("focus"),
        "modding": mods.snapshot(db),
        "fuel_stats": fuel_stats(db),
        "spend": spend(db),
        "finance": finance_snapshot(db),
        "summary": {
            "open_issues": len(open_issues),
            "by_severity": {s: sum(1 for i in open_issues if i["severity"] == s) for s in SEVERITIES},
            "estimate_total": round(sum(i["estimate"] or 0 for i in open_issues), 2),
        },
        "pack": status,
        "settings": settings_of(db),
        "own_settings": own_settings(db),
        "app": {"name": brand.NAME, "short": brand.SHORT, "cli": brand.CLI, "version": brand.VERSION},
        "choices": {"severities": SEVERITIES, "issue_status": ISSUE_STATUS,
                    "part_status": PART_STATUS, "record_types": RECORD_TYPES,
                    "doc_categories": DOC_CATEGORIES},
    }


# ---------------------------------------------------------------- the vehicle pack and the owner's settings

SETTING_KEYS = ("distance", "volume", "economy", "country", "steering", "paperwork_label")


def read_settings(fields: dict) -> dict:
    """Check settings as given. A country fills in currency, units and steering side unless they are given too;
    "" or "default" stays as "" (nothing chosen here)."""
    fields = {k: "" if str(v).strip().lower() == "default" else v for k, v in fields.items() if v is not None}
    if fields.get("country"):
        code = str(fields["country"]).strip().upper()
        base = units.country_defaults(code)
        if not base and not re.fullmatch(r"[A-Z]{2}", code):
            raise GarageError("country is a two-letter code, e.g. DE, US or IN.")
        for key in ("distance", "volume", "economy", "steering", "currency"):
            if base and key not in fields:
                fields[key] = base[key]
        fields["country"] = code
    for key, allowed in (("distance", units.DISTANCES), ("volume", units.VOLUMES),
                         ("economy", units.ECONOMIES), ("steering", units.STEERING)):
        if key in fields:
            fields[key] = check_choice(fields[key], allowed, key) or ""
    if "currency" in fields:
        fields["currency"] = check_currency(fields["currency"])
    if "paperwork_label" in fields:
        fields["paperwork_label"] = str(fields["paperwork_label"]).strip()[:60]
    return {k: v for k, v in fields.items() if k in SETTING_KEYS or k == "currency"}


def check_currency(value) -> str:
    value = str(value or "").strip().upper()
    if value and not re.fullmatch(r"[A-Z]{3}", value):
        raise GarageError("currency is a three-letter code, e.g. EUR or USD.")
    return value


def set_settings(db: dict, fields: dict) -> dict:
    """This vehicle's own country, currency and units, in place of the garage's. "" goes back to the garage's."""
    for key, value in read_settings(fields).items():
        if key == "currency":
            db["vehicle"]["currency"] = value
        elif value:
            db["settings"][key] = value
        else:
            db["settings"].pop(key, None)
    return own_settings(db)


def own_settings(db: dict) -> dict:
    own = {**db["settings"], "currency": db["vehicle"].get("currency")}
    return {k: v for k, v in own.items() if v and (k in SETTING_KEYS or k == "currency")}


DRIVE_NAMES = {"fwd": "Front-wheel drive", "rwd": "Rear-wheel drive", "awd": "All-wheel drive"}


def use_pack(db: dict, chosen, fill=True) -> dict:
    """Point the vehicle at a pack. Fills in empty vehicle details from it and never clears what is there."""
    info = chosen.info
    old = db.get("pack")
    db["pack"] = {"id": chosen.id, "version": chosen.version, "source": "bundled" if chosen.source == "bundled" else "local",
                 "since": today(), "baseline": _baseline(chosen)}
    if fill:
        v = db["vehicle"]
        eng, dr = info.get("engine") or {}, info.get("drivetrain") or {}
        years, colours = info.get("years") or {}, info.get("colours") or []
        facts = {
            "make": info["make"], "model": info["model"], "chassis": info.get("generation", ""),
            "body": (info.get("body") or {}).get("style", "").replace("suv", "SUV"),
            "engine": packs.describe_engine(info), "power_kw": eng.get("power_kw") or dr.get("power_kw"),
            "torque_nm": eng.get("torque_nm") or dr.get("torque_nm"), "transmission": dr.get("transmission", ""),
            "drive": DRIVE_NAMES.get(dr.get("drive"), ""),
            "year": years.get("from") if years.get("from") and years.get("from") == years.get("to") else None,
            "tyres_front": (info.get("tyres") or {}).get("front", ""), "tyres_rear": (info.get("tyres") or {}).get("rear", ""),
        }
        changed = bool(old) and old["id"] != chosen.id
        for key, value in facts.items():
            if changed or v.get(key) in (None, ""):          # a different vehicle: its facts replace the old one's
                v[key] = value if value is not None else (None if key in ("year", "power_kw", "torque_nm") else "")
        if colours and (changed or (not v.get("colour") and v.get("paint_hex") in ("", default_db()["vehicle"]["paint_hex"]))):
            v["paint_hex"] = colours[0]["hex"]
            v["colour"] = "" if changed else v.get("colour", "")
    sides = info.get("steering") or []
    if len(sides) == 1 and settings_of(db)["steering"] != sides[0]:
        db["settings"]["steering"] = sides[0]
    _ctx.db = db
    return db["pack"]


def _baseline(p) -> dict:
    """What the pack said when the owner took this version, so an update can show what changed."""
    return {"intervals": {i["id"]: [i["interval_use"], i.get("interval_months")] for i in p.intervals()},
            "parts": [x["id"] for x in p.parts["parts"]]}


def pack_changes(db: dict, new) -> dict:
    """Differences between the version the vehicle was on and `new`, with the owner's overrides marked."""
    base = (db.get("pack") or {}).get("baseline") or {"intervals": {}, "parts": []}
    after = _baseline(new)
    over = db.get("schedule_overrides") or {}
    items = [{"id": i, "before": base["intervals"].get(i), "after": v, "yours": bool(over.get(i))}
             for i, v in after["intervals"].items() if base["intervals"].get(i) != v]
    return {"from": (db.get("pack") or {}).get("version"), "to": new.version, "intervals": items,
            "items_removed": sorted(set(base["intervals"]) - set(after["intervals"])),
            "parts_added": sorted(set(after["parts"]) - set(base["parts"])),
            "parts_removed": sorted(set(base["parts"]) - set(after["parts"]))}


def pack_status(db: dict) -> dict | None:
    ref = db.get("pack")
    if not ref:
        return None
    try:
        p = pack(db)
    except GarageError as exc:
        return {"id": ref["id"], "version": ref["version"], "error": str(exc)}
    return {**p.summary(), "using": ref["version"], "origin": p.source,
            "update_ready": packs.version_key(p.version) > packs.version_key(ref["version"]),
            "edits": {"schedule": len(db.get("schedule_overrides") or {}), "parts": len(db.get("part_overrides") or {})}}


def set_schedule_override(db: dict, item_id, fields: dict) -> dict:
    """The owner's own interval, name or note for a service item, or a new item of their own."""
    item_id = str(item_id or "").strip().lower()
    p = pack(db)
    known = {i["id"] for i in p.schedule["items"]} if p else set()
    over = db["schedule_overrides"]
    if item_id not in known and item_id not in over:
        if not fields.get("name"):
            near = ", ".join(sorted(known)[:12])
            raise GarageError(f"No service item '{item_id}'. Known: {near}. To add your own item, give it a name.")
        if not packs.PART_RE.match(item_id):
            raise GarageError("An item id is lower-case letters, digits and underscores, e.g. ceramic_coating.")
        over[item_id] = {"custom": True}
    row = over.setdefault(item_id, {})
    for key in ("interval_use", "interval_months"):
        if key in fields and fields[key] is not None:
            row[key] = to_number(fields[key], key.replace("_", " "), integer=True) or None
    for key in ("name", "note"):
        if fields.get(key) is not None:
            row[key] = str(fields[key]).strip()
    if fields.get("part"):
        row["part"] = check_part(fields["part"])
    if fields.get("disabled") is not None:
        row["disabled"] = bool(fields["disabled"])
        if not row["disabled"]:
            row.pop("disabled")
    if not row:
        over.pop(item_id)
    return row


def reset_schedule_override(db: dict, item_id) -> None:
    if db["schedule_overrides"].pop(str(item_id).strip().lower(), None) is None:
        raise GarageError(f"You have no changes on '{item_id}'.")


def set_part_override(db: dict, part, fields: dict) -> dict:
    """The owner's own wording for a part. An empty value goes back to the pack's text."""
    part = check_part(part)
    row = dict(db["part_overrides"].get(part) or {})
    for key in PART_TEXT_FIELDS:
        if key in fields and fields[key] is not None:
            text = str(fields[key]).strip()[:4000]
            if text:
                row[key] = text
            else:
                row.pop(key, None)
    if row:
        db["part_overrides"][part] = row
    else:
        db["part_overrides"].pop(part, None)
    return row
