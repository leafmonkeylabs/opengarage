"""Vehicle packs: the description of one kind of vehicle (see docs/pack-format.md).

A pack is a small folder of data files:

    vehicles/<type>/<make>/<slug>/
        vehicle.json        type, identity, engine, dimensions, layout, sources, licence
        parts.json          the parts list with plain-language notes
        schedule.json       service intervals, by distance or by engine hours, and by months
        tours.json          optional: guided tours for the 3D view
        knowledge/*.md      articles
        model.glb           optional: a 3D body, with its own licence

What a pack must say depends on its type (kinds.py): a car needs its size and drive, a motorcycle has no
doors or steering side, and a type the app has never heard of only needs a name and a parts list.

Packs come from strangers, so everything here treats them as untrusted: only the file names above
are read, sizes are capped, symlinks and odd paths are refused, nothing in a pack is ever executed,
and the text is checked for HTML and unsafe links. The web app escapes it again when it is shown.
"""
from __future__ import annotations

import datetime as dt
import hashlib
import io
import json
import os
import re
import shutil
import stat
import struct
import tempfile
import zipfile
from pathlib import Path

from . import kinds

ROOT = Path(__file__).resolve().parent.parent
BUNDLED = ROOT / "vehicles"
SCHEMA = 1

FUELS = ["petrol", "diesel", "hybrid", "plug-in-hybrid", "electric", "gas", "none"]
DRIVES = ["fwd", "rwd", "awd"]
ENGINE_LAYOUTS = ["transverse", "longitudinal"]
ARRANGEMENTS = ["single", "parallel-twin", "v-twin", "boxer", "inline-three", "inline-four", "v-four", "inline-six", "v-six", "v-eight"]
ENGINE_COOLING = ["liquid", "air", "oil"]
FINAL_DRIVES = ["chain", "belt", "shaft", "cvt", "hub", "gear", "propeller"]
ASPIRATION = ["natural", "turbo", "supercharged"]
STATUSES = ["draft", "starter", "full", "template"]
SIDES = ["left", "right"]
CHARGE_PORTS = ["front", "front-left", "front-right", "rear-left", "rear-right"]
CONTENT_LICENCES = ["CC-BY-4.0", "CC0-1.0", "CC-BY-SA-4.0"]
CATEGORIES = ["ownership", "specs", "systems", "maintenance", "diy", "troubleshooting", "general"]

KB = 1024
MB = 1024 * KB
LIMITS = {
    "json": 768 * KB, "md": 256 * KB, "glb": 20 * MB,
    "files": 120, "total": 32 * MB, "zip": 24 * MB,
}

ID_RE = re.compile(r"^[a-z][a-z0-9-]{1,29}/[a-z0-9][a-z0-9-]{0,39}/[a-z0-9][a-z0-9-]{0,59}$")
PART_RE = re.compile(r"^[a-z][a-z0-9_]{1,39}$")
ARTICLE_RE = re.compile(r"^knowledge/[a-z0-9][a-z0-9-]{0,79}\.md$")
VERSION_RE = re.compile(r"^(\d{1,4})\.(\d{1,4})\.(\d{1,4})$")
HEX_RE = re.compile(r"^#[0-9a-fA-F]{6}$")
TYRE_RE = re.compile(r"^(?:LT|P)?(\d{2,3})/(\d{2,3}) ?(?:Z?R|-|B) ?(\d{2})(?!\d)", re.I)
TYRE_INCH_RE = re.compile(r"^(\d(?:\.\d{1,2})?) ?(?:-|R) ?(\d{2})(?!\d)", re.I)      # 3.50-10, as on small scooters
JSON_FILES = ("vehicle.json", "parts.json", "schedule.json", "tours.json")
REQUIRED = ("vehicle.json", "parts.json", "schedule.json")

# millimetres: (key, needed for a car-shaped vehicle, low and high for one). Other types may leave any of them out.
DIMENSIONS = [
    ("length", True, 2000, 7500), ("width", True, 1200, 2600), ("height", True, 900, 3200),
    ("wheelbase", True, 1500, 5000), ("track_front", False, 1000, 2300), ("track_rear", False, 1000, 2300),
    ("ground_clearance", False, 50, 500), ("front_overhang", False, 300, 1600),
    ("front_disc", False, 180, 480), ("rear_disc", False, 180, 480), ("seat_height", False, 200, 1800),
]
MOTORCYCLE_RANGE = {"length": (1200, 3200), "width": (400, 1300), "height": (700, 1900), "wheelbase": (850, 2200),
                    "ground_clearance": (50, 450), "seat_height": (450, 1100), "front_disc": (120, 400), "rear_disc": (100, 400)}


class PackError(Exception):
    """The pack can't be used. `problems` lists every reason."""

    def __init__(self, message: str, problems: list | None = None):
        super().__init__(message)
        self.problems = problems or []


# ============================================================ reading files safely

def allowed_name(name: str) -> bool:
    return name in JSON_FILES or name == "model.glb" or bool(ARTICLE_RE.match(name))


def _limit(name: str) -> int:
    return LIMITS["glb"] if name.endswith(".glb") else LIMITS["md"] if name.endswith(".md") else LIMITS["json"]


def _check_size(name: str, size: int) -> None:
    if size > _limit(name):
        raise PackError(f"{name} is too big ({size // KB} KB; the limit is {_limit(name) // KB} KB).")


def _tidy(files: dict) -> dict:
    if len(files) > LIMITS["files"]:
        raise PackError(f"Too many files ({len(files)}; the limit is {LIMITS['files']}).")
    total = sum(len(v) for v in files.values())
    if total > LIMITS["total"]:
        raise PackError(f"The pack is too big ({total // MB} MB; the limit is {LIMITS['total'] // MB} MB).")
    return dict(sorted(files.items()))


