"""What a set of parts does to a vehicle, compared with the standard one.

Everything is relative: the standard vehicle is 100 on every scale. That works for a scooter and a van alike, and it
never puts a made-up figure next to a real one. Real figures (power, weight, 0-100 km/h, top speed) are shown only where
the standard one is known, from the pack or from the owner (`mod standard`).

It is a small sum, not a test: power pushes, grip limits, air holds back. web/js/perf.js is the same sum, so that the
page can answer at once. Change both together; a test compares them.

A part's `perf` says what it changes:
  power_kw, torque_nm   more (or less) than the standard vehicle: the maker's or a tester's figure, never a guess
  weight_kg             negative is lighter
  grip, brake, fade     percent better in corners, in one hard stop, and in repeated hard stops
  traction              percent more push the driven wheels can put down when pulling away
  basis                 maker, seller, test or estimate: where those numbers come from
  note                  one line for the owner
"""
from __future__ import annotations

from .store import GarageError, check_number

KW_PER_HP = 0.73549875            # metric horsepower (PS)
NUMBERS = {"power_kw": (-2000, 2000), "torque_nm": (-10000, 10000), "weight_kg": (-5000, 5000), "grip": (-50, 50),
           "brake": (-50, 50), "fade": (-50, 300), "traction": (-50, 50)}
BASIS = ["maker", "seller", "test", "estimate"]
STANDARD = {"power_kw": (0.1, 5000), "torque_nm": (0.1, 50000), "weight_kg": (10, 100000), "zero_to_100": (1, 120),
            "top_speed": (5, 600)}
SCALES = ["acceleration", "speed", "handling", "braking", "stamina"]


def check(value) -> dict | None:
    """A part's perf, checked, or None for an empty one."""
    if value in (None, "", {}):
        return None
    if not isinstance(value, dict):
        raise GarageError('perf must be a JSON object, e.g. {"power_kw": 12, "torque_nm": 30, "basis": "maker"}.')
    value, out = dict(value), {}
    if value.get("power_hp") not in (None, ""):
        if value.get("power_kw") not in (None, ""):
            raise GarageError("perf: give power_kw or power_hp, not both.")
        value["power_kw"] = round(check_number(value["power_hp"], "perf: power_hp", -2700, 2700) * KW_PER_HP, 1)
    value.pop("power_hp", None)
    for key, v in value.items():
        if v is None or v == "":
            continue
        if key in NUMBERS:
            v = check_number(v, f"perf: {key}", *NUMBERS[key])
        elif key == "basis":
            if v not in BASIS:
                raise GarageError(f"perf: basis must be one of {', '.join(BASIS)}.")
        elif key == "note":
            v = str(v).strip()[:240]
        else:
            raise GarageError(f"perf does not take '{key}'. It takes: {', '.join([*NUMBERS, 'power_hp', 'basis', 'note'])}.")
        out[key] = v
    if any(k in out for k in NUMBERS) and "basis" not in out:
        raise GarageError("perf needs a basis: maker, seller, test or estimate.")
    return out or None


def _time(kw, mass, drive, push, target):
    """Seconds to reach `target` metres a second, at most 60."""
    drag, roll, limit = 0.6 * drive["cda"], 0.012 * mass * 9.81, drive["share"] * push * mass * 9.81
    v = t = 0.0
    while v < target and t < 60:
        force = min(limit, kw * 750 / max(v, 1.0))
        v += (force - drag * v * v - roll) / (mass * 1.05) * 0.01
        t += 0.01
        if v <= 0:
            return 60.0
    return t


def drive_of(shape, driven=None) -> dict:
    """Air drag area (m2) and how much of the weight times grip can push: usual values for the kind of vehicle."""
    if shape == "motorcycle":
        return {"cda": 0.45, "share": 0.85}
    if shape == "car":
        return {"cda": 0.68, "share": 0.95 if driven == "awd" else 0.55}
    return {"cda": 2.0, "share": 0.5}


def estimate(st: dict, parts: list) -> dict:
    """The figures with these parts. `st` is the standard vehicle (see mods.standard); [] gives the standard one back.
    A figure or scale that can't be worked out is None."""
    p = [x.get("perf") or {} for x in parts]
    total = lambda k: sum(q.get(k, 0) for q in p)  # noqa: E731
    kw0, nm0, kg0 = st.get("power_kw"), st.get("torque_nm"), st.get("weight_kg")
    kw = max(0.1, kw0 + total("power_kw")) if kw0 else None
    nm = max(0.1, nm0 + total("torque_nm")) if nm0 else None
    kg = max(10, kg0 + total("weight_kg")) if kg0 else None
    out = {"power_kw": kw and round(kw, 1), "torque_nm": nm and round(nm), "weight_kg": kg and round(kg),
           "kw_per_tonne": round(kw / kg * 1000, 1) if kw and kg else None, "zero_to_100": None, "top_speed": None}
    scale = dict.fromkeys(SCALES)
    if st.get("moves"):
        if kw and kg:
            pull = kw0 * ((kw / kw0) * (nm / nm0 if nm0 else kw / kw0)) ** 0.5      # half peak power, half torque
            target = 100 / 3.6
            t0 = _time(kw0, kg0 + 75, st, 1, target)
            if t0 >= 60:                                                               # too slow for 100 km/h: compare to 40
                target = 40 / 3.6
                t0 = _time(kw0, kg0 + 75, st, 1, target)
            scale["acceleration"] = 100 * t0 / _time(pull, kg + 75, st, 1 + total("traction") / 100, target)
        elif not any(total(k) for k in ("power_kw", "torque_nm", "weight_kg", "traction")):
            scale["acceleration"] = 100
        if kw:
            scale["speed"] = 100 * (kw / kw0) ** (1 / 3)
        elif not total("power_kw"):
            scale["speed"] = 100
        scale["handling"] = 100 * (1 + total("grip") / 100) * ((kg0 / kg) ** 0.1 if kg else 1)
        scale["braking"] = 100 + total("brake")
        scale["stamina"] = 100 + total("fade")
        if st.get("zero_to_100") and scale["acceleration"]:
            out["zero_to_100"] = round(st["zero_to_100"] * 100 / scale["acceleration"], 1)
        if st.get("top_speed") and scale["speed"]:
            out["top_speed"] = round(st["top_speed"] * scale["speed"] / 100)
    known = [v for v in scale.values() if v is not None]
    out["scales"] = {k: None if v is None else round(v) for k, v in scale.items()}
    out["rating"] = round(sum(known) / len(known)) if known else None
    return out
