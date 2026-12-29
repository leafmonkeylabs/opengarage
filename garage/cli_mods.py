"""`mod …` and `build …`: parts to try on the vehicle, and saved sets of them."""
from __future__ import annotations

import json

from . import brand, cli, mods, perf, store, units
from .cli import col, out, own_path, table, wrap

CLI = brand.CLI
FIT_TEXT = {"confirmed": "fits", "likely": "likely fits", "check": "check fit", "no": "does not fit"}
FIGURES = [("power_kw", "Power", "kW"), ("torque_nm", "Torque", "Nm"), ("weight_kg", "Weight", "kg"),
           ("kw_per_tonne", "Power to weight", "kW/t"), ("zero_to_100", "0-100 km/h", "s"), ("top_speed", "Top speed", "km/h")]
SCALES = {"acceleration": "Acceleration", "speed": "Speed", "handling": "Handling", "braking": "Braking", "stamina": "Repeated stops"}
TEXT = ("brand", "part_number", "price", "currency", "url", "supplier", "fit", "fit_note", "notes")
DATA = ("specs", "look", "perf")


def _money(m):
    if m.get("source") == "sample":
        return ""
    return f"{units.currency_prefix(m['currency'])}{m['price']:,.2f}" if m.get("price") is not None else col("no price", "dim")


def _total(t):
    bits = [f"{units.currency_prefix(c)}{v:,.2f}" for c, v in sorted(t["by_currency"].items())]
    if t["unpriced"]:
        bits.append(f"{t['unpriced']} without a price")
    return " + ".join(bits) or "nothing priced"


def _text_arg(text):
    """Inline JSON, or @file."""
    return own_path(text[1:]).read_text(encoding="utf-8") if text and text.startswith("@") else text


def inline_files(argv: list) -> list:
    """`--look @file` with the file's text in its place, for a command that is sent to a hosted garage."""
    done, flags = [], tuple(f"--{k}" for k in DATA)
    for a in argv:
        flag, sep, value = a.partition("=")
        if done and done[-1] in flags and a.startswith("@"):
            a = _text_arg(a)
        elif sep and flag in flags and value.startswith("@"):
            a = f"{flag}={_text_arg(value)}"
        done.append(a)
    return done


def _pairs(values):
    found = {}
    for raw in values or []:
        slot, sep, value = raw.partition("=")
        if not sep:
            raise store.GarageError(f"--colour looks like SLOT=#RRGGBB, e.g. wheels=#101114:satin (got '{raw}').")
        found[slot] = value
    return found


def _show_mod(m):
    print(f"{col(m['id'], 'bold')}  {m['brand']} {m['name']}".rstrip() + f"  [{m['slot']}]  {_money(m)}")
    if m["source"] == "sample":
        print("  A plain shape or colour to try, not a product.")
    for label, key in (("part number", "part_number"), ("sold by", "supplier"), ("page", "url")):
        if m.get(key):
            print(f"  {label}: {m[key]}")
    if m.get("fit"):
        print(f"  fit: {FIT_TEXT[m['fit']]}" + (f". {m['fit_note']}" if m.get("fit_note") else ""))
    if m.get("specs"):
        print("  " + ", ".join(f"{k.replace('_', ' ')} {v}" for k, v in m["specs"].items()))
    if m.get("perf"):
        bits = [f"{k.replace('_', ' ')} {m['perf'][k]:+g}" for k in perf.NUMBERS if k in m["perf"]]
        print(f"  changes: {', '.join(bits) or 'nothing counted'}" + (f" ({m['perf']['basis']})" if m["perf"].get("basis") else "")
              + (f". {m['perf']['note']}" if m["perf"].get("note") else ""))
    if m.get("notes"):
        wrap(m["notes"])
    print("  3D look: " + (json.dumps(m["look"])[:600] if m.get("look") else f"none yet (see `{CLI} mod guide`)"))


def _standard(args):
    fields = {k: getattr(args, k) for k in perf.STANDARD}
    if fields["top_speed"]:
        fields["top_speed"] = cli.UNITS.to_base(store.check_number(fields["top_speed"], "top speed", 1, 1000))
    if any(v is not None for v in fields.values()):
        with store.edit() as db:
            st = mods.set_standard(db, fields)
    else:
        st = mods.standard(store.load())
    res = {k: st[k] for k in perf.STANDARD}
    out(args, res, lambda: [print(f"  {name}: {_figure(k, res[k], unit)}") for k, name, unit in FIGURES if k in res])


def _figure(key, value, unit):
    if value is None:
        return "not known"
    if key == "top_speed":
        value, unit = round(cli.UNITS.from_base(value)), f"{'mph' if cli.UNITS.distance == 'mi' else 'km/h'}"
    return f"{value:g} {unit}"