def read_folder(folder: Path) -> dict:
    """{relative name: bytes} for a pack folder. Symlinks and unknown files are refused."""
    folder = Path(folder)
    if folder.is_symlink() or not folder.is_dir():
        raise PackError(f"No pack folder at {folder}.")
    files: dict = {}
    for base, dirs, names in os.walk(folder, followlinks=False):
        for d in list(dirs):
            path = Path(base) / d
            rel = path.relative_to(folder).as_posix()
            if path.is_symlink():
                raise PackError(f"{rel} is a symbolic link; packs may only hold plain files.")
            if rel != "knowledge":
                raise PackError(f"Unexpected folder '{rel}' in the pack. Only knowledge/ is allowed.")
        for n in names:
            path = Path(base) / n
            rel = path.relative_to(folder).as_posix()
            if n in (".DS_Store", "Thumbs.db"):
                continue
            info = os.lstat(path)
            if not stat.S_ISREG(info.st_mode):
                raise PackError(f"{rel} is a symbolic link or special file; packs may only hold plain files.")
            if not allowed_name(rel):
                raise PackError(f"Unexpected file '{rel}'. {ALLOWED_TEXT}")
            _check_size(rel, info.st_size)
            if len(files) >= LIMITS["files"]:
                raise PackError(f"Too many files (the limit is {LIMITS['files']}).")
            data = path.read_bytes()
            if path.suffix in (".md", ".json"):       # Windows editors change line endings and may add a byte-order mark
                data = data.removeprefix(b"\xef\xbb\xbf").replace(b"\r\n", b"\n")
            files[rel] = data
    return _tidy(files)


ALLOWED_TEXT = ("A pack holds vehicle.json, parts.json, schedule.json, an optional tours.json and model.glb, "
                "and knowledge/<name>.md (lower-case letters, digits and hyphens).")


def read_zip(data: bytes) -> dict:
    """{relative name: bytes} for a zipped pack, without ever writing to disk.

    The files may sit at the top of the zip or under one folder path (vehicles/<type>/<make>/<slug>/).
    """
    if len(data) > LIMITS["zip"]:
        raise PackError(f"The zip is too big (the limit is {LIMITS['zip'] // MB} MB).")
    try:
        zf = zipfile.ZipFile(io.BytesIO(data))
        infos = [i for i in zf.infolist()]
    except (zipfile.BadZipFile, ValueError, OSError, NotImplementedError) as exc:
        raise PackError("That is not a readable zip file.") from exc
    if len(infos) > LIMITS["files"] * 2:
        raise PackError("The zip has too many entries.")
    names: dict = {}
    for info in infos:
        raw = info.filename
        if (not raw or "\\" in raw or "\x00" in raw or raw.startswith("/") or re.match(r"^[A-Za-z]:", raw)
                or any(p in ("..", ".") for p in raw.split("/"))):
            raise PackError(f"The zip has an unsafe path: {raw!r}.")
        if stat.S_IFMT(info.external_attr >> 16) not in (0, stat.S_IFREG, stat.S_IFDIR):
            raise PackError(f"{raw} is a symbolic link or special file; packs may only hold plain files.")
        if info.flag_bits & 0x1:
            raise PackError("The zip is encrypted.")
        if info.is_dir() or raw.startswith("__MACOSX/") or raw.rsplit("/", 1)[-1] == ".DS_Store":
            continue
        if raw in names:
            raise PackError(f"The zip lists {raw} twice.")
        names[raw] = info
    tops = [n for n in names if n.rsplit("/", 1)[-1] == "vehicle.json"]
    if len(tops) != 1:
        raise PackError("The zip needs exactly one vehicle.json.")
    prefix = tops[0][: -len("vehicle.json")]
    files: dict = {}
    total = 0
    for raw, info in names.items():
        if not raw.startswith(prefix):
            raise PackError(f"Unexpected file '{raw}' outside the pack folder.")
        rel = raw[len(prefix):]
        if not allowed_name(rel):
            raise PackError(f"Unexpected file '{rel}'. {ALLOWED_TEXT}")
        _check_size(rel, info.file_size)
        cap = _limit(rel)
        try:
            with zf.open(info) as fh:
                blob = fh.read(cap + 1)          # never trust the size written in the header
        except (zipfile.BadZipFile, RuntimeError, OSError, EOFError, NotImplementedError, ValueError) as exc:
            raise PackError(f"{rel} is damaged in the zip.") from exc
        except Exception as exc:                 # zlib.error and friends
            raise PackError(f"{rel} is damaged in the zip.") from exc
        _check_size(rel, len(blob))
        total += len(blob)
        if total > LIMITS["total"]:
            raise PackError(f"The pack unpacks to more than {LIMITS['total'] // MB} MB.")
        files[rel] = blob
    return _tidy(files)


def write_zip(files: dict, prefix: str = "") -> bytes:
    """A reproducible zip: same content, same bytes, so checksums are stable."""
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as zf:
        for name in sorted(files):
            info = zipfile.ZipInfo(prefix + name, date_time=(2020, 1, 1, 0, 0, 0))
            info.compress_type = zipfile.ZIP_DEFLATED
            info.external_attr = (stat.S_IFREG | 0o644) << 16
            info.create_system = 3
            zf.writestr(info, files[name])
    return out.getvalue()


def write_folder(files: dict, target: Path) -> None:
    """Write a checked pack to `target`, swapping it in only when every file is on disk."""
    target = Path(target)
    for name in files:
        if not allowed_name(name):
            raise PackError(f"Unexpected file '{name}'.")
    target.parent.mkdir(parents=True, exist_ok=True)
    if target.is_symlink():
        raise PackError(f"{target} is a symbolic link.")
    tmp = Path(tempfile.mkdtemp(prefix=".new-", dir=target.parent))
    try:
        for name, data in files.items():
            path = tmp / name
            path.parent.mkdir(exist_ok=True)
            path.write_bytes(data)
        os.chmod(tmp, 0o755)
        old = None
        if target.exists():
            old = target.parent / f".old-{target.name}-{os.getpid()}"
            shutil.rmtree(old, ignore_errors=True)
            os.replace(target, old)
        os.replace(tmp, target)
        if old:
            shutil.rmtree(old, ignore_errors=True)
    except BaseException:
        shutil.rmtree(tmp, ignore_errors=True)
        raise


def checksum(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


# ============================================================ validation

def _text(value) -> str:
    return value if isinstance(value, str) else ""


def _safe_url(url) -> bool:
    return isinstance(url, str) and len(url) < 600 and bool(re.match(r"^https?://[^\s<>\"'\\]+$", url))


CONTROL = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\u202a-\u202e\u2066-\u2069]")
HTML_TAG = re.compile(r"<\s*/?\s*[a-zA-Z!][^>]*>?")
MD_LINK = re.compile(r"!?\[(?:[^\]\[]|\[[^\]]*\])*\]\(\s*<?([^)\s>]+)")
MD_REF = re.compile(r"^\s{0,3}\[[^\]]+\]:\s*<?(\S+?)>?(?:\s|$)", re.M)


