"""Create a vehicle pack from a template, merge the owner's edits into one, and get one ready to publish.

Nothing here touches the network. `publish` only ever writes a folder and a zip on this computer.
"""
from __future__ import annotations

import datetime as dt
import json
import re
from pathlib import Path

from . import brand, kinds, packs
from .packs import PackError


def template_for(vtype: str, fuel: str = "petrol", engine_layout: str = "transverse", meter: str = "") -> str:
    """The template a new vehicle starts from. A type without its own gets a plain parts list."""
    shape = kinds.kind(vtype)["shape"]
    if shape == "motorcycle":
        if fuel == "electric":
            return "motorcycle/template/electric"
        return "scooter/template/petrol-cvt" if vtype == "scooter" else "motorcycle/template/petrol-chain"
    if shape != "car":
        return f"other/template/{'hours' if (meter or kinds.kind(vtype)['meter']) == 'hours' else 'distance'}"
    if fuel == "electric":
        return "car/template/electric"
    if fuel in ("hybrid", "plug-in-hybrid"):
        return "car/template/hybrid-fwd"
    kind = "diesel" if fuel == "diesel" else "petrol"
    return f"car/template/{kind}-{'rwd' if engine_layout == 'longitudinal' else 'fwd'}"


REAR_DRIVE = {"propshaft", "differential", "halfshaft_l", "halfshaft_r"}
FRONT_DRIVE = {"driveshaft_fl", "driveshaft_fr", "transfer_case"}
HATCHES = {"hatch", "wagon", "suv", "mpv", "van"}
DEFAULT_COLOURS = [("White", "#e9ebee"), ("Silver", "#b9bdc2"), ("Grey", "#5b6067"), ("Black", "#0d0e10"),
                   ("Blue", "#1f4f8f"), ("Red", "#8f1d22"), ("Green", "#2f4a3a")]


def slugify(text: str, limit=60) -> str:
    import unicodedata
    text = unicodedata.normalize("NFKD", str(text or "")).encode("ascii", "ignore").decode()
    return re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")[:limit].strip("-")


def unwanted_parts(info: dict) -> set:
    """Parts this vehicle can't have, from its fuel, drive, engine and doors."""
    drop = set()
    eng, dr = info.get("engine") or {}, info.get("drivetrain") or {}
    shape = kinds.kind(info.get("type"))["shape"]
    if shape == "motorcycle":
        if eng.get("cooling") in ("air", "oil"):
            drop |= {"radiator", "coolant_tank"}
        if dr.get("final_drive") == "hub":
            drop |= {"final_drive", "drive_unit"}
        elif info.get("fuel") == "electric":
            drop.add("hub_motor")
        return drop
    if shape != "car":
        return {"engine", "oil_system", "cooling", "fuel_system"} if info.get("fuel") == "none" else drop
    drive, layout = dr.get("drive"), eng.get("layout")
    if eng and eng.get("aspiration") == "natural":
        drop |= {"turbo", "charge_cooler"}
    if info.get("fuel") == "electric":
        motors = set(dr.get("motors") or [])
        if "front" not in motors:
            drop |= {"drive_unit_front", "driveshaft_fl", "driveshaft_fr"}
        if "rear" not in motors:
            drop |= {"drive_unit_rear", "halfshaft_l", "halfshaft_r"}
    elif layout == "transverse":
        if drive == "fwd":
            drop |= REAR_DRIVE
    elif layout == "longitudinal":
        if drive == "rwd":
            drop |= FRONT_DRIVE
        elif drive == "fwd":
            drop |= REAR_DRIVE | {"transfer_case"}
    if (info.get("body") or {}).get("doors") in (2, 3):
        drop |= {"door_rl", "door_rr"}
    if (info.get("body") or {}).get("grille") == "closed":
        drop.add("grille")
    return drop


def drop_parts(files: dict, drop: set) -> dict:
    """Remove parts and everything that points at them."""
    parts = json.loads(files["parts.json"])
    sched = json.loads(files["schedule.json"])
    have = {p["id"] for p in parts["parts"]}
    parts["parts"] = [p for p in parts["parts"] if p["id"] not in drop]
    left = {p["id"] for p in parts["parts"]}
    gone = have - left
    if not gone:
        return files
    dead = {i["id"] for i in sched["items"] if i.get("part") in gone}
    # an item that hangs off another surviving part stays: only drop it when its own part went
    sched["items"] = [i for i in sched["items"] if i["id"] not in dead]
    for p in parts["parts"]:
        if p.get("schedule"):
            p["schedule"] = [s for s in p["schedule"] if s not in dead]
    used = {p["system"] for p in parts["parts"]}
    parts["systems"] = [s for s in parts["systems"] if s["id"] in used]
    out = {**files, "parts.json": dump(parts), "schedule.json": dump(sched)}
    if "tours.json" in files:
        tours = json.loads(files["tours.json"])
        for t in tours["tours"]:
            t["steps"] = [s for s in t["steps"] if s["part"] not in gone]
        tours["tours"] = [t for t in tours["tours"] if t["steps"]]
        out["tours.json"] = dump(tours)
    return out


