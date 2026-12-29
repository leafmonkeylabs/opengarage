"""Modifications: parts to try on the vehicle, sets of them (builds), and what is really fitted.

  modslots.py    which slots a vehicle has, and plain sample shapes to start with (try-…)
  colour-…       the colours in the vehicle's pack, as paint
  db["mods"]     parts added by the owner or their assistant (MOD-…)
  db["builds"]   named sets, one part per slot, plus colour changes (BLD-…)
  db["fitted"]   what is really on the vehicle; db["showroom"] is what an assistant asked the page to show

A part's `look` says how to draw it (web/js/mods3d.js). It is data, never code, and nothing in it is trusted: every
look is checked here before it is saved. guide() is the text assistants read to write one.
"""
from __future__ import annotations

import json
import re
import struct

from . import brand, kinds, modslots, packs, perf, store
from .store import GarageError

CLI = brand.CLI
FITS = ["confirmed", "likely", "check", "no"]
FINISHES = ["gloss", "metallic", "satin", "matte", "carbon", "chrome", "machined", "plastic", "rubber", "glow"]
HEX = re.compile(r"#[0-9a-fA-F]{6}")
FACTORY = re.compile(r"colour-([0-9a-f]{6})")
MAX_LOOK = 300_000            # characters of JSON; an uploaded .glb is the way for anything heavier
MAX_MODEL = 4 * 1024 * 1024   # a hosted garage can't send bigger files through its function


# ---------------------------------------------------------------- the vehicle

def _info(db) -> dict:
    pack = store.pack(db)
    return pack.info if pack else {}


def shape_of(db) -> str | None:
    return kinds.kind(_info(db).get("type"))["shape"] if _info(db) else None


def slots(db) -> dict:
    """The slots this vehicle has: {id: slot}."""
    info = _info(db)
    shape, electric = shape_of(db), info.get("fuel") == "electric"
    blown = (info.get("engine") or {}).get("aspiration") or ("natural" if shape == "motorcycle" else "unknown")
    has = {"engine": not electric, "wheels": info.get("type") != "boat", "turbo": not electric and blown != "natural"}
    out = {}
    for s in modslots.SLOTS:
        if shape in s["shapes"] and (not s["needs"] or has[s["needs"]]):
            out[s["id"]] = {"id": s["id"], "name": electric and s["electric_name"] or s["name"], "group": s["group"],
                            "stock": s["stock"], "colours": s["colours"]}
    return out


def check_slot(db, slot) -> str:
    slot = str(slot or "").strip().lower().replace("-", "_").replace(" ", "_")
    if slot not in slots(db):
        raise GarageError(f"This vehicle has no slot '{slot}'. Slots: {', '.join(slots(db))}.")
    return slot


def standard(db) -> dict:
    """The standard vehicle's figures: the owner's own first, then the pack's. Missing ones are None, never guessed."""
    info, own, v = _info(db), db.get("standard") or {}, db["vehicle"]
    from_pack = info.get("performance") or {}
    motor = {**(info.get("drivetrain") or {}), **(info.get("engine") or {})}
    pick = lambda k: own.get(k) or v.get(k) or from_pack.get(k) or motor.get(k) or None  # noqa: E731
    return {**{k: pick(k) for k in perf.STANDARD},
            **perf.drive_of(shape_of(db), (info.get("drivetrain") or {}).get("drive")),
            "moves": info.get("type") != "boat" and (not info or kinds.meter_of(info) == "distance")}


def set_standard(db, fields: dict) -> dict:
    """The owner's figures for the standard vehicle. "" removes one, so that the pack's counts again."""
    for key, value in fields.items():
        if key not in perf.STANDARD:
            raise GarageError(f"No figure called '{key}'. There are: {', '.join(perf.STANDARD)}.")
        if value is None:
            continue
        if value == "":
            db["standard"].pop(key, None)
        else:
            db["standard"][key] = store.check_number(value, key, *perf.STANDARD[key])
    return standard(db)


# ---------------------------------------------------------------- looks

def _num(lo, hi, integer=False):
    def check(v, path):
        if isinstance(v, bool) or not isinstance(v, (int, float)) or not lo <= v <= hi:       # also refuses NaN
            raise GarageError(f"look: {path} must be a number from {lo} to {hi}.")
        return int(v) if integer else v
    return check