class Report:
    def __init__(self):
        self.errors: list = []
        self.warnings: list = []

    def error(self, where, text):
        self.errors.append(f"{where}: {text}")

    def warn(self, where, text):
        self.warnings.append(f"{where}: {text}")

    @property
    def ok(self) -> bool:
        return not self.errors


def _string(rep, where, obj, key, limit=200, required=False, choices=None):
    value = obj.get(key)
    if value in (None, ""):
        if required:
            rep.error(where, f"'{key}' is missing")
        return None
    if not isinstance(value, str):
        rep.error(where, f"'{key}' must be text")
        return None
    if len(value) > limit:
        rep.error(where, f"'{key}' is too long ({len(value)} characters; the limit is {limit})")
    if CONTROL.search(value):
        rep.error(where, f"'{key}' has control characters in it")
    if HTML_TAG.search(value):
        rep.error(where, f"'{key}' has HTML in it; use plain text")
    if choices and value not in choices:
        rep.error(where, f"'{key}' is '{value}'; use one of {', '.join(choices)}")
        return None
    return value


def _number(rep, where, obj, key, low, high, required=False, integer=False):
    value = obj.get(key)
    if value is None:
        if required:
            rep.error(where, f"'{key}' is missing")
        return None
    if isinstance(value, bool) or not isinstance(value, (int, float)) or value != value:
        rep.error(where, f"'{key}' must be a number")
        return None
    if integer and int(value) != value:
        rep.error(where, f"'{key}' must be a whole number")
    if not low <= value <= high:
        rep.error(where, f"'{key}' is {value}; expected something between {low} and {high}")
        return None
    return value


def _section(rep, where, obj, key, required=False) -> dict:
    value = obj.get(key)
    if value is None:
        if required:
            rep.error(where, f"'{key}' is missing")
        return {}
    if not isinstance(value, dict):
        rep.error(where, f"'{key}' must be an object {{…}}")
        return {}
    return value


def _unknown(rep, where, obj, known):
    extra = [k for k in obj if k not in known]
    if extra:
        rep.warn(where, f"ignored unknown field{'s' if len(extra) > 1 else ''}: {', '.join(map(str, extra[:8]))}")


def _list(rep, where, obj, key, limit=40) -> list:
    value = obj.get(key)
    if value is None:
        return []
    if not isinstance(value, list):
        rep.error(where, f"'{key}' must be a list")
        return []
    if len(value) > limit:
        rep.error(where, f"'{key}' has too many entries ({len(value)}; the limit is {limit})")
    return value[:limit]


def parse_tyre(text):
    """'225/45 R18' -> (tyre radius, tyre width, rim radius) in metres, or None."""
    m = TYRE_RE.match(_text(text).strip())
    if not m:
        m = TYRE_INCH_RE.match(_text(text).strip())
        if not m:
            return None
        width, rim = float(m.group(1)) * 0.0254, int(m.group(2)) * 0.0254 / 2
        return rim + width, width, rim
    width, ratio, rim = int(m.group(1)) / 1000, int(m.group(2)) / 100, int(m.group(3)) * 0.0254 / 2
    return rim + width * ratio, width, rim


INFO_FIELDS = {"schema", "type", "meter", "id", "version", "status", "name", "make", "model", "generation", "years", "markets", "body",
              "steering", "fuel", "engine", "battery", "drivetrain", "layout", "dimensions", "tyres", "performance", "colours",
              "model_file", "contributors", "licence", "sources", "verify", "notes", "based_on", "updated"}