def dump(obj) -> bytes:
    return (json.dumps(obj, indent=1, ensure_ascii=False) + "\n").encode("utf-8")


def _num(fields, key, integer=False):
    value = fields.get(key)
    if value in (None, ""):
        return None
    try:
        num = float(str(value).replace(",", "").strip())
    except ValueError as exc:
        raise PackError(f"{key.replace('_', ' ')} must be a number, got '{value}'.") from exc
    if num != num or abs(num) == float("inf"):
        raise PackError(f"{key.replace('_', ' ')} must be a number.")
    return int(num) if integer or num == int(num) else num


def _clean(value, limit=200):
    return re.sub(r"\s+", " ", str(value or "")).strip()[:limit]


def _choice(value, choices, name):
    value = _clean(value).lower()
    if value and value not in choices:
        raise PackError(f"{name} must be one of: {', '.join(choices)} (got '{value}').")
    return value


def _prune(d: dict) -> dict:
    return {k: v for k, v in d.items() if v not in (None, "", [], {})}


def _car_facts(fields, old, fuel, electric) -> dict:
    """The parts of vehicle.json that only make sense for something shaped like a car."""
    drive = _choice(fields.get("drive") or ("fwd" if not electric else ""), packs.DRIVES, "drive")
    layout = _choice(fields.get("engine_layout") or ("longitudinal" if drive == "rwd" else "transverse"),
                     packs.ENGINE_LAYOUTS, "engine layout")
    motors = packs_list(fields.get("motors"))
    if electric:
        if not motors:
            motors = {"fwd": ["front"], "rwd": ["rear"], "awd": ["front", "rear"]}.get(drive, ["front"])
        for m in motors:
            _choice(m, ["front", "rear"], "motors")
        drive = "awd" if len(set(motors)) == 2 else "fwd" if motors == ["front"] else "rwd"
    return {"drive": drive, "layout": layout, "motors": motors,
            "steering": packs_list(fields.get("steering")) or old.get("steering") or ["left", "right"]}