def _choice(*values):
    def check(v, path):
        if v not in values:
            raise GarageError(f"look: {path} must be one of {', '.join(map(str, values))}.")
        return v
    return check


def _hex(v, path):
    if not isinstance(v, str) or not HEX.fullmatch(v):
        raise GarageError(f"look: {path} must be a colour like #1c69d4.")
    return v.lower()


def _colour(v, path):
    return v if v == "body" else _hex(v, path)


def _vec(n, lo=-30, hi=30):
    one = _num(lo, hi)

    def check(v, path):
        if not isinstance(v, (list, tuple)) or len(v) != n:
            raise GarageError(f"look: {path} must be a list of {n} numbers.")
        return [one(x, f"{path}[{i}]") for i, x in enumerate(v)]
    return check


def _points(n, least, most=400):
    one = _vec(n)

    def check(v, path):
        if not isinstance(v, list) or not least <= len(v) <= most:
            raise GarageError(f"look: {path} must be a list of {least} to {most} points.")
        return [one(p, f"{path}[{i}]") for i, p in enumerate(v)]
    return check


def _bool(v, path):
    if not isinstance(v, bool):
        raise GarageError(f"look: {path} must be true or false.")
    return v


def _tyre(v, path):
    if not isinstance(v, str) or len(v) > 40 or not packs.parse_tyre(v):
        raise GarageError(f"look: {path} must be a tyre size like 225/40 R18 or 110/70-17.")
    return v.strip().upper()


def _scale(v, path):
    return (_vec(3, 0.0001, 1000) if isinstance(v, (list, tuple)) else _num(0.0001, 1000))(v, path)


def _parts(v, path):
    if not isinstance(v, list) or len(v) > 60 or not all(isinstance(p, str) for p in v):
        raise GarageError(f"look: {path} must be a list of part ids.")
    return [store.check_part(p) for p in v]


def _repeat(v, path):
    if not isinstance(v, dict) or "count" not in v:
        raise GarageError(f"look: {path} needs a count.")
    return _fields(v, {"count": _num(1, 72, True), "around": _choice("x", "y", "z"), "angle": _num(-360, 360),
                       "step": _vec(3)}, path)


def _faces(v, path):
    if not isinstance(v, list) or not 1 <= len(v) <= 20000:
        raise GarageError(f"look: {path} must be a list of 1 to 20000 faces.")
    for i, f in enumerate(v):
        if not isinstance(f, list) or len(f) not in (3, 4) or not all(type(x) is int and x >= 0 for x in f):
            raise GarageError(f"look: {path}[{i}] must be 3 or 4 vertex numbers.")
    return v


def _holes(v, path):
    if not isinstance(v, list) or len(v) > 60:
        raise GarageError(f"look: {path} must be a list of outlines.")
    return [_points(2, 3)(h, f"{path}[{i}]") for i, h in enumerate(v)]


def _fields(data, spec, path):
    unknown = [k for k in data if k not in spec]
    if unknown:
        raise GarageError(f"look: {path or 'the look'} does not take '{str(unknown[0])[:40]}'. It takes: {', '.join(spec)}.")
    return {k: spec[k](v, f"{path}.{k}" if path else k) for k, v in data.items() if v is not None}