def check_info(rep: Report, info: dict) -> None:
    w = "vehicle.json"
    if not isinstance(info, dict):
        rep.error(w, "must be an object {…}")
        return
    _unknown(rep, w, info, INFO_FIELDS)
    if info.get("schema") != SCHEMA:
        rep.error(w, f"'schema' must be {SCHEMA} (this version of the app reads pack format {SCHEMA})")
    pid = _string(rep, w, info, "id", 101, required=True)
    if pid and not ID_RE.match(pid):
        rep.error(w, f"'id' is '{pid}'; it must look like type/make/model-generation, in lower-case letters, digits and hyphens")
    vtype = _string(rep, w, info, "type", 30, required=True)
    if vtype and not kinds.TYPE_RE.match(vtype):
        rep.error(w, f"'type' is '{vtype}'; use a word such as car, motorcycle or boat, in lower-case letters")
    elif vtype and pid and not pid.startswith(f"{vtype}/"):
        rep.error(w, f"'id' must start with the type: {vtype}/…")
    row = kinds.kind(vtype)
    shape = row["shape"]
    if vtype and not row["known"]:
        rep.warn(w, f"'{vtype}' is a new type here; it will be shown as a plain parts list, without a 3D view")
    _string(rep, w, info, "meter", 20, choices=kinds.METERS)
    version = _string(rep, w, info, "version", 20, required=True)
    if version and not VERSION_RE.match(version):
        rep.error(w, f"'version' is '{version}'; it must look like 1.0.0")
    _string(rep, w, info, "status", 20, required=True, choices=STATUSES)
    for key in ("name", "make", "model"):
        _string(rep, w, info, key, 100, required=True)
    _string(rep, w, info, "generation", 100)
    _string(rep, w, info, "notes", 2000)
    _string(rep, w, info, "based_on", 101)
    _string(rep, w, info, "updated", 10)

    template = info.get("status") == "template"
    years = _section(rep, w, info, "years", required=not template)
    y0 = _number(rep, f"{w} years", years, "from", 1885, 2100, required=bool(years), integer=True)
    y1 = _number(rep, f"{w} years", years, "to", 1885, 2100, integer=True)
    if y0 and y1 and y1 < y0:
        rep.error(f"{w} years", "'to' is before 'from'")
    for m in _list(rep, w, info, "markets"):
        if not isinstance(m, str) or len(m) > 60:
            rep.error(w, "'markets' must be a list of short names")

    body = _section(rep, w, info, "body", required=shape == "car")
    _string(rep, f"{w} body", body, "style", 20, required=bool(body) and shape == "car", choices=kinds.SHAPE_BODIES.get(shape))
    _number(rep, f"{w} body", body, "doors", 0, 12, integer=True)
    _number(rep, f"{w} body", body, "seats", 1, 60, integer=True)
    _string(rep, f"{w} body", body, "grille", 20, choices=["single", "twin", "closed"])
    _string(rep, f"{w} body", body, "shape_note", 300)
    if shape == "motorcycle":
        for key in ("doors", "grille"):
            if key in body:
                rep.error(f"{w} body", f"a {row['label'].lower()} has no '{key}'")

    steering = _list(rep, w, info, "steering", 2)
    if shape == "car" and not steering or any(s not in SIDES for s in steering):
        rep.error(w, "'steering' must list the sides this vehicle was sold with: [\"left\"], [\"right\"] or both")
    if shape == "motorcycle" and steering:
        rep.error(w, f"a {row['label'].lower()} has no steering side; leave 'steering' out")

    fuel = _string(rep, w, info, "fuel", 20, required=shape is not None, choices=FUELS)
    electric = fuel == "electric"
    engine = _section(rep, w, info, "engine", required=shape is not None and fuel is not None and not electric)
    if electric and engine:
        rep.error(w, "an electric vehicle has no 'engine'; describe it under 'battery' and 'drivetrain'")
    if engine:
        we = f"{w} engine"
        _string(rep, we, engine, "layout", 20, required=shape == "car", choices=ENGINE_LAYOUTS)
        _string(rep, we, engine, "arrangement", 20, choices=ARRANGEMENTS)
        _string(rep, we, engine, "cooling", 20, choices=ENGINE_COOLING)
        _string(rep, we, engine, "code", 60)
        _string(rep, we, engine, "description", 200)
        _string(rep, we, engine, "aspiration", 20, choices=ASPIRATION)
        _number(rep, we, engine, "cylinders", 1, 16, integer=True)
        _number(rep, we, engine, "displacement_cc", 20, 30000)
        _number(rep, we, engine, "power_kw", 0.5, 3000)
        _number(rep, we, engine, "torque_nm", 1, 9000)
    battery = _section(rep, w, info, "battery", required=electric and shape is not None)
    if battery:
        wb = f"{w} battery"
        _number(rep, wb, battery, "capacity_kwh", 0.5, 400)
        _number(rep, wb, battery, "usable_kwh", 0.5, 400)
        _number(rep, wb, battery, "voltage", 12, 1200)
        _number(rep, wb, battery, "range_km", 5, 2000)
        _string(rep, wb, battery, "chemistry", 60)
        _string(rep, wb, battery, "cooling", 60)
        _string(rep, wb, battery, "connector", 80)

    dr = _section(rep, w, info, "drivetrain", required=shape == "car")
    if dr:
        wd = f"{w} drivetrain"
        _string(rep, wd, dr, "drive", 5, required=shape == "car", choices=DRIVES)
        _string(rep, wd, dr, "final_drive", 12, choices=FINAL_DRIVES)
        _string(rep, wd, dr, "transmission", 120)
        _number(rep, wd, dr, "power_kw", 0.3, 3000)
        _number(rep, wd, dr, "torque_nm", 1, 9000)
        motors = _list(rep, wd, dr, "motors", 2)
        if any(m not in ("front", "rear") for m in motors):
            rep.error(wd, "'motors' may only list \"front\" and \"rear\"")
        if electric and shape == "car" and not motors:
            rep.error(wd, "an electric car needs 'motors': [\"front\"], [\"rear\"] or both")

    lay = _section(rep, w, info, "layout")
    wl = f"{w} layout"
    _unknown(rep, wl, lay, {"fuel_filler_side", "tailpipe_side", "charge_port", "battery_12v"})
    for key in ("fuel_filler_side", "tailpipe_side"):
        _string(rep, wl, lay, key, 10, choices=SIDES)
    _string(rep, wl, lay, "charge_port", 12, choices=CHARGE_PORTS)
    _string(rep, wl, lay, "battery_12v", 12, choices=["engine-bay", "boot", "under-seat"])

    dims = _section(rep, w, info, "dimensions", required=shape == "car")
    if dims:
        wm = f"{w} dimensions (mm)"
        _unknown(rep, wm, dims, {d[0] for d in DIMENSIONS})
        got = {}
        for k, need, lo, hi in DIMENSIONS:
            if shape != "car":
                need = False
                lo, hi = MOTORCYCLE_RANGE.get(k, (100, 5000)) if shape == "motorcycle" else (50, 60000)
            got[k] = _number(rep, wm, dims, k, lo, hi, required=need)
        if shape == "motorcycle" and (got["track_front"] or got["track_rear"]):
            rep.error(wm, "two wheels in line have no track width; leave 'track_front' and 'track_rear' out")
        if got["length"] and got["wheelbase"] and got["wheelbase"] >= got["length"] - (500 if shape == "car" else 0):
            rep.error(wm, "the wheelbase is too long for the overall length")
        if got["width"]:
            for t in ("track_front", "track_rear"):
                if got[t] and got[t] >= got["width"]:
                    rep.error(wm, f"'{t}' is wider than the vehicle")
        if shape == "car" and got["length"] and got["wheelbase"] and got["front_overhang"] \
                and got["front_overhang"] > got["length"] - got["wheelbase"] - 200:
            rep.error(wm, "'front_overhang' leaves no room for the rear overhang")
    tyres = _section(rep, w, info, "tyres")
    for key in ("front", "rear"):
        value = _string(rep, f"{w} tyres", tyres, key, 40)
        if value and not parse_tyre(value):
            rep.error(f"{w} tyres", f"'{key}' is '{value}'; write it like 205/55 R16 or 110/70-17")

    perf = _section(rep, w, info, "performance")
    if perf:
        wp = f"{w} performance"
        _unknown(rep, wp, perf, {"weight_kg", "zero_to_100", "top_speed"})
        _number(rep, wp, perf, "weight_kg", 10, 100000)
        _number(rep, wp, perf, "zero_to_100", 1, 120)
        _number(rep, wp, perf, "top_speed", 5, 600)

    for c in _list(rep, w, info, "colours", 30):
        if not isinstance(c, dict) or not HEX_RE.match(_text(c.get("hex"))) or not 0 < len(_text(c.get("name"))) <= 60:
            rep.error(w, "each entry in 'colours' needs a 'name' and a 'hex' like #1c69d4")
            break
    for c in _list(rep, w, info, "contributors", 100):
        if not isinstance(c, dict) or not 0 < len(_text(c.get("name"))) <= 80 or (c.get("url") and not _safe_url(c["url"])):
            rep.error(w, "each entry in 'contributors' needs a 'name', and any 'url' must start with https://")
            break
    _string(rep, w, info, "licence", 40, required=True, choices=CONTENT_LICENCES)
    sources = _list(rep, w, info, "sources", 100)
    for s in sources:
        if not isinstance(s, dict) or not 0 < len(_text(s.get("title"))) <= 200 or not _safe_url(s.get("url")):
            rep.error(w, "each entry in 'sources' needs a 'title' and a 'url' that starts with http:// or https://")
            break
        for key in ("read", "for"):
            if s.get(key) is not None and len(_text(s[key])) > 300 or not isinstance(s.get(key, ""), str):
                rep.error(w, f"'{key}' in 'sources' must be short text")
    if not sources and not template:
        rep.warn(w, "no 'sources': say where the figures come from, or list them under 'verify'")
    for v in _list(rep, w, info, "verify", 100):
        if not isinstance(v, str) or len(v) > 80:
            rep.error(w, "'verify' must be a list of field names, such as \"dimensions.ground_clearance\"")
            break
    mf = _section(rep, w, info, "model_file")
    if mf:
        wg = f"{w} model_file"
        _string(rep, wg, mf, "licence", 60, required=True)
        _string(rep, wg, mf, "credit", 200, required=True)
        if not _safe_url(mf.get("url")):
            rep.error(wg, "'url' must point to the page that shows the model's licence")


