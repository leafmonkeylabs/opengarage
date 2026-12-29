"""What can be changed on each kind of vehicle (slots), and shapes to try on it (samples).

A build holds one part per slot. Which slots a vehicle has depends on its 3D shape, its type and what drives it:

  shapes   3D shapes the slot is for: "car", "motorcycle", or None for vehicles without a 3D view
  needs    "engine" (not on an electric vehicle), "turbo", or "wheels" (not on a boat)
  colours  True when the owner can pick a colour for it
  stock    what the slot is called when nothing is changed

Samples are plain shapes, so that the page has something to try on day one. They are not products: they have no
brand, price or claims, and must stay that way. Real parts are added by the owner or their assistant.
"""
from __future__ import annotations

CAR, BIKE, PLAIN = "car", "motorcycle", None
ANY = (CAR, BIKE, PLAIN)

GROUPS = {"looks": "Looks", "performance": "Performance"}


def _slot(sid, name, shapes, stock="Standard", group="looks", colours=False, needs=None, electric_name=None):
    return {"id": sid, "name": name, "group": group, "shapes": shapes, "stock": stock, "colours": colours, "needs": needs,
            "electric_name": electric_name}


SLOTS = [
    _slot("paint", "Paint", ANY, "Your colour", colours=True),
    _slot("wheels", "Wheels", ANY, "Standard wheels", colours=True, needs="wheels"),
    _slot("front_lip", "Front lip", (CAR,), "No lip", colours=True),
    _slot("grille", "Grille", (CAR,), "Standard grille", colours=True),
    _slot("headlights", "Headlights", (CAR, BIKE), "Standard light", colours=True),
    _slot("side_skirts", "Side skirts", (CAR,), "No skirts", colours=True),
    _slot("mirror_caps", "Mirror caps", (CAR,), "Body colour", colours=True),
    _slot("rear_spoiler", "Rear spoiler", (CAR,), "No spoiler", colours=True),
    _slot("rear_diffuser", "Rear diffuser", (CAR,), "Standard bumper", colours=True),
    _slot("screen", "Windscreen", (BIKE,), "Standard", colours=True),
    _slot("seat", "Seat", (BIKE, PLAIN), "Standard seat", colours=True),
    _slot("handlebar", "Handlebar", (BIKE,), "Standard bar", colours=True),
    _slot("guards", "Crash guards", (BIKE,), "No guards", colours=True),
    _slot("luggage", "Luggage", (BIKE,), "None", colours=True),
    _slot("exhaust", "Exhaust", ANY, "Standard exhaust", colours=True, needs="engine"),
    _slot("tail_lights", "Tail lights", (CAR, BIKE), "Standard light", colours=True),
    _slot("window_tint", "Window tint", (CAR,), "Standard glass"),
    _slot("roof", "Roof", (CAR,), "Body colour", colours=True),
    _slot("bonnet", "Bonnet", (CAR,), "Body colour", colours=True),
    _slot("extra", "Other", ANY, "Nothing added", colours=True),
    _slot("engine_tune", "Engine tune", ANY, "Standard software", "performance", electric_name="Motor software"),
    _slot("intake", "Air intake", ANY, "Standard intake", "performance", needs="engine"),
    _slot("turbo", "Turbo and intercooler", ANY, "Standard turbo", "performance", needs="turbo"),
    _slot("gearing", "Gearing", ANY, "Standard gearing", "performance"),
    _slot("suspension", "Suspension", ANY, "Standard ride height", "performance", needs="wheels"),
    _slot("brakes", "Brakes", ANY, "Standard brakes", "performance", colours=True, needs="wheels"),
    _slot("brake_pads", "Brake pads", ANY, "Standard pads", "performance", needs="wheels"),
    _slot("tyres", "Tyres", ANY, "Standard tyres", "performance", needs="wheels"),
    _slot("weight", "Weight", ANY, "Nothing removed", "performance"),
]


def _try(sid, slot, name, shapes, look, note=""):
    return {"id": f"try-{sid}", "slot": slot, "name": name, "shapes": shapes, "look": look, "notes": note}


def _wheel(**look):
    return {"generator": "wheel", **look}