_COLOUR = {"colour": _colour, "finish": _choice(*FINISHES)}
_PLACE = {"at": _vec(3), "rotate": _vec(3, -360, 360), "scale": _scale}
_ANY = {**_COLOUR, **_PLACE, "mirror": _bool, "repeat": _repeat}
SHAPES = {
    "box": ({"size": _vec(3, 0.0005, 30)}, ["size"]),
    "cylinder": ({"r": _num(0, 3), "r2": _num(0, 3), "length": _num(0.0005, 30), "segments": _num(3, 96, True), "open": _bool}, ["r", "length"]),
    "sphere": ({"r": _num(0.0005, 3)}, ["r"]),
    "torus": ({"r": _num(0.001, 3), "tube": _num(0.0005, 1), "arc": _num(1, 360)}, ["r", "tube"]),
    "extrude": ({"points": _points(2, 3), "depth": _num(0.0002, 30), "bevel": _num(0, 0.1), "holes": _holes}, ["points", "depth"]),
    "lathe": ({"points": _points(2, 2), "segments": _num(3, 96, True)}, ["points"]),
    "tube": ({"path": _points(3, 2, 120), "r": _num(0.0005, 1), "closed": _bool}, ["path", "r"]),
    "sweep": ({"path": _points(3, 2, 120), "section": _points(2, 3, 60), "taper": _num(0, 1)}, ["path", "section"]),
    "mesh": ({"vertices": _points(3, 3, 20000), "faces": _faces, "smooth": _bool}, ["vertices", "faces"]),
}
CAR, BIKE = ("car",), ("motorcycle",)
# built-in shapes: which 3D shapes they are for, and their keys (millimetres, degrees)
GENERATORS = {
    "wheel": (CAR + BIKE, {
        "style": _choice("single", "twin", "v", "y", "mesh"), "spokes": _num(3, 30, True), "spread": _num(0, 90), "split": _num(0.2, 0.8),
        "spoke_hub": _num(4, 90), "spoke_rim": _num(4, 90), "depth": _num(6, 60), "concave": _num(0, 110), "waist": _num(-0.6, 0.6),
        "face": _hex, "face_finish": _choice(*FINISHES), "lip": _hex, "lip_finish": _choice(*FINISHES), "tyre_front": _tyre, "tyre_rear": _tyre,
        "poke_front": _num(-60, 80), "poke_rear": _num(-60, 80)}),
    "spoiler": (CAR, {"height": _num(2, 300), "depth": _num(15, 300), "overhang": _num(0, 120), "width": _num(400, 2200),
                      "kick": _num(0, 1), "thickness": _num(2, 30)}),
    "splitter": (CAR, {"reach": _num(2, 150), "thickness": _num(3, 40), "lower": _num(0, 80), "arc": _num(20, 88), "ends": _num(0, 0.5),
                       "wings": _num(0, 80)}),
    "skirts": (CAR, {"reach": _num(2, 120), "thickness": _num(3, 40), "lower": _num(0, 80), "winglet": _num(0, 150)}),
    "diffuser": (CAR, {"width": _num(300, 2200), "height": _num(60, 300), "lift": _num(-80, 200), "fins": _num(0, 12, True),
                       "fin_span": _num(0, 2000), "fin_reach": _num(5, 150)}),
    "tips": (CAR, {"layout": _choice("single", "dual", "pair", "quad"), "diameter": _num(30, 180), "length": _num(40, 400),
                   "stickout": _num(-120, 120), "slash": _num(-40, 40), "centre": _num(50, 1100), "spacing": _num(40, 220), "height": _num(100, 900)}),
    "silencer": (BIKE, {"length": _num(100, 800), "diameter": _num(50, 220), "angle": _num(-30, 60), "side": _choice("left", "right", "both")}),
    "screen": (BIKE, {"height": _num(60, 900), "width": _num(100, 900), "angle": _num(10, 85)}),
    "guards": (BIKE, {"diameter": _num(12, 50), "reach": _num(0, 250)}),
    "luggage": (BIKE, {"layout": _choice("top", "side", "full"), "width": _num(100, 700), "height": _num(100, 700), "length": _num(100, 800)}),
}
# keys any look may carry, whatever its slot
COMMON = {**_COLOUR, "vlt": _num(0, 100), "drop_front": _num(-300, 150), "drop_rear": _num(-300, 150), "hide": _parts, "highlight": _parts,
          "on": lambda v, p: store.check_part(v)}


def _shape(s, path):
    if not isinstance(s, dict) or s.get("type") not in SHAPES:
        raise GarageError(f"look: {path}.type must be one of {', '.join(SHAPES)}.")
    spec, need = SHAPES[s["type"]]
    missing = [k for k in need if s.get(k) is None]
    if missing:
        raise GarageError(f"look: {path} ({s['type']}) needs {', '.join(missing)}.")
    out = _fields({k: v for k, v in s.items() if k != "type"}, {**spec, **_ANY}, path)
    if s["type"] == "mesh":
        top = max(max(f) for f in out["faces"])
        if top >= len(out["vertices"]):
            raise GarageError(f"look: {path}.faces uses vertex {top}, but there are only {len(out['vertices'])} (numbered from 0).")
    return {"type": s["type"], **out}