def create(library, fields: dict, existing=None) -> dict:
    """Pack files for a new vehicle, from the setup form or CLI flags. `existing` (a Pack) keeps its parts,
    schedule and articles and only updates vehicle.json.

    The dimensions are the owner's own measurements, so without a source they are listed under `verify`.
    """
    make, model = _clean(fields.get("make"), 60), _clean(fields.get("model"), 80)
    if not make or not model:
        raise PackError("Give at least the make and the model.")
    vtype = existing.type if existing else slugify(fields.get("type") or "car", 30)
    if not kinds.TYPE_RE.match(vtype):
        raise PackError("The type is a word such as car, motorcycle or boat.")
    row = kinds.kind(vtype)
    shape = row["shape"]
    meter = _choice(fields.get("meter") or (existing.meter if existing else row["meter"]), kinds.METERS, "meter")
    fuel = _choice(fields.get("fuel") or "petrol", packs.FUELS, "fuel")
    if shape and fuel == "none":
        raise PackError(f"A {row['label'].lower()} needs a fuel; use electric for one that is charged.")
    electric = fuel == "electric"
    body = _choice(fields.get("body") or (row["bodies"] or [""])[0], kinds.SHAPE_BODIES.get(shape) or [], "body style") if shape else ""
    start = {} if not fields.get("from") else library.get(fields["from"]).info
    old = dict(existing.info if existing else start)
    car = _car_facts(fields, old, fuel, electric) if shape == "car" else None
    base_id = existing.id if existing else fields.get("from") or template_for(vtype, fuel, car["layout"] if car else "", meter)
    base = existing or library.get(base_id, None if fields.get("from") else "bundled")
    if not existing and base.type != vtype and not packs.is_template(base.id):
        raise PackError(f"{base.id} is a {kinds.kind(base.type)['label'].lower()}, not a {row['label'].lower()}.")

    generation = _clean(fields.get("generation"), 80)
    year_from, year_to = _num(fields, "year_from", True), _num(fields, "year_to", True)
    if not year_from:
        raise PackError("Give the first model year it was sold (year from).")
    name = slugify(' '.join(x for x in (model, generation) if x))
    pack_id = fields.get("id") or f"{vtype}/{slugify(make, 40)}/{name}"
    if not generation and not fields.get("id") and not existing:
        pack_id += f"-{year_from}"
    pack_id = existing.id if existing else packs.check_id(pack_id)
    if packs.is_template(pack_id):
        raise PackError("'template' is reserved; use the real make.")
    if not pack_id.startswith(vtype + "/"):
        raise PackError(f"The id has to start with the type: {vtype}/make/model")

    dims = {k: _num(fields, k) for k, *_ in packs.DIMENSIONS}
    dims = _prune({**(old.get("dimensions") or {}), **_prune(dims)})
    was = old.get("body") or {}
    info = {
        "schema": packs.SCHEMA, "id": pack_id, "type": vtype, "meter": meter if meter != row["meter"] else None,
        "version": old.get("version", "0.1.0") if existing else "0.1.0",
        "status": old.get("status", "draft") if existing else "draft",
        "name": _clean(fields.get("name"), 100) or f"{make} {model}" + (f" ({generation})" if generation else ""),
        "make": make, "model": model, "generation": generation,
        "years": _prune({"from": year_from, "to": year_to}),
        "markets": packs_list(fields.get("markets")) or old.get("markets") or [],
        "body": _prune({"style": body, "seats": _num(fields, "seats", True) or was.get("seats")}),
        "fuel": fuel,
    }
    if car:
        info["body"].update(_prune({
            "doors": _num(fields, "doors", True) or was.get("doors") or (2 if body in ("coupe", "pickup") else 5 if body in HATCHES else 4),
            "grille": _choice(fields.get("grille"), ["single", "twin", "closed"], "grille") or was.get("grille")
            or ("closed" if electric else "single")}))
        info["steering"] = car["steering"]
    power = {"power_kw": _num(fields, "power_kw"), "torque_nm": _num(fields, "torque_nm")}
    old_dr = old.get("drivetrain") or {}
    transmission = _clean(fields.get("transmission"), 120) or old_dr.get("transmission")
    final = _choice(fields.get("final_drive"), packs.FINAL_DRIVES, "final drive") or old_dr.get("final_drive")
    if shape == "motorcycle" and not final:
        final = "hub" if electric and vtype == "scooter" else "cvt" if vtype == "scooter" else "belt" if electric else "chain"
    if electric:
        info["battery"] = _prune({**(old.get("battery") or {}), **_prune({
            "capacity_kwh": _num(fields, "capacity_kwh"), "usable_kwh": _num(fields, "usable_kwh"),
            "range_km": _num(fields, "range_km"), "connector": _clean(fields.get("connector"), 80)})})
        if car:
            info["drivetrain"] = _prune({"drive": car["drive"], "motors": car["motors"],
                                         "transmission": transmission or "Single-speed reduction gear", **power})
        else:
            info["drivetrain"] = _prune({"final_drive": final, "transmission": transmission, **power})
    else:
        info["engine"] = _prune({**(old.get("engine") or {}), **_prune({
            "layout": car["layout"] if car else None, "code": _clean(fields.get("engine_code"), 60),
            "arrangement": _choice(fields.get("arrangement"), packs.ARRANGEMENTS, "engine arrangement"),
            "cooling": _choice(fields.get("cooling"), packs.ENGINE_COOLING, "engine cooling"),
            "description": _clean(fields.get("engine"), 200),
            "cylinders": _num(fields, "cylinders", True), "displacement_cc": _num(fields, "displacement_cc"),
            "aspiration": _choice(fields.get("aspiration"), packs.ASPIRATION, "aspiration"), **power})}) if fuel != "none" else {}
        if shape:
            info["engine"].setdefault("aspiration", "natural")
            info["engine"].setdefault("cylinders", 4 if car else CYLINDERS.get(info["engine"].get("arrangement"), 1))
        info["drivetrain"] = _prune({"drive": car["drive"] if car else None, "final_drive": final, "transmission": transmission})
        if fuel in ("hybrid", "plug-in-hybrid"):
            info["battery"] = _prune({"capacity_kwh": _num(fields, "capacity_kwh")})
    info["layout"] = _prune({**(old.get("layout") or {}), **_prune({
        "fuel_filler_side": _choice(fields.get("fuel_filler_side"), packs.SIDES, "fuel filler side"),
        "tailpipe_side": _choice(fields.get("tailpipe_side"), packs.SIDES, "exhaust side"),
        "charge_port": _choice(fields.get("charge_port"), packs.CHARGE_PORTS, "charge port"),
        "battery_12v": _choice(fields.get("battery_12v"), ["engine-bay", "boot", "under-seat"], "12 V battery")})})
    if electric:
        for key in ("fuel_filler_side", "tailpipe_side"):
            info["layout"].pop(key, None)
    info["dimensions"] = dims
    info["tyres"] = _prune({**(old.get("tyres") or {}), **_prune({
        "front": _clean(fields.get("tyres_front"), 40),
        "rear": _clean(fields.get("tyres_rear") or (fields.get("tyres_front") if car else ""), 40)})})
    info["performance"] = old.get("performance") if existing else None      # another model has other figures
    info["colours"] = old.get("colours") or [{"name": n, "hex": h} for n, h in DEFAULT_COLOURS]
    who = _clean(fields.get("contributor"), 80)
    info["contributors"] = list(old.get("contributors") or [])
    if who and who not in [c["name"] for c in info["contributors"]]:
        info["contributors"].append({"name": who})
    info["licence"] = old.get("licence", "CC-BY-4.0")
    info["sources"] = list(old.get("sources") or [])
    url = _clean(fields.get("source_url"), 500)
    if url:
        info["sources"].append({"title": _clean(fields.get("source_title"), 200) or "Specification page", "url": url,
                                "read": dt.date.today().isoformat(), "for": "dimensions and engine figures"})
    if not info["sources"]:
        info["verify"] = sorted({f"dimensions.{k}" for k in dims} | set(old.get("verify") or []))
    elif old.get("verify"):
        info["verify"] = old["verify"]
    info["based_on"] = old.get("based_on") if existing else base_id
    info["updated"] = dt.date.today().isoformat()
    if "model.glb" in base.files and old.get("model_file"):     # a copy keeps the 3D body only with its licence note
        info["model_file"] = old["model_file"]
    info = _prune(info)
    if car:
        info.setdefault("dimensions", {})
    if electric and shape:
        info.setdefault("battery", {})

    files = {**base.files, "vehicle.json": dump(info)}
    if "model_file" not in info:
        files.pop("model.glb", None)
    if not existing:
        files = drop_parts(files, unwanted_parts(info))
        if meter != base.meter:
            files = _switch_meter(files, meter)
        if car and not fields.get("from"):
            files = _rename_part(files, "boot", "Tailgate" if body in HATCHES or body == "pickup" else "Boot lid")
        elif shape == "motorcycle" and final in FINAL_NAMES:
            files = _rename_part(files, "final_drive", FINAL_NAMES[final])
            if final != "chain":
                files = _drop_items(files, {"chain_clean"})
    packs.require_valid(files, pack_id)
    return files