PART_FIELDS = {"id", "name", "system", "internal", "summary", "learn", "watch", "service", "kb", "schedule"}


def _plain(rep, where, value, limit):
    if value is None:
        return
    if not isinstance(value, str):
        rep.error(where, "must be text")
    elif len(value) > limit:
        rep.error(where, f"is too long ({len(value)} characters; the limit is {limit})")
    elif CONTROL.search(value):
        rep.error(where, "has control characters in it")
    elif HTML_TAG.search(value):
        rep.error(where, "has HTML in it; use plain text")


def check_parts(rep: Report, data, info: dict, articles: set, items: set) -> set:
    w = "parts.json"
    if not isinstance(data, dict) or not isinstance(data.get("parts"), list):
        rep.error(w, "must be {\"systems\": […], \"parts\": […]}")
        return set()
    systems = set()
    for s in _list(rep, w, data, "systems", 20):
        if not isinstance(s, dict) or not PART_RE.match(_text(s.get("id"))) or not 0 < len(_text(s.get("name"))) <= 60:
            rep.error(w, "each system needs an 'id' such as engine, brakes or hull, and a 'name'")
            continue
        _plain(rep, f"{w} system {s['id']}", s["name"], 60)
        systems.add(s["id"])
    parts = data["parts"]
    if not parts:
        rep.error(w, "the parts list is empty")
    if len(parts) > 300:
        rep.error(w, f"too many parts ({len(parts)}; the limit is 300)")
        parts = parts[:300]
    ids: set = set()
    for i, p in enumerate(parts):
        if not isinstance(p, dict):
            rep.error(w, f"entry {i + 1} is not an object")
            continue
        pid = p.get("id")
        where = f"{w} part {pid or i + 1}"
        if not isinstance(pid, str) or not PART_RE.match(pid):
            rep.error(where, "'id' must be lower-case letters, digits and underscores, e.g. brake_fl")
            continue
        if pid in ids:
            rep.error(where, "is listed twice")
        ids.add(pid)
        _unknown(rep, where, p, PART_FIELDS)
        if not _text(p.get("name")):
            rep.error(where, "'name' is missing")
        _plain(rep, f"{where} name", p.get("name"), 100)
        if p.get("system") not in systems:
            rep.error(where, f"'system' is {p.get('system')!r}, which is not in the systems list")
        for key in ("summary", "learn", "watch", "service"):
            _plain(rep, f"{where} {key}", p.get(key), 2000)
        for slug in _list(rep, where, p, "kb", 20):
            if slug not in articles:
                rep.error(where, f"'kb' points to '{slug}', but there is no knowledge/{slug}.md")
        for item in _list(rep, where, p, "schedule", 20):
            if item not in items:
                rep.error(where, f"'schedule' points to '{item}', which is not in schedule.json")
    if info.get("fuel") == "electric":
        odd = sorted(ids & {"engine", "turbo", "ignition", "fuel_tank", "fuel_filler", "exhaust_cat", "exhaust_mid",
                            "exhaust_rear", "oil_system", "fuel_hp", "evap", "belt_drive"})
        if odd:
            rep.error(w, f"an electric vehicle can't have: {', '.join(odd)}")
    elif info.get("fuel") == "diesel" and "ignition" in ids:
        rep.warn(w, "a diesel has no spark plugs; rename or remove the 'ignition' part")
    if (info.get("engine") or {}).get("aspiration") == "natural" and ids & {"turbo", "charge_cooler"}:
        rep.error(w, "the engine is naturally aspirated, so it can't have a turbo or charge_cooler part")
    return ids


ITEM_FIELDS = {"id", "name", "part", "interval_km", "interval_hours", "interval_months", "cbs", "note"}