def _parse(value, name):
    """A JSON object given as one or as text; '' and 'none' are nothing."""
    if isinstance(value, str):
        if value.strip().lower() in ("", "none"):
            return None
        try:
            value = json.loads(value)
        except (json.JSONDecodeError, RecursionError) as exc:
            raise GarageError(f"{name} is not valid JSON: {exc}.") from exc
    if value is not None and not isinstance(value, dict):
        raise GarageError(f"{name} must be a JSON object. See `{CLI} mod guide`.")
    return value or None


def check_look(db, look):
    """A clean copy of a look (an object or JSON text), or None for an empty one."""
    look = _parse(look, "look")
    if not look:
        return None
    if len(json.dumps(look)) > MAX_LOOK:
        raise GarageError('look is too big. Make a .glb file instead, upload it and use {"model": "DOC-…"}.')
    look = dict(look)
    gen, shapes, model = look.pop("generator", None), look.pop("shapes", None), look.pop("model", None)
    look.pop("model_url", None)
    out, spec = {}, dict(COMMON)
    if gen is not None:
        mine = [g for g, (shape, _) in GENERATORS.items() if shape_of(db) in shape]
        if gen not in mine:
            raise GarageError(f"look: generator must be one of {', '.join(mine)}." if mine else "look: this vehicle has no 3D view, so it takes no generator.")
        out["generator"] = gen
        spec.update(GENERATORS[gen][1])
    if model is not None:
        doc = store.find(db, "documents", model)
        check_model(db, doc)
        out["model"] = doc["id"]
        spec.update({**_PLACE, "mirror": _bool, "per_wheel": _bool})
    out.update(_fields(look, spec, ""))
    if shapes is not None:
        if not isinstance(shapes, list) or not 1 <= len(shapes) <= 400:
            raise GarageError("look: shapes must be a list of 1 to 400 shapes.")
        out["shapes"] = [_shape(s, f"shapes[{i}]") for i, s in enumerate(shapes)]
    return out or None


def check_model(db, doc) -> None:
    """An uploaded 3D file must be one the page can really open."""
    name = doc.get("name", "")
    if not doc.get("stored", "").lower().endswith(".glb"):
        raise GarageError(f"{doc['id']} ({name}) is not a .glb file. Export the model as binary glTF (.glb).")
    data = store.document_bytes(db, doc)
    if len(data) > MAX_MODEL:
        raise GarageError(f"{name} is {len(data) / 1e6:.1f} MB; 3D parts can be up to 4 MB. Use fewer triangles or smaller textures.")
    if len(data) < 20 or data[:4] != b"glTF" or struct.unpack("<I", data[4:8])[0] != 2:
        raise GarageError(f"{name} is not a valid .glb (glTF 2.0) file.")
    try:
        head = json.loads(data[20:20 + struct.unpack("<I", data[12:16])[0]])
        packed = [e for e in head.get("extensionsRequired", []) if "draco" in e or "meshopt" in e or "basisu" in e]
        outside = [b for b in head.get("buffers", []) + head.get("images", []) if b.get("uri") and not str(b["uri"]).startswith("data:")]
    except (ValueError, TypeError, AttributeError, RecursionError) as exc:
        raise GarageError(f"{name} is damaged: its header can't be read.") from exc
    if packed:
        raise GarageError(f"{name} uses {', '.join(packed)} compression, which this page can't open. Export it without compression.")
    if outside:
        raise GarageError(f"{name} refers to other files. Export it as one self-contained .glb.")


# ---------------------------------------------------------------- parts

FIELDS = ("name", "slot", "brand", "part_number", "price", "currency", "url", "supplier", "fit", "fit_note", "specs", "notes", "look", "perf")


def _clean(db, fields: dict) -> dict:
    out = {}
    for key, value in fields.items():
        if key not in FIELDS or value is None:
            continue
        if key == "slot":
            value = check_slot(db, value)
        elif key == "price":
            value = store.to_number(value, "price")
        elif key == "currency":
            value = store.check_currency(value)
        elif key == "url":
            value = str(value).strip()
            if value and not re.match(r"https?://[^\s\"'<>]+$", value):
                raise GarageError("url must be a web address starting with http:// or https://.")
        elif key == "fit":
            value = store.check_choice(value, FITS, "fit") or "check"
        elif key == "specs":
            value = _parse(value, "specs") or {}
            if len(value) > 30:
                raise GarageError("specs can have up to 30 entries.")
            value = {str(k)[:40]: (v if isinstance(v, (int, float)) else str(v)[:120]) for k, v in value.items()}
        elif key == "perf":
            value = perf.check(_parse(value, "perf"))
        elif key == "look":
            value = check_look(db, value)
        else:
            value = str(value).strip()[:4000 if key == "notes" else 300]
        out[key] = value
    return out