def cmd_mod(args):
    a = args.action
    if a == "standard":
        return _standard(args)
    if a == "guide":
        text = mods.guide(store.load())
        return out(args, {"guide": text}, lambda: print(text))
    if a == "slots":
        rows = list(mods.slots(store.load()).values())
        return out(args, rows, lambda: table([[s["id"], s["name"], "yes" if s["colours"] else ""] for s in rows], ["slot", "name", "recolour"]))
    if a in (None, "list"):
        db = store.load()
        slot = mods.check_slot(db, args.slot) if args.slot else None
        rows = [m for m in mods.all_mods(db) if (not slot or m["slot"] == slot) and (not args.own or m["source"] == "own")]
        on = set(db["fitted"]["mods"].values())
        slim = [{k: v for k, v in m.items() if k != "look"} | {"has_look": bool(m.get("look")), "fitted": m["id"] in on} for m in rows]
        return out(args, slim, lambda: table(
            [[m["id"], m["slot"], f"{m['brand']} {m['name']}".strip()[:52], _money(m), FIT_TEXT.get(m["fit"], ""),
              "fitted" if m["id"] in on else ""] for m in rows], ["id", "slot", "part", "price", "fit", ""]))
    if a == "show":
        m = mods.get(store.load(), args.id)
        return out(args, m, lambda: _show_mod(m))
    if a in ("add", "update"):
        fields = {"name": args.name, "slot": args.slot, **{k: getattr(args, k) for k in TEXT},
                  **{k: _text_arg(getattr(args, k)) for k in DATA}}
        with store.edit() as db:
            m = mods.add_mod(db, fields) if a == "add" else mods.update_mod(db, args.id, fields)
        return out(args, m, lambda: print(f"{'Added' if a == 'add' else 'Updated'} {m['id']}: {m['name']} [{m['slot']}]"))
    if a == "fit":
        with store.edit() as db:
            m = mods.get(db, args.id)
            res = mods.set_fitted(db, m["slot"], m["id"], args.colour)
        return out(args, res, lambda: print(f"{m['id']} is recorded as fitted ({m['slot']})."))
    if a == "unfit":
        with store.edit() as db:
            res = mods.set_fitted(db, args.slot)
        return out(args, res, lambda: print(f"{args.slot} is back to standard."))
    with store.edit() as db:                                         # rm
        m = store.delete(db, mods.own(db, args.id)["id"])
    return out(args, m, lambda: print(f"Removed {m['id']} ({m['name']})."))


def _print_stats(s):
    a, b = s["standard"], s["build"]
    rows = [[name, _figure(k, a[k], u), _figure(k, b[k], u)] for k, name, u in FIGURES if a[k] is not None]
    rows += [[name, "100", "not known" if b["scales"][k] is None else str(b["scales"][k])] for k, name in SCALES.items() if a["scales"][k] is not None]
    if rows:
        table(rows, ["", "standard", "with these parts"])
        print("  Estimates. The scales compare with the standard vehicle, which is 100.")
    if s["missing"]:
        print(f"  Not known for the standard vehicle: {', '.join(k.replace('_', ' ') for k in s['missing'])}. Add them with `{CLI} mod standard`.")


def _is_build(ref):
    return bool(ref) and ref.upper().startswith("BLD-")


def cmd_build(args):
    a = args.action
    if a in (None, "list"):
        db = store.load()
        rows = [dict(b, total=mods.totals(db, b["mods"])) for b in db["builds"]]
        return out(args, rows, lambda: table([[b["id"], b["name"], str(len(b["mods"])), _total(b["total"])] for b in rows],
                                             ["id", "name", "parts", "cost"]))
    if a in ("stats", "display"):
        loose = [x for x in args.ids if not _is_build(x)]
        build = args.ids[0] if args.ids and _is_build(args.ids[0]) else None
        if build and len(args.ids) > 1 or len(loose) < len(args.ids) and not build:
            raise store.GarageError("Give one build, or part ids, not both.")
    if a == "stats":
        db = store.load()
        chosen = store.find(db, "builds", build)["mods"] if build else mods.check_set(db, loose) or db["fitted"]["mods"]
        s = mods.stats(db, chosen)
        return out(args, dict(s, mods=chosen), lambda: _print_stats(s))
    if a == "display":
        with store.edit() as db:
            v = mods.show(db, build, loose, _pairs(args.colour), args.slot, args.note)
        return out(args, v, lambda: print(f"The dashboard is showing {v['build'] or ', '.join(v['mods'].values()) or 'the standard vehicle'}."))
    if a == "rm":
        with store.edit() as db:
            b = store.delete(db, store.find(db, "builds", args.id)["id"])
        return out(args, b, lambda: print(f"Removed {b['id']} ({b['name']})."))

    if a == "show":
        db = store.load()
        b = store.find(db, "builds", args.id)
    else:
        with store.edit() as db:
            if a == "add":
                b = mods.add_build(db, args.name, args.mods, _pairs(args.colour), args.notes)
            else:
                b = mods.update_build(db, args.id, {"name": args.name, "notes": args.notes, "set": args.mods,
                                                    "recolour": _pairs(args.colour), "clear": args.clear})
    total, stats = mods.totals(db, b["mods"]), mods.stats(db, b["mods"])

    def human():
        if a != "show":
            print("Saved." if a == "add" else "Updated.")
        print(f"{col(b['id'], 'bold')}  {b['name']}" + (f"  {b['notes']}" if b["notes"] else ""))
        rows = []
        for slot in dict.fromkeys([*mods.slots(db), *b["mods"], *b["colours"]]):
            m, c = mods.find(db, b["mods"].get(slot)), b["colours"].get(slot)
            if m or c:
                rows.append([slot, m["id"] if m else "", f"{m['brand']} {m['name']}".strip()[:48] if m else "own colour",
                             " ".join(c.values()) if c else "", _money(m) if m else "", FIT_TEXT.get(m["fit"], "") if m else ""])
        table(rows, ["slot", "id", "part", "colour", "price", "fit"])
        print(f"  Parts: {_total(total)}. Prices as listed, before delivery, duty and fitting.")
        _print_stats(stats)
    return out(args, dict(b, total=total, stats=stats), human)