def check_schedule(rep: Report, data, meter: str = "distance") -> set:
    w = "schedule.json"
    if not isinstance(data, dict) or not isinstance(data.get("items"), list):
        rep.error(w, "must be {\"items\": […]}")
        return set()
    _plain(rep, f"{w} note", data.get("note"), 1000)
    ids: set = set()
    if len(data["items"]) > 100:
        rep.error(w, "too many items (the limit is 100)")
    for i, item in enumerate(data["items"][:100]):
        if not isinstance(item, dict) or not PART_RE.match(_text(item.get("id"))):
            rep.error(w, f"item {i + 1} needs an 'id' in lower-case letters, digits and underscores")
            continue
        where = f"{w} item {item['id']}"
        if item["id"] in ids:
            rep.error(where, "is listed twice")
        ids.add(item["id"])
        _unknown(rep, where, item, ITEM_FIELDS)
        if not _text(item.get("name")):
            rep.error(where, "'name' is missing")
        _plain(rep, f"{where} name", item.get("name"), 100)
        _plain(rep, f"{where} note", item.get("note"), 1000)
        _number(rep, where, item, "interval_km", 100, 500000, integer=True)
        _number(rep, where, item, "interval_hours", 1, 50000, integer=True)
        if meter == "hours" and item.get("interval_km") is not None:
            rep.error(where, "this vehicle is metered in engine hours; use 'interval_hours', not 'interval_km'")
        if meter == "distance" and item.get("interval_hours") is not None:
            rep.error(where, "this vehicle is metered by distance; use 'interval_km', or set \"meter\": \"hours\" in vehicle.json")
        _number(rep, where, item, "interval_months", 1, 240, integer=True)
        if item.get("cbs") is not None and not isinstance(item["cbs"], bool):
            rep.error(where, "'cbs' must be true or false")
    return ids


def check_tours(rep: Report, data, part_ids: set) -> None:
    w = "tours.json"
    if not isinstance(data, dict) or not isinstance(data.get("tours"), list) or len(data["tours"]) > 20:
        rep.error(w, "must be {\"tours\": […]} with at most 20 tours")
        return
    for i, tour in enumerate(data["tours"]):
        if not isinstance(tour, dict) or not isinstance(tour.get("steps"), list) or not 0 < len(tour["steps"]) <= 40:
            rep.error(w, f"tour {i + 1} needs a 'title' and 1 to 40 'steps'")
            continue
        if not _text(tour.get("title")):
            rep.error(w, f"tour {i + 1} has no 'title'")
        _plain(rep, f"{w} tour {i + 1} title", tour.get("title"), 100)
        for step in tour["steps"]:
            if not isinstance(step, dict) or step.get("part") not in part_ids:
                rep.error(w, f"tour {i + 1} has a step whose 'part' is not in parts.json: {step!r:.80}")
                continue
            _plain(rep, f"{w} tour {i + 1} step {step['part']}", step.get("note"), 600)


def strip_code(text: str) -> str:
    text = re.sub(r"^(```|~~~).*?^\1\s*$", "", text, flags=re.S | re.M)
    return re.sub(r"(`+)(?!`).*?(?<!`)\1(?!`)", "", text)


def check_article(rep: Report, name: str, raw: bytes, slugs: set) -> None:
    try:
        text = raw.decode("utf-8")
    except UnicodeDecodeError:
        rep.error(name, "is not UTF-8 text")
        return
    if CONTROL.search(text):
        rep.error(name, "has control or text-direction characters in it")
    if not text.startswith("---\n") or "\n---" not in text[4:]:
        rep.error(name, "must start with a front-matter block (--- title: … ---)")
    else:
        head = text[4:].split("\n---", 1)[0]
        if not re.search(r"^title:\s*\S", head, re.M):
            rep.error(name, "front matter needs a 'title'")
        cat = re.search(r"^category:\s*(\S+)", head, re.M)
        if cat and cat.group(1) not in CATEGORIES:
            rep.warn(name, f"unknown category '{cat.group(1)}'; use one of {', '.join(CATEGORIES)}")
    prose = strip_code(text)
    urls = MD_LINK.findall(prose) + MD_REF.findall(prose)
    for m in re.finditer(r"<([a-zA-Z][a-zA-Z0-9+.-]*:[^>\s]*)>", prose):    # <https://…> autolinks
        urls.append(m.group(1))
    bare = re.sub(r"<https?://[^>\s]+>", "", prose)
    tag = HTML_TAG.search(bare)
    if tag:
        rep.error(name, f"raw HTML is not allowed ({tag.group(0)[:40]!r}); use Markdown")
    for url in urls:
        clean = re.sub(r"[\x00-\x20]|&#?\w+;", "", url)
        if re.match(r"^https?://", clean, re.I) or clean.startswith("#"):
            continue
        local = re.match(r"^(?:\./)?([a-z0-9-]+)\.md(?:#.*)?$", clean)
        if local:
            if local.group(1) not in slugs:
                rep.warn(name, f"links to {local.group(1)}.md, which is not in this pack")
            continue
        rep.error(name, f"link '{url[:60]}' is not allowed; use https:// or another article in this pack")


def check_glb(rep: Report, raw: bytes) -> None:
    w = "model.glb"
    if len(raw) < 20 or raw[:4] != b"glTF":
        rep.error(w, "is not a binary glTF file")
        return
    version, length = struct.unpack("<II", raw[4:12])
    if version != 2 or length != len(raw):
        rep.error(w, "must be glTF 2.0 and complete")
        return
    size, kind = struct.unpack("<I4s", raw[12:20])
    if kind != b"JSON" or size > 8 * MB:
        rep.error(w, "has no JSON chunk")
        return
    try:
        doc = json.loads(raw[20:20 + size])
        entries = list(doc.get("buffers") or []) + list(doc.get("images") or [])
        external = [e for e in entries if isinstance(e, dict) and e.get("uri")]
    except (ValueError, AttributeError, TypeError, RecursionError):
        rep.error(w, "has a damaged JSON chunk")
        return
    if external:
        rep.error(w, "must be self-contained: embed every buffer and texture instead of linking to them")


def _parse(rep: Report, files: dict, name: str):
    if name not in files:
        if name in REQUIRED:
            rep.error(name, "is missing")
        return None
    try:
        return json.loads(files[name].decode("utf-8"),
                          parse_constant=lambda c: (_ for _ in ()).throw(ValueError(f"{c} is not allowed")))
    except UnicodeDecodeError:
        rep.error(name, "is not UTF-8 text")
    except json.JSONDecodeError as exc:
        rep.error(name, f"is not valid JSON (line {exc.lineno}, column {exc.colno}: {exc.msg})")
    except (ValueError, RecursionError) as exc:
        rep.error(name, f"is not valid JSON ({exc})")
    return None