def add_mod(db: dict, fields: dict) -> dict:
    f = _clean(db, fields)
    if not f.get("name"):
        raise GarageError("A part needs a name.")
    if not f.get("slot"):
        raise GarageError(f"A part needs a slot: {', '.join(slots(db))}.")
    if f.get("price") is not None and not f.get("currency"):
        f["currency"] = store.currency_of(db)
    mod = {"id": store._next_id(db, "mods"), "name": "", "slot": "", "brand": "", "part_number": "", "price": None,
           "currency": "", "url": "", "supplier": "", "fit": "check", "fit_note": "", "specs": {}, "notes": "",
           "look": None, "perf": None, **f, "added": store.now()}
    db["mods"].append(mod)
    return mod


def _sets(db):
    return [b["mods"] for b in db["builds"]] + [db["fitted"]["mods"]]


def own(db: dict, ref) -> dict:
    """One of the owner's parts. The samples and the pack's colours can't be changed."""
    if not str(ref).upper().startswith("MOD-") and find(db, ref):
        raise GarageError(f"{ref} comes with the app and can't be changed. Add your own part with `{CLI} mod add`.")
    return store.find(db, "mods", ref)


def update_mod(db: dict, mod_id, fields: dict) -> dict:
    mod = own(db, mod_id)
    f = _clean(db, fields)
    if "name" in f and not f["name"]:
        raise GarageError("A part needs a name.")
    if f.get("slot", mod["slot"]) != mod["slot"] and any(s.get(mod["slot"]) == mod["id"] for s in _sets(db)):
        raise GarageError(f"{mod['id']} is used in the {mod['slot']} slot of a build or on the vehicle. Take it off there first.")
    if f.get("price") is not None and not f.get("currency", mod["currency"]):
        f["currency"] = store.currency_of(db)
    mod.update(f)
    return mod


def _factory(hex6, name) -> dict:
    return {"id": f"colour-{hex6}", "slot": "paint", "name": name, "look": {"colour": f"#{hex6}", "finish": "gloss"}, "notes": ""}


def samples(db) -> list:
    """The pack's colours, then the plain shapes for this kind of vehicle."""
    shape, mine, seen = shape_of(db), slots(db), {}
    for c in _info(db).get("colours") or []:
        seen.setdefault(c["hex"][1:].lower(), _factory(c["hex"][1:].lower(), c["name"]))
    rows = [*seen.values(), *({k: v for k, v in s.items() if k != "shapes"} for s in modslots.SAMPLES
                              if shape in s["shapes"] and s["slot"] in mine)]
    return [dict(m, source="sample", brand="", price=None, currency="", fit="", perf=None) for m in rows]


def all_mods(db: dict) -> list:
    return samples(db) + [dict(m, source="own") for m in db["mods"]]


def find(db: dict, ref) -> dict | None:
    want = str(ref or "").strip().lower()
    found = next((m for m in all_mods(db) if m["id"].lower() == want), None)
    if not found and (m := FACTORY.fullmatch(want)):         # a colour that a pack update took out still paints
        found = dict(_factory(m.group(1), f"#{m.group(1)}"), source="sample", brand="", price=None, currency="", fit="", perf=None)
    return found


def get(db: dict, ref) -> dict:
    mod = find(db, ref)
    if not mod:
        import difflib
        near = difflib.get_close_matches(str(ref).lower(), [m["id"].lower() for m in all_mods(db)], n=3, cutoff=0.5)
        raise GarageError(f"No part with id {ref}." + (f" Did you mean: {', '.join(near)}?" if near else f" See `{CLI} mod list`."))
    return mod


def forget(db: dict, collection: str, item_id: str) -> None:
    """Something was deleted: leave nothing that points at it."""
    if collection == "mods":
        for chosen in _sets(db):
            for slot in [s for s, ref in chosen.items() if ref == item_id]:
                del chosen[slot]
    if collection == "documents":
        for mod in db["mods"]:
            if (mod.get("look") or {}).get("model") == item_id:
                mod["look"] = {k: v for k, v in mod["look"].items() if k not in ("model", "at", "rotate", "scale", "mirror", "per_wheel")} or None
    room = db.get("showroom") or {}
    if item_id == room.get("build") or item_id in (room.get("mods") or {}).values():
        db["showroom"] = None