CYLINDERS = {"single": 1, "parallel-twin": 2, "v-twin": 2, "boxer": 2, "inline-three": 3, "inline-four": 4, "v-four": 4,
             "inline-six": 6, "v-six": 6, "v-eight": 8}
FINAL_NAMES = {"chain": "Drive chain & sprockets", "belt": "Drive belt & pulleys", "shaft": "Drive shaft & final gear"}


def _switch_meter(files: dict, meter: str) -> dict:
    """Metered differently from the template: its distance (or hour) intervals mean nothing here, so they go."""
    sched = json.loads(files["schedule.json"])
    for item in sched["items"]:
        item.pop("interval_km" if meter == "hours" else "interval_hours", None)
    return {**files, "schedule.json": dump(sched)}


def _drop_items(files: dict, ids: set) -> dict:
    sched, parts = json.loads(files["schedule.json"]), json.loads(files["parts.json"])
    sched["items"] = [i for i in sched["items"] if i["id"] not in ids]
    for p in parts["parts"]:
        if p.get("schedule"):
            p["schedule"] = [i for i in p["schedule"] if i not in ids]
    return {**files, "schedule.json": dump(sched), "parts.json": dump(parts)}


def packs_list(value) -> list:
    if value in (None, ""):
        return []
    if isinstance(value, str):
        value = value.split(",")
    return [_clean(v, 60) for v in value if _clean(v, 60)]