def validate(files: dict, expect_id: str | None = None) -> Report:
    """Check a whole pack. Returns every problem found, not just the first."""
    rep = Report()
    info, parts, sched, tours = (_parse(rep, files, n) for n in JSON_FILES)
    try:
        articles = {Path(n).stem for n in files if n.endswith(".md")}
        if info is not None:
            check_info(rep, info)
            if expect_id and isinstance(info, dict) and info.get("id") != expect_id:
                rep.error("vehicle.json", f"'id' is '{info.get('id')}', but the folder says '{expect_id}'")
        info = info if isinstance(info, dict) else {}
        items = check_schedule(rep, sched, kinds.meter_of(info)) if sched is not None else set()
        ids = check_parts(rep, parts, info, articles, items) if parts is not None else set()
        if sched is not None and parts is not None and isinstance(sched, dict):
            for item in sched.get("items") or []:
                if isinstance(item, dict) and item.get("part") and item["part"] not in ids:
                    rep.error("schedule.json", f"item {item.get('id')}: 'part' is '{item['part']}', which is not in parts.json")
        if tours is not None:
            check_tours(rep, tours, ids)
        for name in sorted(files):
            if name.endswith(".md"):
                check_article(rep, name, files[name], articles)
        if "model.glb" in files:
            check_glb(rep, files["model.glb"])
            if not info.get("model_file"):
                rep.error("model.glb", "needs 'model_file' in vehicle.json with its licence, credit and source page")
        elif info.get("model_file"):
            rep.error("vehicle.json", "'model_file' is set, but there is no model.glb")
        if not articles and info.get("status") != "template":
            rep.warn("knowledge/", "no articles yet")
    except (TypeError, AttributeError, KeyError) as exc:      # a shape we did not think of is still just a bad pack
        rep.error("pack", f"unexpected structure ({exc})")
    return rep


def require_valid(files: dict, expect_id: str | None = None) -> Report:
    rep = validate(files, expect_id)
    if rep.errors:
        more = f" (and {len(rep.errors) - 1} more)" if len(rep.errors) > 1 else ""
        raise PackError(f"The pack has problems. {rep.errors[0]}{more}", rep.errors)
    return rep


# ============================================================ a loaded pack

class Pack:
    def __init__(self, files: dict, source: str, folder: Path | None = None):
        self.files = files
        self.source = source              # bundled | installed | created
        self.folder = folder
        self.info = json.loads(files["vehicle.json"])
        self.id = self.info["id"]
        self.version = self.info["version"]
        parts = json.loads(files["parts.json"])
        self.parts = {"systems": parts.get("systems", []), "parts": parts["parts"]}
        self.schedule = json.loads(files["schedule.json"])
        self.tours = json.loads(files["tours.json"])["tours"] if "tours.json" in files else []

    @property
    def articles(self) -> dict:
        return {Path(n).stem: self.files[n].decode("utf-8") for n in self.files if n.endswith(".md")}

    @property
    def type(self) -> str:
        return self.info["type"]

    @property
    def meter(self) -> str:
        return kinds.meter_of(self.info)

    def intervals(self) -> list:
        """Service items with one `interval_use`, in km or engine hours, whichever this vehicle is metered in."""
        key = "interval_hours" if self.meter == "hours" else "interval_km"
        return [{**{k: v for k, v in i.items() if k not in ("interval_km", "interval_hours")}, "interval_use": i.get(key)}
                for i in self.schedule["items"]]

    @property
    def electric(self) -> bool:
        return self.info.get("fuel") == "electric"

    @property
    def has_model(self) -> bool:
        return "model.glb" in self.files

    def summary(self) -> dict:
        return summarise(self.info, self.source)


def summarise(info: dict, source: str) -> dict:
    eng, dr, bat = info.get("engine") or {}, info.get("drivetrain") or {}, info.get("battery") or {}
    return {"id": info["id"], "type": info["type"], "meter": kinds.meter_of(info),
            "shape": kinds.kind(info["type"])["shape"], "version": info["version"], "name": info["name"], "make": info["make"], "model": info["model"],
            "generation": info.get("generation", ""), "years": info.get("years") or {}, "fuel": info.get("fuel"),
            "body": (info.get("body") or {}).get("style"), "drive": dr.get("drive"),
            "engine": describe_engine(info), "power_kw": eng.get("power_kw") or dr.get("power_kw"),
            "battery_kwh": bat.get("capacity_kwh"), "markets": info.get("markets") or [], "status": info.get("status"),
            "source": source}


def describe_engine(info: dict) -> str:
    if info.get("fuel") == "electric":
        kwh = (info.get("battery") or {}).get("capacity_kwh")
        return f"Electric, {kwh:g} kWh" if kwh else "Electric"
    e = info.get("engine") or {}
    if e.get("description"):
        return e["description"]
    bits = []
    if e.get("displacement_cc"):
        small = kinds.kind(info.get("type"))["shape"] != "car" and e["displacement_cc"] < 1600
        bits.append(f"{e['displacement_cc']:g} cc" if small else f"{e['displacement_cc'] / 1000:.1f} L")
    if e.get("cylinders"):
        bits.append(f"{e['cylinders']}-cylinder")
    if e.get("aspiration") in ("turbo", "supercharged"):
        bits.append(e["aspiration"])
    bits.append(info.get("fuel") or "")
    return " ".join(b for b in bits if b)


def is_template(pack_id: str) -> bool:
    return pack_id.split("/")[1:2] == ["template"]


def version_key(version: str) -> tuple:
    m = VERSION_RE.match(version or "")
    return tuple(map(int, m.groups())) if m else (0, 0, 0)


def check_id(pack_id: str) -> str:
    pack_id = str(pack_id or "").strip().lower().strip("/")
    if not ID_RE.match(pack_id):
        raise PackError(f"'{pack_id}' is not a vehicle id. Ids look like type/make/model-generation, e.g. car/bmw/3-series-f30-318i-lci.")
    return pack_id


# ============================================================ where packs live