# ---------------------------------------------------------------- builds

def check_colours(db, colours) -> dict:
    if colours is not None and not isinstance(colours, dict):
        raise GarageError('Colours are given per slot, e.g. {"wheels": "#101114:satin"}.')
    out = {}
    for slot, c in (colours or {}).items():
        slot = check_slot(db, slot)
        if not c:
            continue
        if isinstance(c, str):
            colour, _, finish = c.partition(":")
            c = {"colour": colour, "finish": finish}
        if not isinstance(c, dict):
            raise GarageError('A colour is "#1c69d4", "#1c69d4:satin" or {"colour": …, "finish": …}.')
        if not slots(db)[slot]["colours"]:
            raise GarageError(f"The {slot} slot can't be recoloured.")
        entry = {"colour": _hex(c.get("colour"), f"colours.{slot}")}
        if c.get("finish"):
            entry["finish"] = _choice(*FINISHES)(c["finish"], f"colours.{slot}.finish")
        out[slot] = entry
    return out


def check_set(db: dict, mods) -> dict:
    """{slot: part id} from an object or a list of part ids, one per slot."""
    pairs = [(k, v) for k, v in mods.items() if v] if isinstance(mods, dict) else [(None, v) for v in store.as_list(mods)]
    out = {}
    for slot, ref in pairs:
        mod = get(db, ref)
        if slot and check_slot(db, slot) != mod["slot"]:
            raise GarageError(f"{mod['id']} goes in the {mod['slot']} slot, not {slot}.")
        if out.get(mod["slot"], mod["id"]) != mod["id"]:
            raise GarageError(f"Two parts for the {mod['slot']} slot: {out[mod['slot']]} and {mod['id']}. A build has one per slot.")
        out[mod["slot"]] = mod["id"]
    return out


def _build_name(db, name, but=None) -> str:
    name = str(name or "").strip()[:80]
    if not name:
        raise GarageError("A build needs a name.")
    if any(b is not but and b["name"].lower() == name.lower() for b in db["builds"]):
        raise GarageError(f"There is already a build called '{name}'.")
    return name


def add_build(db: dict, name, mods=None, colours=None, notes="") -> dict:
    name, mods, colours = _build_name(db, name), check_set(db, mods or {}), check_colours(db, colours)
    build = {"id": store._next_id(db, "builds"), "name": name, "mods": mods, "colours": colours,
             "notes": str(notes or "").strip()[:4000], "created": store.now()}
    db["builds"].append(build)
    return build


def update_build(db: dict, build_id, fields: dict) -> dict:
    """`mods` and `colours` replace the whole set; `set` and `recolour` change some slots and `clear` empties slots."""
    build = store.find(db, "builds", build_id)
    new = {"name": build["name"], "notes": build["notes"], "mods": dict(build["mods"]), "colours": dict(build["colours"])}
    if fields.get("name") is not None:
        new["name"] = _build_name(db, fields["name"], build)
    if fields.get("notes") is not None:
        new["notes"] = str(fields["notes"]).strip()[:4000]
    if fields.get("mods") is not None:
        new["mods"] = check_set(db, fields["mods"])
    if fields.get("colours") is not None:
        new["colours"] = check_colours(db, fields["colours"])
    for slot in store.as_list(fields.get("clear")):
        slot = slot if slot in new["mods"] or slot in new["colours"] else check_slot(db, slot)
        new["mods"].pop(slot, None)
        new["colours"].pop(slot, None)
    new["mods"].update(check_set(db, fields.get("set")))
    new["colours"].update(check_colours(db, fields.get("recolour")))
    build.update(new, updated=store.now())
    return build


def totals(db: dict, mods: dict) -> dict:
    """What a set of parts costs, per currency (never added across currencies), and how many have no price."""
    sums, unpriced = {}, 0
    for ref in mods.values():
        mod = find(db, ref)
        if not mod or mod["source"] == "sample":
            continue
        if mod.get("price") is None:
            unpriced += 1
        else:
            cur = mod.get("currency") or ""
            sums[cur] = round(sums.get(cur, 0) + mod["price"], 2)
    return {"by_currency": sums, "unpriced": unpriced}