LEGAL = "Check what is legal on the road where you live."
SAMPLES = [
    _try("white", "paint", "White", ANY, {"colour": "#eceeef", "finish": "gloss"}),
    _try("silver", "paint", "Silver", ANY, {"colour": "#b4b9bf", "finish": "metallic"}),
    _try("grey", "paint", "Dark grey", ANY, {"colour": "#4a4f56", "finish": "metallic"}),
    _try("black", "paint", "Black", ANY, {"colour": "#08090a", "finish": "gloss"}),
    _try("satin-black", "paint", "Satin black", ANY, {"colour": "#141517", "finish": "satin"}),
    _try("red", "paint", "Red", ANY, {"colour": "#a3121b", "finish": "gloss"}),
    _try("blue", "paint", "Blue", ANY, {"colour": "#174a9c", "finish": "metallic"}),
    _try("green", "paint", "Dark green", ANY, {"colour": "#12402b", "finish": "metallic"}),
    _try("yellow", "paint", "Yellow", ANY, {"colour": "#e6b400", "finish": "gloss"}),
    _try("matte-olive", "paint", "Matte olive", ANY, {"colour": "#565b45", "finish": "matte"}),

    _try("wheel-five", "wheels", "Five spokes", (CAR,), _wheel(style="single", spokes=5, spoke_hub=62, spoke_rim=46, concave=30, waist=0.12, colour="#8d9298", finish="metallic")),
    _try("wheel-twin", "wheels", "Five twin spokes", (CAR,), _wheel(style="twin", spokes=5, spread=24, spoke_hub=26, spoke_rim=20, concave=35, colour="#17181b", finish="satin", face="#c5c9cf")),
    _try("wheel-y", "wheels", "Y spokes", (CAR,), _wheel(style="y", spokes=7, spread=26, split=0.55, spoke_hub=30, spoke_rim=17, concave=40, colour="#1a1b1e", finish="gloss")),
    _try("wheel-mesh", "wheels", "Mesh", (CAR,), _wheel(style="mesh", spokes=10, spread=36, spoke_hub=16, spoke_rim=13, concave=22, colour="#b59a5b", finish="metallic", lip="#d4d7db")),
    _try("wheel-multi", "wheels", "Fifteen slim spokes", (CAR,), _wheel(style="single", spokes=15, spoke_hub=17, spoke_rim=14, concave=18, colour="#2b2d31", finish="satin")),
    _try("bike-wheel-five", "wheels", "Five spokes", (BIKE,), _wheel(style="single", spokes=5, spoke_hub=26, spoke_rim=18, concave=0, colour="#17181b", finish="satin")),
    _try("bike-wheel-y", "wheels", "Y spokes", (BIKE,), _wheel(style="y", spokes=5, spread=34, split=0.5, spoke_hub=22, spoke_rim=11, concave=0, colour="#b18a3c", finish="metallic")),
    _try("bike-wheel-ten", "wheels", "Ten slim spokes", (BIKE,), _wheel(style="single", spokes=10, spoke_hub=12, spoke_rim=9, concave=0, colour="#b0b5bb", finish="metallic")),

    _try("lip", "front_lip", "Slim lip", (CAR,), {"generator": "splitter", "reach": 26, "thickness": 9, "colour": "#0b0c0e", "finish": "satin"}),
    _try("lip-deep", "front_lip", "Deep splitter", (CAR,), {"generator": "splitter", "reach": 58, "thickness": 12, "lower": 14, "wings": 18, "colour": "#0b0c0e", "finish": "carbon"}),
    _try("skirts", "side_skirts", "Side blades", (CAR,), {"generator": "skirts", "reach": 26, "thickness": 9, "colour": "#0b0c0e", "finish": "satin"}),
    _try("skirts-wide", "side_skirts", "Wide blades with fins", (CAR,), {"generator": "skirts", "reach": 48, "thickness": 11, "lower": 10, "winglet": 70, "colour": "#0b0c0e", "finish": "carbon"}),
    _try("spoiler", "rear_spoiler", "Low lip", (CAR,), {"generator": "spoiler", "height": 18, "colour": "body"}),
    _try("spoiler-tall", "rear_spoiler", "Tall lip", (CAR,), {"generator": "spoiler", "height": 44, "depth": 110, "overhang": 22, "colour": "#0b0c0e", "finish": "carbon"}),
    _try("diffuser", "rear_diffuser", "Four fins", (CAR,), {"generator": "diffuser", "fins": 4, "colour": "#0b0c0e", "finish": "satin"}),
    _try("diffuser-six", "rear_diffuser", "Six deep fins", (CAR,), {"generator": "diffuser", "fins": 6, "fin_reach": 60, "colour": "#0b0c0e", "finish": "carbon"}),
    _try("tips-dual", "exhaust", "One tip each side", (CAR,), {"generator": "tips", "layout": "dual", "diameter": 95, "colour": "#d5d8dc", "finish": "chrome"}),
    _try("tips-quad", "exhaust", "Two tips each side", (CAR,), {"generator": "tips", "layout": "quad", "diameter": 85, "colour": "#1b1c1f", "finish": "gloss"}),
    _try("tint-light", "window_tint", "Light tint, 70%", (CAR,), {"vlt": 70}, LEGAL),
    _try("tint-mid", "window_tint", "Medium tint, 35%", (CAR,), {"vlt": 35}, LEGAL),
    _try("tint-dark", "window_tint", "Dark tint, 15%", (CAR,), {"vlt": 15}, LEGAL),
    _try("low-25", "suspension", "Lowered 25 mm", (CAR,), {"drop_front": 25, "drop_rear": 25}),
    _try("low-45", "suspension", "Lowered 45 mm", (CAR,), {"drop_front": 45, "drop_rear": 40}),
    _try("raised-40", "suspension", "Raised 40 mm", (CAR,), {"drop_front": -40, "drop_rear": -40}),

    _try("silencer", "exhaust", "Short silencer", (BIKE,), {"generator": "silencer", "length": 300, "diameter": 105, "colour": "#1a1b1d", "finish": "carbon"}),
    _try("silencer-long", "exhaust", "Long silencer", (BIKE,), {"generator": "silencer", "length": 440, "diameter": 115, "colour": "#b9bdc2", "finish": "machined"}),
    _try("screen", "screen", "Fly screen", (BIKE,), {"generator": "screen", "height": 190, "width": 280, "colour": "#1a1d21"}),
    _try("screen-tall", "screen", "Touring screen", (BIKE,), {"generator": "screen", "height": 430, "width": 400, "colour": "#8a98a6"}),
    _try("guards", "guards", "Engine bars", (BIKE,), {"generator": "guards", "diameter": 25, "colour": "#17181a", "finish": "satin"}),
    _try("top-box", "luggage", "Top box", (BIKE,), {"generator": "luggage", "layout": "top", "colour": "#17181a", "finish": "plastic"}),
    _try("side-cases", "luggage", "Side cases and top box", (BIKE,), {"generator": "luggage", "layout": "full", "colour": "#a9adb2", "finish": "machined"}),
]