def _rename_part(files: dict, pid: str, name: str) -> dict:
    parts = json.loads(files["parts.json"])
    for p in parts["parts"]:
        if p["id"] == pid:
            p["name"] = name
    return {**files, "parts.json": dump(parts)}


def bump(version: str) -> str:
    a, b, c = packs.version_key(version)
    return f"{a}.{b}.{c + 1}"


PART_TEXT = ("name", "summary", "learn", "watch", "service")


def with_edits(files: dict, schedule_overrides: dict, part_overrides: dict) -> dict:
    """The pack with the owner's own interval and text changes written into it."""
    parts, sched = json.loads(files["parts.json"]), json.loads(files["schedule.json"])
    interval = "interval_hours" if kinds.meter_of(json.loads(files["vehicle.json"])) == "hours" else "interval_km"
    for item in sched["items"]:
        over = schedule_overrides.get(item["id"]) or {}
        for key, name in (("interval_use", interval), ("interval_months", "interval_months"), ("name", "name"), ("note", "note")):
            if key in over:
                item[name] = over[key]
                if over[key] in (None, ""):
                    item.pop(name)
    known = {i["id"] for i in sched["items"]}
    for iid, over in schedule_overrides.items():
        if iid not in known and over.get("custom"):
            sched["items"].append(_prune({"id": iid, interval: over.get("interval_use"),
                                         **{k: over.get(k) for k in ("name", "part", "interval_months", "note")}}))
    off = {i for i, o in schedule_overrides.items() if o.get("disabled")}
    sched["items"] = [i for i in sched["items"] if i["id"] not in off]
    for p in parts["parts"]:
        for key in PART_TEXT:
            text = (part_overrides.get(p["id"]) or {}).get(key)
            if text:
                p[key] = text
        if p.get("schedule"):
            p["schedule"] = [s for s in p["schedule"] if s not in off]
    return {**files, "parts.json": dump(parts), "schedule.json": dump(sched)}


# ============================================================ private data check

VIN = re.compile(r"(?<![A-Za-z0-9])(?=[A-HJ-NPR-Z0-9]*\d)(?=[A-HJ-NPR-Z0-9]*[A-Z])[A-HJ-NPR-Z0-9]{17}(?![A-Za-z0-9])")
EMAIL = re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+")
PHONE = re.compile(r"(?<![\w.])(?:\+\d{1,3}[ .-]?(?:\(?\d{1,4}\)?[ .-]?){2,5}\d{2,4}|\(?0\d{1,4}\)?[ -]\d{3,4}[ -]\d{3,4})(?![\w])")
PLATE = re.compile(r"(?i:\b(?:number ?plate|licen[cs]e plate|plate no\.?|plate(?=\s*(?:is\b|:|=))|rego|registration (?:no\.?|number)|reg\.? no\.?)\s*(?:is|:|=|#)?\s*)"
                   r"([A-Z0-9]{1,4}(?:[ -][A-Z0-9]{1,4}){0,2})\b|\b([A-Z]{2,3}[ -](?!(?:19|20)\d\d)\d{4})\b")
NOT_PLATES = re.compile(r"^(?:SAE|ISO|DIN|DOT|API|EN|MY|LL|ACEA|LED|ABS|OBD|VDA|JIS|GB|EPA)[ -]")


def scan_private(files: dict, secrets: dict | None = None) -> list:
    """Things that look personal. Each row: {file, line, kind, text, sure}. `sure` rows match the owner's own data."""
    rows = []
    for name in sorted(files):
        if name.endswith(".glb"):
            continue
        text = files[name].decode("utf-8", "replace")
        for n, line in enumerate(text.splitlines(), 1):
            plain = re.sub(r"https?://\S+", " ", line)
            for kind, rx in (("VIN", VIN), ("email", EMAIL), ("phone number", PHONE), ("number plate", PLATE)):
                for m in rx.finditer(plain):
                    hit = next((g for g in m.groups() if g), m.group(0)) if m.groups() else m.group(0)
                    if kind == "number plate" and (NOT_PLATES.match(hit) or not re.search(r"\d", hit)):
                        continue
                    if kind == "phone number" and len(re.sub(r"\D", "", hit)) < 8:
                        continue
                    rows.append({"file": name, "line": n, "kind": kind, "text": hit.strip(), "sure": False})
            low = line.lower()
            for label, value in (secrets or {}).items():
                if _spaced(value).search(line) if label.startswith(("VIN", "number plate")) else value.lower() in low:
                    rows.append({"file": name, "line": n, "kind": f"your {label}", "text": value, "sure": True})
    return rows