def stats(db: dict, mods: dict | None) -> dict:
    """The estimate with these parts, beside the standard vehicle, and which standard figures are missing."""
    st = standard(db)
    chosen = [m for m in (find(db, r) for r in (mods or {}).values()) if m]
    return {"standard": perf.estimate(st, []), "build": perf.estimate(st, chosen),
            "missing": [k for k in perf.STANDARD if not st[k]] if st["moves"] else []}


def set_fitted(db: dict, slot, ref=None, colour=None) -> dict:
    """Record what is really on the vehicle. ref None puts the slot back to standard."""
    fitted = db["fitted"]
    slot = slot if slot in fitted["mods"] else check_slot(db, slot)
    chosen, colours = check_set(db, {slot: ref}), check_colours(db, {slot: colour})
    for place, new in ((fitted["mods"], chosen), (fitted["colours"], colours)):
        place.pop(slot, None)
        place.update(new)
    return fitted


def show(db: dict, build=None, mods=None, colours=None, slot=None, note="") -> dict:
    """Ask the open dashboard to go to the Mods page and show a build, or a loose set of parts."""
    if build:
        b = store.find(db, "builds", build)
        view = {"build": b["id"], "mods": dict(b["mods"]), "colours": dict(b["colours"])}
    else:
        view = {"build": None, "mods": check_set(db, mods or {}), "colours": check_colours(db, colours)}
    db["showroom"] = {**view, "id": int(db.get("rev", 0)) + 1, "slot": check_slot(db, slot) if slot else None,
                      "note": str(note or "").strip()[:300], "time": store.now()}
    return db["showroom"]


def snapshot(db: dict) -> dict:
    files = {d["id"]: d["stored"] for d in db["documents"]}
    rows = []
    for m in db["mods"]:
        look = m.get("look")
        if look and look.get("model") in files:
            m = dict(m, look=dict(look, model_url=f"/files/{db['id']}/{files[look['model']]}"))
        rows.append(m)
    return {"mods": rows, "builds": [dict(b, total=totals(db, b["mods"])) for b in db["builds"]], "fitted": db["fitted"],
            "showroom": db.get("showroom"), "standard": standard(db), "own_standard": db["standard"]}


def catalog(db: dict) -> dict:
    """What the page needs once per vehicle."""
    return {"slots": list(slots(db).values()), "samples": samples(db), "groups": modslots.GROUPS, "finishes": FINISHES, "fits": FITS,
            "basis": perf.BASIS}


# ---------------------------------------------------------------- the guide assistants read

def _places(db) -> str:
    """Where things are on this vehicle, in metres, from its pack."""
    info, shape = _info(db), shape_of(db)
    d, tyres = info.get("dimensions") or {}, info.get("tyres") or {}
    m = lambda k, usual: (d.get(k) or usual) / 1000  # noqa: E731
    car = shape == "car"
    base = m("wheelbase", 2700 if car else 1400) / 2
    radius = [(packs.parse_tyre(tyres.get(k) or "") or (0.32 if car else 0.31,))[0] for k in ("front", "rear")]
    rows = [f"front axle X {base:.3f}, rear axle X -{base:.3f}, wheel centres Y {radius[0]:.3f} front and {radius[1]:.3f} rear"]
    if car:
        rows.append(f"body side Z about ±{m('width', 1800) / 2:.3f}, roof Y about {m('height', 1450):.3f}")
        if d.get("length") and d.get("front_overhang"):
            nose = base + m("front_overhang", 0)
            rows.append(f"nose X {nose:.3f}, tail X {nose - m('length', 0):.3f}")
    else:
        rows.append(f"seat Y about {m('seat_height', 790):.3f}" + (f", overall length {m('length', 0):.3f}" if d.get("length") else ""))
    return "\n".join(f"   {r}" for r in rows)