class Library:
    """Bundled packs (vehicles/ in this project) plus the owner's own, kept with their data.

    Locally the owner's packs are plain folders in <data>/vehicles/<type>/<make>/<slug>/, so they can be edited
    with any text editor. When the garage is hosted they are zip files in the blob store.
    """

    _bundled_cache: dict = {}
    _local_cache: dict = {}

    def __init__(self, data: Path, blobs, kv, bundled: Path | None = None):
        self.data = Path(data)
        self.blobs, self.kv = blobs, kv
        self.bundled_root = Path(bundled) if bundled else BUNDLED

    # ---- bundled
    def _bundled_ids(self) -> list:
        root = self.bundled_root
        if not root.is_dir():
            return []
        return sorted(p.parent.relative_to(root).as_posix() for p in root.glob("*/*/*/vehicle.json"))

    def _bundled(self, pack_id: str):
        folder = self.bundled_root / pack_id
        if not (folder / "vehicle.json").is_file():
            return None
        stamp = _stamp(folder)
        hit = self._bundled_cache.get(str(folder))
        if hit and hit[0] == stamp:
            return hit[1]
        files = read_folder(folder)
        require_valid(files, pack_id)
        pack = Pack(files, "bundled", folder)
        self._bundled_cache[str(folder)] = (stamp, pack)
        return pack

    # ---- the owner's own
    @property
    def hosted(self) -> bool:
        return bool(self.blobs.hosted)

    def folder(self, pack_id: str) -> Path:
        return self.data / "vehicles" / check_id(pack_id)

    def _blob_key(self, pack_id: str) -> str:
        return f"vehicles/{check_id(pack_id).replace('/', '--')}.zip"

    def _registry(self) -> dict:
        raw = self.kv.get("packs")
        return json.loads(raw) if raw else {}

    def _mark(self, pack_id: str, row: dict | None) -> None:
        with self.kv.lock("packs"):
            reg = self._registry()
            if row is None:
                reg.pop(pack_id, None)
            else:
                reg[pack_id] = row
            self.kv.set("packs", json.dumps(reg, indent=2) + "\n")

    def _local(self, pack_id: str):
        row = self._registry().get(pack_id)
        if not row:
            return None
        if self.hosted:
            key, stamp = self._blob_key(pack_id), row.get("sha256")
            hit = self._local_cache.get(key)
            if hit and hit[0] == stamp:
                return hit[1]
            data = self.blobs.get(key)
            if data is None:
                return None
            files, folder = read_zip(data), None
        else:
            folder = self.folder(pack_id)
            if not (folder / "vehicle.json").is_file():
                return None
            key, stamp = str(folder), _stamp(folder)
            hit = self._local_cache.get(key)
            if hit and hit[0] == stamp:
                return hit[1]
            files = read_folder(folder)
        require_valid(files, pack_id)      # the folder can be edited by hand, so check it every time it changes
        pack = Pack(files, row.get("source", "installed"), folder)
        self._local_cache[key] = (stamp, pack)
        return pack

    def save(self, files: dict, source: str, origin: str = "") -> Pack:
        """Validate and keep a pack with the owner's data."""
        require_valid(files)
        info = json.loads(files["vehicle.json"])
        pack_id = check_id(info["id"])
        if info.get("status") == "template" or is_template(pack_id):
            raise PackError("Templates can't be installed as a vehicle. Create a vehicle from one instead.")
        data = write_zip(files)
        if self.hosted:
            self.blobs.put(self._blob_key(pack_id), data, "application/zip")
        else:
            write_folder(files, self.folder(pack_id))
        self._mark(pack_id, {"source": source, "version": info["version"], "sha256": checksum(data), "origin": origin,
                             "added": dt.date.today().isoformat(), "summary": summarise(info, source)})
        return self.get(pack_id, source="local")

    def remove(self, pack_id: str) -> None:
        pack_id = check_id(pack_id)
        if pack_id not in self._registry():
            raise PackError(f"{pack_id} is not one of your own packs.")
        if self.hosted:
            self.blobs.delete(self._blob_key(pack_id))
        else:
            folder = self.folder(pack_id)
            if folder.is_dir() and not folder.is_symlink():
                shutil.rmtree(folder)
        self._mark(pack_id, None)

    # ---- both
    def get(self, pack_id: str, source: str | None = None) -> Pack:
        """`source`: 'local' (the owner's copy), 'bundled', or None for the owner's copy first."""
        pack_id = check_id(pack_id)
        pack = None
        if source != "bundled":
            pack = self._local(pack_id)
        if pack is None and source != "local":
            pack = self._bundled(pack_id)
        if pack is None:
            raise PackError(f"No vehicle pack '{pack_id}' here.")
        return pack

    def origin(self, pack_id: str) -> dict:
        return self._registry().get(pack_id) or {}

    def local_ids(self) -> list:
        return sorted(self._registry())

    def list(self, templates: bool = False) -> list:
        """Summaries of every pack at hand. A broken one is listed with its error instead of hiding it."""
        rows = []
        for pack_id in self.local_ids() if not templates else []:
            try:
                rows.append(self.get(pack_id, "local").summary())
            except PackError as exc:
                rows.append({"id": pack_id, "name": pack_id, "source": self.origin(pack_id).get("source"), "error": str(exc)})
        for pack_id in self._bundled_ids():
            if is_template(pack_id) != templates:
                continue
            try:
                rows.append(self.get(pack_id, "bundled").summary())
            except PackError as exc:
                rows.append({"id": pack_id, "name": pack_id, "source": "bundled", "error": str(exc)})
        return rows


def _stamp(folder: Path) -> tuple:
    out = []
    for p in sorted(folder.rglob("*")):
        info = os.lstat(p)
        out.append((p.name, info.st_mtime_ns, info.st_size, info.st_mode))
    return tuple(out)


def search(rows: list, text: str = "", type: str = "", make: str = "", model: str = "", year=None, engine: str = "", fuel: str = "") -> list:
    words = re.findall(r"[a-z0-9.]+", (text or "").lower())
    out = []
    for r in rows:
        if r.get("error"):
            continue
        hay = " ".join(str(r.get(k) or "") for k in ("id", "type", "name", "make", "model", "generation", "engine", "fuel", "body")).lower()
        y = r.get("years") or {}
        years = range(y.get("from") or 0, (y.get("to") or 2100) + 1)
        if any(w not in hay and not (w.isdigit() and len(w) == 4 and int(w) in years) for w in words):
            continue
        if type and type.lower() != r.get("type"):
            continue
        if make and make.lower() not in r["make"].lower():
            continue
        if model and model.lower() not in f"{r['model']} {r.get('generation', '')} {r['name']}".lower():
            continue
        if engine and engine.lower() not in (r.get("engine") or "").lower():
            continue
        if fuel and fuel.lower() != r.get("fuel"):
            continue
        if year and int(year) not in years:
            continue
        out.append(r)
    return out
