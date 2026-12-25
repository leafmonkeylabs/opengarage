"""Kinds of vehicle. Everything that depends on the type is looked up here.

A type is only a word: one that is not in the table still works, with a plain parts list and no 3D view.
To add a type, add a row. `shape` names the 3D builder in the web app ("car", "motorcycle" or None).
"""
from __future__ import annotations

import re

TYPE_RE = re.compile(r"^[a-z][a-z0-9-]{1,29}$")

CAR_BODIES = ["sedan", "hatch", "wagon", "suv", "coupe", "mpv", "pickup", "van"]
BIKE_BODIES = ["naked", "sport", "touring", "adventure", "cruiser", "off-road", "commuter", "scooter"]

KINDS = {
    "car": {"label": "Car", "shape": "car", "meter": "distance", "bodies": CAR_BODIES[:6]},
    "motorcycle": {"label": "Motorcycle", "shape": "motorcycle", "meter": "distance", "bodies": BIKE_BODIES[:7]},
    "scooter": {"label": "Scooter", "shape": "motorcycle", "meter": "distance", "bodies": ["scooter"]},
    "van": {"label": "Van", "shape": "car", "meter": "distance", "bodies": ["van", "mpv"]},
    "pickup": {"label": "Pickup", "shape": "car", "meter": "distance", "bodies": ["pickup"]},
    "three-wheeler": {"label": "Three-wheeler", "shape": None, "meter": "distance", "bodies": []},
    "truck": {"label": "Truck", "shape": None, "meter": "distance", "bodies": []},
    "boat": {"label": "Boat", "shape": None, "meter": "hours", "bodies": []},
    "tractor": {"label": "Tractor", "shape": None, "meter": "hours", "bodies": []},
    "other": {"label": "Something else", "shape": None, "meter": "distance", "bodies": []},
}

METERS = ["distance", "hours"]
SHAPE_BODIES = {"car": CAR_BODIES, "motorcycle": BIKE_BODIES}


def kind(vtype) -> dict:
    """The row for a type. An unknown one gets sensible defaults instead of an error."""
    vtype = str(vtype or "")
    row = KINDS.get(vtype) or {"label": vtype.replace("-", " ").capitalize() or "Vehicle", "shape": None,
                               "meter": "distance", "bodies": []}
    return {"id": vtype, "known": vtype in KINDS, **row}


def listing() -> list:
    return [kind(k) for k in KINDS]


def meter_of(info: dict) -> str:
    """'distance' or 'hours': the pack's own choice, else the usual one for the type."""
    return info.get("meter") if info.get("meter") in METERS else kind(info.get("type"))["meter"]