def guide(db) -> str:
    shape, mine = shape_of(db), slots(db)
    gens = "\n".join(f"     {name}: {', '.join(spec)}" for name, (on, spec) in GENERATORS.items() if shape in on)
    shapes = "\n".join(f"     {name}: {', '.join(k + ('*' if k in need else '') for k in spec)}" for name, (spec, need) in SHAPES.items())
    rows = "\n".join(f"  {s['id'].ljust(15)} {s['name']}{'  (can be recoloured)' if s['colours'] else ''}" for s in mine.values())
    head = f"""\
HOW TO ADD A PART FOR {(_info(db).get('name') or 'THIS VEHICLE').upper()}

Use real parts. Take the name, part number, price and web address from a page you have read, and leave out what it
does not say. Set fit to confirmed only when that page says the part fits this exact model; otherwise likely or
check, and say why in fit_note.

Slots (a build holds one part per slot)
{rows}

WHAT A PART DOES (perf, optional)
  {{"power_kw": 12, "torque_nm": 30, "basis": "maker", "note": "…"}}   changes from the standard vehicle
  Also weight_kg (negative is lighter), and in percent: grip, brake (one hard stop), fade (repeated hard stops),
  traction. power_hp works too. basis is {', '.join(perf.BASIS)}. Use power figures stated for this engine or motor
  only. Leave them out when the page gives none, and say so in note.
  `{CLI} build stats <BLD-… or part ids>` compares a build with the standard vehicle. If it lists missing figures, look
  up the standard vehicle's and give them with `{CLI} mod standard --weight-kg … --zero-to-100 … --top-speed …`.
"""
    if not shape:
        return head + "\nThis vehicle has no 3D view. A look is optional: {\"colour\": \"#101114\", \"finish\": \"gloss\"} shows its colour in the list.\n"
    own_shapes = """   Wheel styles: single, twin (parallel pairs), v (pairs meeting at the hub), y (splits part-way), mesh (crossing).
   spread = angle between the two halves, spoke_hub and spoke_rim = spoke widths, face = colour of the spoke fronts.
   The rim follows the vehicle's own tyre sizes unless tyre_front and tyre_rear are given."""
    own_shapes += ("""
   Spoilers, splitters, skirts and diffusers follow the car's own body, so they need no position.
   Tips: centre = distance from the middle of the car, spacing = between the two pipes of a pair, height = above the ground.
   Window film: {"vlt": 35} is the percentage of light let through. Ride height in mm: {"drop_front": 30, "drop_rear": 25}.""" if shape == "car" else """
   Silencers, screens, guards and luggage place themselves.""")
    return head + f"""
HOW TO DRAW IT (look, optional). Pick the simplest that does the job.

1. A colour:  {{"colour": "#101114", "finish": "gloss"}}
   finishes: {', '.join(FINISHES)}. The colour "body" follows the paint.

2. A built-in shape, in millimetres and degrees:
   {{"generator": "wheel", "style": "twin", "spokes": 5, "spread": 24, "colour": "#1b1c1f", "finish": "satin", "face": "#c9ccd1"}}
{gens}
{own_shapes}

3. Your own shapes, in metres: +X forward, +Y up, +Z the vehicle's right. The ground is Y = 0 and the origin is
   midway between the axles. Angles are in degrees.
   {{"shapes": [{{"type": "box", "size": [0.3, 0.02, 0.4], "at": [0.1, 0.9, 0], "colour": "#15171a", "finish": "satin"}}]}}
{shapes}
   (* = needed.) Each also takes colour and finish (the look's own when left out), at, rotate, scale, mirror (adds a
   copy on the other side) and repeat: {{"count": 5, "around": "z"}} or {{"count": 4, "step": [0, 0, 0.1]}}.
   A box, cylinder, torus, sphere or lathe is centred on its own origin, then turned and moved to `at`. A cylinder or
   lathe stands along Y, a torus lies in XY, an extrude outline is drawn in XY with its thickness along Z. A sweep's section
   is [across, up] around the path. Mesh faces count vertices from 0.
   Where things are:
{_places(db)}

4. A .glb file (glTF 2.0 binary, one file, up to 4 MB, no Draco, meshopt or KTX2 compression). Upload it as a document
   with category model, then {{"model": "DOC-…", "at": [0,0,0], "rotate": [0,0,0], "scale": 1}}. With "per_wheel": true it goes
   on every wheel: the axle is Z, outboard is +Z. Use only models you are allowed to use.

5. Nothing to see, such as software: {{"highlight": ["<part id>"]}} makes those parts glow in the see-through view.

Any look can add "on": "<part id>" (the part it belongs to) and "hide": ["<part id>", …] (standard parts it replaces).
The shapes are approximate: say so. Show the result with `{CLI} build display <BLD-… or part ids>` and ask the owner to look.
"""