def _spaced(value: str):
    """Matches a plate or VIN however it is spaced: ABC123, ABC-123, abc 123."""
    chars = [re.escape(c) for c in value if c.isalnum()]
    return re.compile(r"(?<![A-Za-z0-9])" + r"[\s.-]*".join(chars) + r"(?![A-Za-z0-9])", re.I)


def owner_secrets(db: dict) -> dict:
    """Strings from the owner's records that must never end up in a published pack."""
    v = db.get("vehicle", {})
    model = {slugify(" ".join(x)) for x in ([v.get("make") or ""], [v.get("model") or ""], [v.get("make") or "", v.get("model") or ""])}
    nickname = v.get("nickname") if slugify(v.get("nickname") or "") not in model else None      # "Civic" is no secret
    out = {"VIN": v.get("vin"), "number plate": v.get("rego"), "insurer": v.get("insurer"), "vehicle's nickname": nickname}
    for loan in db.get("loans", []):
        out[f"lender ({loan['id']})"] = loan.get("lender")
        out[f"loan account ({loan['id']})"] = loan.get("account")
        out[f"lender contact ({loan['id']})"] = loan.get("contact")
    for rem in db.get("reminders", []):
        out[f"renewal reference ({rem['id']})"] = rem.get("ref")
        out[f"provider ({rem['id']})"] = rem.get("provider")
    for rec in db.get("records", []):
        if rec.get("vendor"):
            out[f"workshop ({rec['id']})"] = rec["vendor"]
    return {k: str(s).strip() for k, s in out.items() if s and len(str(s).strip()) >= (4 if k == "number plate" else 5)}


# ============================================================ publish

def review(files: dict, secrets: dict | None = None) -> dict:
    """What publishing would hand over: the exact files, the checks, and anything that looks personal."""
    rep = packs.validate(files)
    info = json.loads(files["vehicle.json"]) if not rep.errors else {}
    hits = scan_private(files, secrets)
    warnings = list(rep.warnings)
    if info:
        if not info.get("contributors"):
            warnings.append("vehicle.json: no contributor named; add one with --contributor \"Your name or handle\"")
        if info.get("verify"):
            warnings.append(f"vehicle.json: {len(info['verify'])} figure(s) are marked as not verified")
        if info.get("status") == "draft":
            warnings.append("vehicle.json: status is 'draft'; it will be published as 'starter'")
    return {"files": [{"name": n, "size": len(b), "sha256": packs.checksum(b)} for n, b in sorted(files.items())],
            "errors": rep.errors, "warnings": warnings, "private": hits,
            "blocked": bool(rep.errors or any(h["sure"] for h in hits)),
            "id": info.get("id"), "version": info.get("version")}


def ready_to_publish(files: dict, contributor: str = "", status: str = "") -> dict:
    info = json.loads(files["vehicle.json"])
    if contributor and contributor not in [c["name"] for c in info.get("contributors", [])]:
        info["contributors"] = info.get("contributors", []) + [{"name": _clean(contributor, 80)}]
    if status or info.get("status") == "draft":
        info["status"] = status or "starter"
    return {**files, "vehicle.json": dump(info)}


def write_out(files: dict, out: Path) -> dict:
    """Write <out>/vehicles/<type>/<make>/<slug>/ and a zip of it next to that folder."""
    packs.require_valid(files)
    info = json.loads(files["vehicle.json"])
    out = Path(out).expanduser()
    folder = out / "vehicles" / info["id"]
    packs.write_folder(files, folder)
    data = packs.write_zip(files, prefix=f"vehicles/{info['id']}/")
    zip_path = out / f"{info['id'].replace('/', '--')}-{info['version']}.zip"
    zip_path.write_bytes(data)
    return {"folder": folder, "zip": zip_path, "sha256": packs.checksum(data), "size": len(data)}


def pull_request_steps(info: dict, folder) -> list:
    branch = f"pack/{info['id'].replace('/', '-')}"
    return [
        "Fork the project's repository and clone your fork.",
        f"Copy the folder {folder} into your clone as vehicles/{info['id']}/",
        f"Check it: {brand.CLI} pack validate vehicles/{info['id']}",
        f"git checkout -b {branch}",
        f"git add vehicles/{info['id']} && git commit -m \"Add vehicle pack: {info['name']}\"",
        f"git push -u origin {branch}",
        "Open a pull request on the project's page and fill in the vehicle-pack checklist.",
    ]