def register(sub):
    s = sub.add_parser("mod", help="modifications: parts to try on the vehicle")
    s.set_defaults(fn=cmd_mod, action=None, slot=None, own=False)
    ss = s.add_subparsers(dest="action")
    a = ss.add_parser("list"); a.add_argument("--slot"); a.add_argument("--own", action="store_true", help="only parts you added")
    ss.add_parser("slots", help="what can be changed on this vehicle")
    ss.add_parser("guide", help="how to add a part and draw it in 3D (for assistants)")
    a = ss.add_parser("show"); a.add_argument("id")
    for name in ("add", "update"):
        a = ss.add_parser(name)
        if name == "add":
            a.add_argument("name"); a.add_argument("--slot", required=True)
        else:
            a.add_argument("id"); a.add_argument("--name"); a.add_argument("--slot")
        for key in TEXT:
            a.add_argument("--" + key.replace("_", "-"), choices=mods.FITS if key == "fit" else None)
        a.add_argument("--specs", help="JSON or @file")
        a.add_argument("--look", help=f"how to draw it: JSON or @file (see `{CLI} mod guide`); 'none' clears it")
        a.add_argument("--perf", help="what it changes: JSON or @file, e.g. '{\"power_kw\": 12, \"basis\": \"maker\"}'; 'none' clears it")
    a = ss.add_parser("rm"); a.add_argument("id")
    a = ss.add_parser("fit", help="record a part as really on the vehicle"); a.add_argument("id"); a.add_argument("--colour", help="#rrggbb or #rrggbb:finish")
    a = ss.add_parser("unfit", help="put a slot back to standard"); a.add_argument("slot")
    a = ss.add_parser("standard", help="figures of the standard vehicle, for the estimates (\"\" clears one)")
    for key in perf.STANDARD:
        a.add_argument("--" + key.replace("_", "-"), help={"zero_to_100": "seconds from 0 to 100 km/h", "top_speed": "in your own unit"}.get(key))

    s = sub.add_parser("build", help="saved sets of modifications")
    s.set_defaults(fn=cmd_build, action=None)
    ss = s.add_subparsers(dest="action")
    colour = dict(action="append", metavar="SLOT=#RRGGBB[:FINISH]")
    ss.add_parser("list")
    a = ss.add_parser("show"); a.add_argument("id")
    a = ss.add_parser("add"); a.add_argument("name"); a.add_argument("--mods", help="part ids, comma separated, one per slot")
    a.add_argument("--colour", **colour); a.add_argument("--notes")
    a = ss.add_parser("update"); a.add_argument("id"); a.add_argument("--name"); a.add_argument("--notes")
    a.add_argument("--mods", help="part ids to put in (others stay)"); a.add_argument("--clear", help="slots to empty, comma separated")
    a.add_argument("--colour", **colour)
    a = ss.add_parser("rm"); a.add_argument("id")
    a = ss.add_parser("stats", help="the estimate for a build, for loose parts, or for the vehicle as it is")
    a.add_argument("ids", nargs="*", metavar="id", help="one BLD-…, or part ids")
    a = ss.add_parser("display", help="show a build or loose parts on the open dashboard")
    a.add_argument("ids", nargs="*", metavar="id", help="one BLD-…, or part ids")
    a.add_argument("--colour", **colour); a.add_argument("--slot", help="slot to look at"); a.add_argument("--note")
