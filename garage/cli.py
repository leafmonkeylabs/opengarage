"""The garage's command line. Same data and rules as the dashboard."""
from __future__ import annotations

import argparse
import json
import os
import sys
import textwrap
from pathlib import Path

from . import brand, fleet, kb, packs, store, units

CLI = brand.CLI

USE_COLOUR = sys.stdout.isatty()
C = {"red": "31", "green": "32", "yellow": "33", "blue": "34", "orange": "38;5;208",
     "dim": "2", "bold": "1"}
STATUS_COLOUR = {"critical": "red", "attention": "orange", "advisory": "yellow", "ok": "green",
                 "high": "red", "medium": "orange", "low": "yellow",
                 "overdue": "red", "soon": "yellow", "unknown": "dim", "condition": "dim",
                 "done": "dim", "fixed": "green", "wontfix": "dim", "open": "orange",
                 "monitoring": "yellow"}


def col(text, name):
    if not USE_COLOUR or not name:
        return str(text)
    return f"\033[{C[name]}m{text}\033[0m"


def tag(value):
    return col(value, STATUS_COLOUR.get(value))


CURRENCY = ""                 # set from the garage's currency when a command runs
UNITS = units.Units()         # likewise: what the owner reads and types (stored values stay km and litres)


def money(value):
    return "—" if value in (None, "") else f"{CURRENCY}{value:,.2f}"


def use(value):
    """A meter reading or interval as the owner reads it: 12,000 km, 7,456 mi or 350 h."""
    return "—" if value is None else UNITS.use(value)


def reading_in(value, name="meter"):
    """A meter reading, distance or number of hours as typed, in stored units."""
    num = store.to_number(value, name)
    return None if num is None else round(UNITS.to_base(num))


def table(rows, headers):
    if not rows:
        print(col("  (none)", "dim"))
        return
    import re
    strip = lambda s: re.sub(r"\033\[[0-9;]*m", "", str(s))
    widths = [max(len(strip(r[i])) for r in rows + [headers]) for i in range(len(headers))]
    print("  " + "  ".join(col(h.ljust(w), "dim") for h, w in zip(headers, widths)))
    for r in rows:
        print("  " + "  ".join(str(c) + " " * (w - len(strip(c))) for c, w in zip(r, widths)))


def wrap(text, indent="    "):
    for para in str(text).split("\n"):
        print(textwrap.fill(para, width=96, initial_indent=indent, subsequent_indent=indent) if para.strip() else "")


def announce(to=None):
    """With several vehicles, say which one this was about (on stderr when the output is JSON)."""
    vid = store.used()
    if vid and (CAPTURED == "mcp" or fleet.several()):
        print(col(f"Vehicle: {fleet.label(vid, store.name_of(store.load(vid)))}", "dim"), file=to or sys.stdout)


def out(args, data, human):
    """Print JSON when --json was given, otherwise call the human printer."""
    announce(sys.stderr if args.json else None)
    if args.json:
        print(json.dumps(data, indent=2, ensure_ascii=False))
    else:
        human()


def part_name(pid):
    p = store.parts_by_id().get(pid)
    return p["name"] if p else (pid or "—")


def due_text(row):
    bits = []
    if row.get("use_left") is not None:
        bits.append(f"{use(abs(row['use_left']))} {'over' if row['use_left'] < 0 else 'left'}")
    if row.get("days_left") is not None:
        d = row["days_left"]
        bits.append(f"{abs(d)} days {'over' if d < 0 else 'left'}" if abs(d) < 120
                    else f"due {row['due_date']}")
    return ", ".join(bits) or "—"


# ------------------------------------------------------------------ status

def status_of_all(args):
    """Every vehicle in a few lines, for `status` when none is named."""
    data = fleet.overview()

    def human():
        for c in data["vehicles"]:
            issues = c["issues"]
            print(col(c["name"], "bold") + col(f"  {c['id']}  {c['title'] if c['title'] != c['name'] else ''}".rstrip(), "dim"))
            print(f"  {c['meter']['name']}: {c['meter']['text'] or 'not set'} · open issues: {issues['open']}"
                  + (f" ({col(str(issues['high']) + ' high', 'red')})" if issues["high"] else ""))
            for d in c["due"]:
                print(f"  {tag(d['state'])}  {d['title']}" + (f" ({d['when']})" if d["when"] else ""))
            if c["error"]:
                print(col(f"  ✗ {c['error']}", "red"))
            print()
        for t in data["costs"]:
            if t["total"]:
                print(f"Running costs in {t['currency'] or 'no set currency'}: {units.currency_prefix(t['currency'])}{t['total']:,.2f}"
                      + col(f"  {', '.join(t['vehicles'])}", "dim"))
        print(col(f"One vehicle in full: {CLI} status --vehicle ID", "dim"))
    out(args, data, human)


def cmd_status(args):
    if store.asked_for() is None and fleet.several():
        return status_of_all(args)
    if not fleet.ids(archived=True):
        if args.json:
            return print(json.dumps(fleet.overview(), indent=2, ensure_ascii=False))
        return print(f"No vehicle is set up yet. Run `{CLI} setup` to pick a vehicle pack or create your own.")
    db = store.load()
    snap = store.snapshot(db)

    def human():
        v = snap["vehicle"]
        name = v.get("nickname") or " ".join(str(x) for x in (v["year"], v["make"], v["model"], v["variant"]) if x)
        print(col(name, "bold") + col("  " + " · ".join(x for x in (v["chassis"], v["engine"]) if x), "dim"))
        ident = [f"Plate {v['rego']}" if v.get("rego") else None,
                 f"VIN {v['vin']}" if v.get("vin") else None,
                 v.get("colour") or None]
        ident = [i for i in ident if i]
        if ident:
            print("  " + " · ".join(ident))
        reading = snap["meter"]
        print(f"  {UNITS.meter_name}: {use(reading['value'])}" + (col(f"  (as of {reading['date']})", "dim") if reading["date"] else
              col(f"  — set it with `{CLI} reading <number>`", "dim")))
        s = snap["summary"]
        print()
        print(col("Open issues", "bold") + f"  {s['open_issues']}"
              + (f"  ({s['by_severity']['high']} high, {s['by_severity']['medium']} medium, "
                 f"{s['by_severity']['low']} low; est. {money(s['estimate_total'])})" if s["open_issues"] else ""))
        rows = [[i["id"], tag(i["severity"]), i["title"][:54], part_name(i["part"])[:32], i["found_date"]]
                for i in sorted(snap["issues"], key=lambda i: -store.SEVERITIES.index(i["severity"]))
                if i["status"] in ("open", "monitoring")]
        table(rows, ["id", "severity", "issue", "part", "found"])
        print()
        print(col("Service & reminders needing attention", "bold"))
        rows = [[r["id"], tag(r["state"]), r["name"], due_text(r)]
                for r in snap["schedule"] if r["state"] in ("overdue", "soon")]
        rows += [[r["id"], tag(r["state"]), r["title"], due_text(r)]
                 for r in snap["reminders"] if r["state"] in ("overdue", "soon")]
        table(rows, ["id", "state", "item", "due"])
        never = [r["name"] for r in snap["schedule"] if r["state"] == "unknown"]
        if never:
            print(col(f"  {len(never)} service items have no history yet — log past services so due dates "
                      f"can be worked out (`{CLI} schedule`).", "dim"))
        print()
        for st in snap["finance"]["loans"]:
            if st["loan"]["status"] != "active":
                continue
            loan, nxt = st["loan"], st["next"]
            line = (f"{loan['lender']} {loan.get('product') or ''}".strip() + f": {st['instalments_paid']}/"
                    f"{st['instalments_total']} paid, {money(st['remaining'])} to go")
            if nxt:
                line += f" · next {money(nxt['amount'] - nxt['paid'])} on {nxt['due']}"
            print(col("Finance", "bold") + "  " + line)
            if st["overdue_count"]:
                print(col(f"  ARREARS {money(st['arrears'])} ({st['overdue_count']} instalment(s)); "
                          f"see `{CLI} finance`", "red"))
            print()
        sp = snap["spend"]
        fs = snap["fuel_stats"]
        mine, before, fc = sp["mine"], sp["before"], sp["finance_costs"]
        print(col("Your running costs", "bold") + f"  {money(mine['total'])}"
              + (f" since {sp['since']}" if sp["since"] else "")
              + (f" (~{money(mine['per_month'])} a month)" if mine["per_month"] else "")
              + (f" · average {UNITS.economy(fs['avg_per_100'])}" if fs["avg_per_100"] else ""))
        if fc["total"]:
            print(f"  Finance costs (interest and charges, not capital): {money(fc['total'])}")
        if before["count"]:
            print(col(f"  Previous owner's recorded work: {money(before['total'])} across {before['count']} invoices "
                      f"({before['first'][:4]}-{before['last'][:4]}), only what the seller passed on", "dim"))
        print(col(f"  {len(snap['records'])} records · {len(snap['documents'])} documents · "
                  f"{len(snap['fuel'])} {'charges' if UNITS.electric else 'fuel fills'}", "dim"))

    out(args, snap, human)


# ------------------------------------------------------------------ vehicle

def cmd_details(args):
    if args.action == "set":
        fields = {}
        for pair in args.pairs:
            if "=" not in pair:
                raise store.GarageError(f"Use key=value (got '{pair}').")
            key, value = pair.split("=", 1)
            fields[key.strip()] = value.strip()
        unknown = [k for k in fields if k not in store.default_db()["vehicle"]]
        if unknown:
            raise store.GarageError(f"Unknown field(s): {', '.join(unknown)}. "
                                    f"Known: {', '.join(store.default_db()['vehicle'])}.")
        with store.edit() as db:
            v = store.set_vehicle(db, fields)
    else:
        v = store.load()["vehicle"]

    def human():
        for key, value in v.items():
            print(f"  {col(key.ljust(18), 'dim')} {value if value not in (None, '') else col('—', 'dim')}")
    out(args, v, human)


def cmd_odo(args):
    if args.value is None:
        reading = store.meter(store.load())
        return out(args, reading, lambda: print(f"{UNITS.meter_name}: {use(reading['value'])}"
                                            + (f" (as of {reading['date']})" if reading["date"] else "")))
    with store.edit() as db:
        res = store.set_reading(db, reading_in(args.value), args.date)
    out(args, res, lambda: print(f"{UNITS.meter_name} set to {use(res['value'])} on {res['date']}."))


# ------------------------------------------------------------------ issues

def show_issue(i, db):
    print(f"{col(i['id'], 'bold')}  {i['title']}")
    print(f"  severity {tag(i['severity'])} · status {tag(i['status'])} · part: {part_name(i['part'])}"
          + (f" ({i['part']})" if i["part"] else ""))
    print(f"  found {i['found_date']}" + (f" at {use(i['found_reading'])}" if i["found_reading"] is not None else "")
          + (f" · estimate {money(i['estimate'])}" if i["estimate"] else "")
          + (f" · source {i['source']}" if i["source"] else ""))
    if i["resolved_date"]:
        print(f"  resolved {i['resolved_date']}" + (f" by {i['resolved_by']}" if i["resolved_by"] else ""))
    if i["description"]:
        wrap(i["description"])
    for entry in i["log"]:
        wrap(f"{entry['date']}: {entry['text']}", "    · ")
    for doc_id in i.get("attachments", []):
        d = next((d for d in db["documents"] if d["id"] == doc_id), None)
        if d:
            print(f"    📎 {d['id']} {d['name']}  {store.document_path(db, d)}")


def cmd_issue(args):
    a = args.action
    if a == "add":
        with store.edit() as db:
            i = store.add_issue(db, args.title, part=args.part, severity=args.severity,
                                description=args.desc or "", found_date=args.date,
                                found_reading=reading_in(args.reading), estimate=args.est, source=args.source,
                                status="monitoring" if args.monitor else "open")
        return out(args, i, lambda: print(f"Added {i['id']}: {i['title']} [{tag(i['severity'])}]"
                                          + (f" on {part_name(i['part'])}" if i["part"] else "")))
    if a == "list":
        db = store.load()
        items = [i for i in db["issues"]
                 if (args.all or i["status"] in ("open", "monitoring"))
                 and (not args.part or i["part"] == args.part)]
        items.sort(key=lambda i: (i["status"] not in ("open", "monitoring"),
                                  -store.SEVERITIES.index(i["severity"]), i["found_date"]))
        return out(args, items, lambda: table(
            [[i["id"], tag(i["severity"]), tag(i["status"]), i["title"][:50],
              (i["part"] or "—"), i["found_date"], money(i["estimate"]) if i["estimate"] else ""]
             for i in items], ["id", "severity", "status", "issue", "part", "found", "est."]))
    if a == "show":
        db = store.load()
        i = store.find(db, "issues", args.id)
        return out(args, i, lambda: show_issue(i, db))
    with store.edit() as db:
        if a == "update":
            i = store.update_issue(db, args.id, {
                "title": args.title, "part": args.part, "severity": args.severity,
                "description": args.desc, "status": args.status, "estimate": args.est,
                "found_date": args.date, "found_reading": reading_in(args.reading)})
            msg = f"Updated {i['id']}."
        elif a == "note":
            i = store.note_issue(db, args.id, args.text, args.date)
            msg = f"Note added to {i['id']}."
        elif a == "resolve":
            i = store.resolve_issue(db, args.id, record=args.record, date=args.date,
                                    note=args.note, status="wontfix" if args.wontfix else "fixed")
            msg = f"{i['id']} marked {i['status']} on {i['resolved_date']}."
        elif a == "reopen":
            i = store.update_issue(db, args.id, {"status": "open"})
            msg = f"{i['id']} reopened."
        elif a == "rm":
            store.find(db, "issues", args.id)
            i = store.delete(db, args.id)
            msg = f"Deleted {i['id']}: {i['title']}."
    out(args, i, lambda: print(msg))


# ------------------------------------------------------------------ records

def show_record(r, db):
    print(f"{col(r['id'], 'bold')}  {r['title']}  {col('[' + r['type'] + ']', 'dim')}")
    print(f"  {r['date']}" + (f" · {use(r['reading'])}" if r["reading"] is not None else "")
          + (f" · {r['vendor']}" if r["vendor"] else "") + (f" · {money(r['cost'])}" if r["cost"] else ""))
    if r["items"]:
        print(f"  service items: {', '.join(r['items'])}")
    if r["parts"]:
        print(f"  parts: {', '.join(r['parts'])}")
    if r.get("resolves"):
        print(f"  resolved: {', '.join(r['resolves'])}")
    if r["description"]:
        wrap(r["description"])
    for doc_id in r.get("attachments", []):
        d = next((d for d in db["documents"] if d["id"] == doc_id), None)
        if d:
            print(f"    📎 {d['id']} {d['name']}  {store.document_path(db, d)}")


def cmd_record(args):
    a = args.action
    if a == "add":
        with store.edit() as db:
            r = store.add_record(db, args.title, type=args.type, date=args.date, reading=reading_in(args.reading),
                                 vendor=args.vendor or "", cost=args.cost,
                                 description=args.desc or "", parts=args.parts,
                                 items=args.items, resolves=args.resolves)
            docs = [store.add_document(db, None, src=own_path(p), link=r["id"], date=r["date"],
                                       category={"inspection": "inspection", "service": "service",
                                                 "registration": "registration",
                                                 "insurance": "insurance",
                                                 "purchase": "purchase"}.get(r["type"], "invoice"))
                    for p in (args.attach or [])]

        def human():
            print(f"Added {r['id']}: {r['title']} [{r['type']}] {r['date']}"
                  + (f" · {use(r['reading'])}" if r["reading"] is not None else "")
                  + (f" · {money(r['cost'])}" if r["cost"] else ""))
            for d in docs:
                print(f"  attached {d['id']} {d['name']}")
            if r.get("resolves"):
                print(f"  resolved {', '.join(r['resolves'])}")
        return out(args, {"record": r, "documents": docs}, human)
    if a == "list":
        db = store.load()
        items = [r for r in db["records"] if not args.type or r["type"] == args.type]
        items.sort(key=lambda r: r["date"], reverse=True)
        return out(args, items, lambda: table(
            [[r["id"], r["date"], r["type"], r["title"][:46], use(r["reading"]) if r["reading"] is not None else "—",
              r["vendor"][:22], money(r["cost"]) if r["cost"] else ""] for r in items],
            ["id", "date", "type", "title", "meter", "vendor", "cost"]))
    if a == "show":
        db = store.load()
        r = store.find(db, "records", args.id)
        return out(args, r, lambda: show_record(r, db))
    with store.edit() as db:
        if a == "update":
            r = store.update_record(db, args.id, {
                "title": args.title, "type": args.type, "date": args.date, "reading": reading_in(args.reading),
                "vendor": args.vendor, "cost": args.cost, "description": args.desc,
                "parts": args.parts, "items": args.items, "resolves": args.resolves,
                "owner_cost": args.owner_cost})
            for p in (args.attach or []):
                store.add_document(db, None, src=own_path(p), link=r["id"], date=r["date"], category="invoice")
            msg = f"Updated {r['id']}."
        elif a == "rm":
            store.find(db, "records", args.id)
            r = store.delete(db, args.id)
            msg = f"Deleted {r['id']}: {r['title']}."
    out(args, r, lambda: print(msg))


# ------------------------------------------------------------------ fuel

def cmd_fuel(args):
    a = args.action
    if a == "add":
        with store.edit() as db:
            f = store.add_fuel(db, UNITS.to_litres(store.to_number(args.amount, "amount")), reading_in(args.reading), cost=args.cost, date=args.date,
                               full=not args.partial, station=args.station or "", ron=args.ron,
                               notes=args.notes or "")
            stats = store.fuel_stats(db)
        point = next((p for p in stats["points"] if p["id"] == f["id"]), None)

        def human():
            print(f"Added {f['id']}: {UNITS.volume_text(f['litres'], 2)} at {use(f['reading'])} on {f['date']}"
                  + (f" · {money(f['cost'])}" if f["cost"] else ""))
            if point:
                print(f"  Since the last full one: {UNITS.economy(point['per_100'])} over {use(point['use'])} "
                      f"(average {UNITS.economy(stats['avg_per_100'])}).")
        return out(args, {"fill": f, "tank": point}, human)
    if a == "list":
        db = store.load()
        stats = store.fuel_stats(db)
        by_id = {p["id"]: p for p in stats["points"]}

        def human():
            table([[f["id"], f["date"], use(f["reading"]), UNITS.volume_text(f["litres"], 2),
                    money(f["cost"]) if f["cost"] else "", "full" if f["full"] else "partial",
                    UNITS.economy(by_id[f["id"]]["per_100"]) if f["id"] in by_id else "", f["station"][:20]]
                   for f in reversed(db["fuel"])],
                  ["id", "date", "meter", "amount", "cost", "fill", "economy", "station"])
            if stats["avg_per_100"]:
                print(f"\n  Average {UNITS.economy(stats['avg_per_100'])} over {use(stats['measured_use'])} · "
                      f"{UNITS.volume_text(stats['litres'])} · {money(stats['cost'])}")
        return out(args, {"fills": db["fuel"], "stats": stats}, human)
    with store.edit() as db:
        store.find(db, "fuel", args.id)
        f = store.delete(db, args.id)
    out(args, f, lambda: print(f"Deleted {f['id']}."))


# ------------------------------------------------------------------ reminders / schedule

def cmd_renewal(args):
    if args.action == "set":
        with store.edit() as db:
            r = store.set_renewal(db, args.kind, args.expires, provider=args.provider, ref=args.ref, notes=args.notes)
        return out(args, r, lambda: print(f"{r['title']}: expires {r['due_date']} ({r['id']}); "
                                          "reminders 45, 30, 14, 7, 3 and 1 days before."))
    rows = store.renewal_status(store.load())

    def show():
        for x in rows:
            r = x["reminder"]
            if not r:
                print(f"{x['label']:<26} {tag('unknown')}  expiry not set: {CLI} renewal set {x['kind']} YYYY-MM-DD")
                continue
            extra = " · ".join(v for v in [r.get("provider"), r.get("ref")] if v)
            print(f"{x['label']:<26} {tag(r['state'])}  expires {r['due_date']} ({due_text(r)})" + (f"  {extra}" if extra else ""))
    out(args, rows, show)


def cmd_reminder(args):
    a = args.action
    if a == "add":
        with store.edit() as db:
            r = store.add_reminder(db, args.title, due_date=args.due, due_reading=reading_in(args.reading),
                                   repeat_months=args.repeat_months, repeat_use=reading_in(args.repeat_use),
                                   part=args.part, notes=args.notes or "")
        return out(args, r, lambda: print(f"Added {r['id']}: {r['title']} — due "
                                          + " / ".join(x for x in [r["due_date"], use(r["due_reading"]) if r["due_reading"] else None] if x)))
    if a == "list":
        rows = [r for r in store.reminder_status(store.load()) if args.all or not r["done"]]
        return out(args, rows, lambda: table(
            [[r["id"], tag(r["state"]), r["title"][:46], r["due_date"] or "—",
              use(r["due_reading"]) if r["due_reading"] else "—", due_text(r)] for r in rows],
            ["id", "state", "reminder", "due date", "due reading", "remaining"]))
    with store.edit() as db:
        if a == "done":
            r, follow = store.complete_reminder(db, args.id, args.date)
            msg = f"{r['id']} done." + (f" Next one: {follow['id']} due "
                                         f"{follow['due_date'] or use(follow['due_reading'])}." if follow else "")
        else:
            store.find(db, "reminders", args.id)
            r = store.delete(db, args.id)
            msg = f"Deleted {r['id']}."
    out(args, r, lambda: print(msg))


def cmd_schedule(args):
    if args.action in ("set", "reset"):
        if not args.id:
            raise store.GarageError(f"Which item? See `{CLI} schedule` for ids.")
        with store.edit() as db:
            if args.action == "reset":
                store.reset_schedule_override(db, args.id)
                row = {}
            else:
                row = store.set_schedule_override(db, args.id, {
                    "interval_use": reading_in(args.every) if args.every is not None else None, "interval_months": args.months,
                    "name": args.name, "note": args.note, "part": args.part,
                    "disabled": True if args.disable else False if args.enable else None})
        return out(args, row, lambda: print(f"{args.id}: back to the vehicle pack's values." if args.action == "reset" else
                                            f"{args.id}: your own values are saved and kept through pack updates."))
    rows = store.schedule_status(store.load())

    def human():
        def interval(r):
            bits = []
            if r.get("interval_use"):
                bits.append(use(r["interval_use"]))
            if r.get("interval_months"):
                bits.append(f"{r['interval_months']} mo")
            return " / ".join(bits) or "on condition"
        table([[r["id"], tag(r["state"]), r["name"][:42] + (" *" if r.get("edited") else ""), interval(r),
                (r["last_date"] or "never") + (f" @ {use(r['last_reading'])}" if r["last_reading"] is not None else ""),
                due_text(r) if r["last_date"] else ""] for r in rows],
              ["id", "state", "item", "interval", "last done", "due"])
        if any(r.get("edited") for r in rows):
            print(col("  * your own value, not the vehicle pack's", "dim"))
        if rows:
            print(col("\n  Log a service with these ids, e.g. "
                      f"`{CLI} record add \"Annual service\" --items {rows[0]['id']} --reading {round(UNITS.from_base(80000)):d}`", "dim"))
        else:
            print(f"  No schedule yet: run `{CLI} setup` to choose a vehicle.")
    out(args, rows, human)


# ------------------------------------------------------------------ documents

def cmd_doc(args):
    a = args.action
    if a == "add":
        added = []
        for p in args.paths:
            src = own_path(p)
            if args.manual:
                if not src.is_file():
                    raise store.GarageError(f"No file at {src}.")
                added.append(kb.add_manual(src.name, src.read_bytes()))
            else:
                with store.edit() as db:
                    added.append(store.add_document(db, args.name if len(args.paths) == 1 else None,
                                                    src=src, category=args.category, link=args.link,
                                                    date=args.date, notes=args.notes or ""))

        def human():
            for d in added:
                if "manual" in d:
                    print(f"Manual stored as {d['manual']}"
                          + (" and indexed for search." if d["searchable_text"] else
                             " (could not extract text for search; install poppler's pdftotext to index it)."))
                else:
                    print(f"Added {d['id']}: {d['name']} [{d['category']}]"
                          + (f" → {d['link']}" if d["link"] else ""))
        return out(args, added, human)
    if a == "list":
        db = store.load()
        docs = [d for d in db["documents"] if not args.category or d["category"] == args.category]
        docs.sort(key=lambda d: d["date"], reverse=True)
        return out(args, docs, lambda: table(
            [[d["id"], d["date"], d["category"], d["name"][:44], f"{d['size'] / 1024:,.0f} KB",
              d["link"] or ""] for d in docs], ["id", "date", "category", "name", "size", "linked to"]))
    if a in ("show", "path"):
        db = store.load()
        d = store.find(db, "documents", args.id)
        path = store.document_path(db, d)
        if a == "path":
            return print(path)
        return out(args, {**d, "path": str(path), "vehicle": db["id"]}, lambda: (
            print(f"{col(d['id'], 'bold')}  {d['name']}  [{d['category']}]  {d['date']}"),
            print(f"  {path}"),
            print(f"  linked to {d['link']}") if d["link"] else None,
            wrap(d["notes"]) if d["notes"] else None))
    with store.edit() as db:
        if a == "update":
            d = store.update_document(db, args.id, {"name": args.name, "category": args.category,
                                                    "date": args.date, "notes": args.notes,
                                                    "link": args.link})
            msg = f"Updated {d['id']}."
        else:
            store.find(db, "documents", args.id)
            d = store.delete(db, args.id)
            msg = f"Removed {d['id']} ({d['name']}); the file was moved to " + ("the trash folder in Blob storage." if store.BLOBS().hosted else f"data/{store.place(db['id'])}/trash.")
    out(args, d, lambda: print(msg))


# ------------------------------------------------------------------ parts / pointing

def cmd_part(args):
    a = args.action
    catalog = store.parts_catalog()
    if a == "edit":
        with store.edit() as db:
            row = store.set_part_override(db, args.id, {k: getattr(args, k) for k in store.PART_TEXT_FIELDS})
        return out(args, row, lambda: print("Saved. Your wording is kept through pack updates; give \"\" to go back to the pack's text."))
    if a == "list":
        states = store.part_states(store.load())
        systems = {s["id"]: s["name"] for s in catalog["systems"]}
        parts = [p for p in catalog["parts"]
                 if (not args.system or p["system"] == args.system)
                 and (not args.flagged or states[p["id"]]["status"] not in (None, "ok"))]

        def human():
            current = None
            for p in parts:
                if p["system"] != current:
                    current = p["system"]
                    print(col(f"\n{systems[current]}  ({current})", "bold"))
                st = states[p["id"]]
                flag = tag(st["status"]) if st["status"] else col("·", "dim")
                extra = f"  {', '.join(st['issues'])}" if st["issues"] else ""
                print(f"  {p['id'].ljust(18)} {p['name'].ljust(44)} {flag}{extra}")
        return out(args, [{**p, **states[p["id"]]} for p in parts], human)
    if a == "show":
        pid = store.check_part(args.id)
        db = store.load()
        p = store.parts_by_id()[pid]
        st = store.part_states(db)[pid]
        history = [r for r in db["records"] if pid in r["parts"]]

        def human():
            print(f"{col(p['name'], 'bold')}  {col(pid, 'dim')}  status: "
                  f"{tag(st['status']) if st['status'] else 'no issues recorded'}")
            for label, key in (("What it is", "summary"), ("How it works", "learn"),
                               ("Watch for", "watch"), ("Maintenance", "service")):
                if p.get(key):
                    print(col(f"  {label}", "dim"))
                    wrap(p[key])
            if p.get("kb"):
                print(col(f"  Read more ({CLI} kb show …): ", "dim") + ", ".join(f"{k}" for k in p["kb"]))
            for iid in st["issues"]:
                i = store.find(db, "issues", iid)
                print(f"  ⚠ {i['id']} [{tag(i['severity'])}] {i['title']}")
            for r in history:
                print(f"  ✓ {r['id']} {r['date']} {r['title']}")
        return out(args, {**p, **st, "history": history}, human)
    with store.edit() as db:
        res = store.set_part_status(db, args.id, args.status, args.note or "", args.date)
    out(args, res, lambda: print(f"{res['part']}: {res['status'] or 'cleared'}"))


def cmd_point(args):
    if args.clear:
        with store.edit() as db:
            store.clear_focus(db)
        return out(args, {"ok": True}, lambda: print("Pointer cleared."))
    if not args.part:
        raise store.GarageError(f"Give a part id (see `{CLI} part list`) or --clear.")
    with store.edit() as db:
        f = store.set_focus(db, [{"part": args.part, "note": args.note or ""}])
    out(args, f, lambda: print(f"Dashboard is now pointing at {part_name(args.part)}."))


def cmd_tour(args):
    steps = []
    for raw in args.steps:
        part, _, note = raw.partition(":")
        steps.append({"part": part.strip(), "note": note.strip()})
    with store.edit() as db:
        f = store.set_focus(db, steps, args.title or "")
    out(args, f, lambda: print(f"Tour sent to the dashboard: {len(steps)} stops."))


# ------------------------------------------------------------------ knowledge

def cmd_kb(args):
    a = args.action
    if a == "list":
        arts = kb.articles()
        mans = kb.manuals()

        def human():
            current = None
            for art in arts:
                if art["category"] != current:
                    current = art["category"]
                    print(col(f"\n{current}", "bold"))
                print(f"  {art['slug'].ljust(40)} {art['title']}")
            if mans:
                print(col("\nmanuals (your own files)", "bold"))
                for m in mans:
                    print(f"  {m['name']}" + ("" if m["searchable"] else col("  (not indexed)", "dim")))
        return out(args, {"articles": [{k: x[k] for k in ("slug", "title", "category", "tags", "path")}
                                       for x in arts], "manuals": mans}, human)
    if a == "search":
        results = kb.search(" ".join(args.query), args.n)

        def human():
            if not results:
                return print("No matches in the knowledge base.")
            for r in results:
                where = f"{r['path']}:{r['line']}" if r["line"] else r["path"]
                print(f"{col(r['title'], 'bold')} › {r['heading'] or 'intro'}  "
                      f"{col(where, 'dim')}")
                wrap(r["snippet"], "    ")
                print()
        return out(args, results, human)
    art = kb.get(args.slug)
    if args.section:
        wanted = args.section.lower()
        secs = [s for s in art["sections"] if wanted in s["heading"].lower()]
        if not secs:
            raise store.GarageError(f"No section matching '{args.section}'. Sections: "
                                    + "; ".join(s["heading"] for s in art["sections"] if s["heading"]))
        text = "\n\n".join(f"## {s['heading']}\n{s['text']}" for s in secs)
    else:
        text = art["body"]
    out(args, {"slug": art["slug"], "title": art["title"], "text": text}, lambda: print(text))


def cmd_note(args):
    if args.action == "add":
        with store.edit() as db:
            n = store.add_note(db, args.text, part=args.part, date=args.date)
        return out(args, n, lambda: print(f"Added {n['id']}."))
    if args.action == "list":
        notes = store.load()["notes"]
        return out(args, notes, lambda: table(
            [[n["id"], n["date"], n["part"] or "—", n["text"][:70]] for n in notes],
            ["id", "date", "part", "note"]))
    with store.edit() as db:
        store.find(db, "notes", args.id)
        n = store.delete(db, args.id)
    out(args, n, lambda: print(f"Deleted {n['id']}."))


def cmd_export(args):
    # only --vehicle on the line narrows it: a backup must not quietly leave vehicles out
    text = json.dumps(fleet.export(args.vehicle), indent=2, ensure_ascii=False)
    if args.out:
        own_path(args.out).write_text(text + "\n", encoding="utf-8")
        print(f"Wrote {args.out}")
    else:
        print(text)


def cmd_serve(args):
    from . import server
    server.serve(args.port, args.host)


# ------------------------------------------------------------------ sign-in, tokens, remote garage

def cmd_auth(args):
    import getpass
    from . import auth
    if args.action == "hash":
        pw = getpass.getpass("Password: ")
        if getpass.getpass("Again: ") != pw:
            raise store.GarageError("The passwords did not match.")
        try:
            return print(auth.hash_password(pw))
        except auth.AuthError as exc:
            raise store.GarageError(str(exc)) from None
    # init
    user = args.user or input("User name: ").strip()
    if not user:
        raise store.GarageError("A user name is needed.")
    pw = getpass.getpass("Password (10+ characters): ")
    if getpass.getpass("Again: ") != pw:
        raise store.GarageError("The passwords did not match.")
    try:
        values = auth.init_local(user, pw) if args.save else {
            "username": user, "password_hash": auth.hash_password(pw),
            "secret": __import__("secrets").token_urlsafe(48)}
    except auth.AuthError as exc:
        raise store.GarageError(str(exc)) from None
    env = {"OPENGARAGE_USERNAME": values["username"], "OPENGARAGE_PASSWORD_HASH": values["password_hash"],
           "OPENGARAGE_SECRET": values["secret"]}
    if args.vercel:
        import shutil
        import subprocess
        if not shutil.which("vercel"):
            raise store.GarageError("The Vercel CLI is not installed (npm i -g vercel).")
        for key, value in env.items():
            done = subprocess.run(["vercel", "env", "add", key, "production", "--force", "--sensitive",
                                   "--value", value, "--yes"], cwd=store.ROOT, capture_output=True, text=True)
            if done.returncode:
                raise store.GarageError(f"vercel env add {key} failed: {(done.stderr or done.stdout).strip()[-400:]}")
            print(f"Set {key} on the linked Vercel project (production).")
        print("Redeploy for it to take effect: vercel --prod")
        return
    if args.json:
        return print(json.dumps(env, indent=2))
    print("Set these as environment variables where the garage is hosted (Vercel → Project → Settings →")
    print("Environment Variables). Keep OPENGARAGE_SECRET private: anyone with it can sign tokens.\n")
    print(f"OPENGARAGE_USERNAME={values['username']}")
    print(f"OPENGARAGE_PASSWORD_HASH={values['password_hash']}")
    print(f"OPENGARAGE_SECRET={values['secret']}")
    if args.save:
        print(col(f"\nAlso saved in data/auth-config.json: `{CLI} serve` here now asks for this sign-in.", "dim"))


def cmd_token(args):
    from . import auth
    if not auth.enabled():
        raise store.GarageError(f"Sign-in is not set up here, so there are no tokens. Run `{CLI} auth init --save`.")
    try:
        if args.action == "create":
            token, meta = auth.create_api_token(args.name, auth.config()["username"])
            return out(args, {"token": token, **meta}, lambda: (
                print(f"Token {meta['id']} ({meta['name']}) — copy it now, it is not shown again:"),
                print(token)))
        if args.action == "revoke":
            item = auth.revoke(args.id)
            return out(args, item, lambda: print(f"Revoked {item['id']} ({item['name']})."))
    except auth.AuthError as exc:
        raise store.GarageError(str(exc)) from None
    data = auth.list_access()

    def human():
        print(col("Connected apps (OAuth)", "bold"))
        table([[g["id"], g["name"], g["created"][:10], (g.get("last_used") or "—")[:10]] for g in data["grants"]],
              ["id", "app", "since", "last used"])
        print(col("API tokens", "bold"))
        table([[t["id"], t["name"], t["created"][:10], (t.get("last_used") or "—")[:10]] for t in data["tokens"]],
              ["id", "name", "since", "last used"])
    out(args, data, human)


def cmd_login(args):
    from . import remote
    try:
        remote.login(args.url, args.user, args.name)
    except remote.RemoteError as exc:
        raise store.GarageError(str(exc)) from None


def cmd_logout(args):
    from . import remote
    remote.logout()


def cmd_remote(args):
    from . import remote
    remote.status()


def cmd_push(args):
    from . import remote
    try:
        remote.push(args.yes)
    except remote.RemoteError as exc:
        raise store.GarageError(str(exc)) from None


def cmd_mcp(args):
    from . import mcp, remote
    mcp.serve_stdio(None if LOCAL else remote.settings())


def cmd_connect(args):
    from . import connect
    if not args.app:
        rows = [{"app": k, "name": v[0], "file": str(v[1]()) if v[1] else None} for k, v in connect.APPS.items()]
        return out(args, rows, lambda: (
            print("Which AI app do you want to connect?\n"), [print(f"  {CLI} connect {r['app']:<16}{r['name']}") for r in rows]))
    name, file, then = connect.APPS[args.app]
    if args.write:
        done = connect.write(args.app)
        return out(args, done, lambda: (print(f"Added to {done['file']}"),
                                        print(f"  The old file is kept as {done['backup']}") if done["backup"] else None, print(done["then"])))
    if args.app in ("claude-code", "codex"):
        line = connect.command(args.app)
        return out(args, {"app": name, "command": line}, lambda: (print(line), print("\n" + then)))
    data = connect.config(args.app)

    def human():
        if file:
            print(f"{name} keeps its settings in\n  {file()}\n\nTo add the garage there for you: {CLI} connect {args.app} --write\nOr add this by hand:\n")
        print(json.dumps(data, indent=2, ensure_ascii=False))
        print("\n" + then)
    return out(args, {"app": name, "file": str(file()) if file else None, "config": data}, human)


def cmd_open(args):
    import webbrowser
    from . import server
    url = f"http://127.0.0.1:{server.PORT}"
    if not webbrowser.open(url):
        print(url)


# ------------------------------------------------------------------ parser

class _Parser(argparse.ArgumentParser):
    """Flags are written out in full, so what is checked is what runs."""

    def __init__(self, *args, **kw):
        super().__init__(*args, **{"allow_abbrev": False, **kw})


def build_parser():
    p = _Parser(
        prog=CLI, description=f"{brand.NAME}: {brand.TAGLINE}.",
        epilog=f"Start with `{CLI} setup`. Data lives in data/ (or $OPENGARAGE_DATA). Hosted garage: `{CLI} login <url>`. "
               f"With several vehicles, say which one with --vehicle ID, $OPENGARAGE_VEHICLE or `{CLI} vehicle use ID`, in that order.")
    p.add_argument("--json", action="store_true", help="machine-readable output")
    p.add_argument("--vehicle", metavar="ID", help=f"the vehicle to work on (see `{CLI} vehicle list`); goes anywhere on the line")
    p.add_argument("--local", action="store_true", help="use ./data even when signed in to a hosted garage")
    sub = p.add_subparsers(dest="cmd")

    from . import cli_vehicle
    cli_vehicle.register(sub)

    sub.add_parser("status", help="overview: meter, open issues, what is due (of every vehicle when none is named)").set_defaults(fn=cmd_status)

    s = sub.add_parser("details", help="show or set the vehicle's details (VIN, plate, colour, …)")
    s.add_argument("action", nargs="?", choices=["show", "set"], default="show")
    s.add_argument("pairs", nargs="*", metavar="key=value")
    s.set_defaults(fn=cmd_details)

    s = sub.add_parser("reading", help="show or record the meter reading")
    s.add_argument("value", nargs="?", metavar="reading", help="in your distance unit, or engine hours")
    s.add_argument("--date")
    s.set_defaults(fn=cmd_odo)

    # issues
    s = sub.add_parser("issue", help="things wrong with the vehicle")
    ss = s.add_subparsers(dest="action", required=True)
    a = ss.add_parser("add")
    a.add_argument("title")
    a.add_argument("--part", help=f"part id ({CLI} part list)")
    a.add_argument("--severity", "-s", choices=store.SEVERITIES, default="medium")
    a.add_argument("--desc")
    a.add_argument("--date")
    a.add_argument("--reading")
    a.add_argument("--est", help="estimated repair cost")
    a.add_argument("--source", help="where it came from, e.g. REC-003 or DOC-002")
    a.add_argument("--monitor", action="store_true", help="start as 'monitoring' rather than 'open'")
    a = ss.add_parser("list")
    a.add_argument("--all", action="store_true", help="include fixed issues")
    a.add_argument("--part")
    a = ss.add_parser("show"); a.add_argument("id")
    a = ss.add_parser("update"); a.add_argument("id")
    for flag in ("--title", "--part", "--desc", "--date", "--reading", "--est"):
        a.add_argument(flag)
    a.add_argument("--severity", "-s", choices=store.SEVERITIES)
    a.add_argument("--status", choices=store.ISSUE_STATUS)
    a = ss.add_parser("note"); a.add_argument("id"); a.add_argument("text"); a.add_argument("--date")
    a = ss.add_parser("resolve"); a.add_argument("id")
    a.add_argument("--record", help="the repair record that fixed it")
    a.add_argument("--date"); a.add_argument("--note")
    a.add_argument("--wontfix", action="store_true")
    a = ss.add_parser("reopen"); a.add_argument("id")
    a = ss.add_parser("rm"); a.add_argument("id")
    s.set_defaults(fn=cmd_issue)

    # records
    s = sub.add_parser("record", help="services, repairs, inspections, tyres, registration …")
    ss = s.add_subparsers(dest="action", required=True)
    for name in ("add", "update"):
        a = ss.add_parser(name)
        if name == "add":
            a.add_argument("title")
            a.add_argument("--type", "-t", choices=store.RECORD_TYPES, default="service")
        else:
            a.add_argument("id")
            a.add_argument("--title")
            a.add_argument("--type", "-t", choices=store.RECORD_TYPES)
            a.add_argument("--mine", dest="owner_cost", action="store_const", const=True,
                           help="count the cost as yours even if dated before you bought the vehicle")
            a.add_argument("--not-mine", dest="owner_cost", action="store_const", const=False,
                           help="count the cost as not yours")
            a.add_argument("--auto-owner", dest="owner_cost", action="store_const", const="auto",
                           help="go back to deciding by the purchase date")
        a.add_argument("--date"); a.add_argument("--reading"); a.add_argument("--vendor")
        a.add_argument("--cost"); a.add_argument("--desc")
        a.add_argument("--parts", help="comma-separated part ids")
        a.add_argument("--items", help=f"comma-separated service item ids ({CLI} schedule)")
        a.add_argument("--resolves", help="comma-separated issue ids this fixed")
        a.add_argument("--attach", nargs="+", metavar="FILE", help="invoice / report files")
    a = ss.add_parser("list"); a.add_argument("--type", "-t", choices=store.RECORD_TYPES)
    a = ss.add_parser("show"); a.add_argument("id")
    a = ss.add_parser("rm"); a.add_argument("id")
    s.set_defaults(fn=cmd_record)

    # fuel
    s = sub.add_parser("fuel", help="fuel fills or charges, and consumption")
    ss = s.add_subparsers(dest="action", required=True)
    a = ss.add_parser("add")
    a.add_argument("--amount", "--litres", "-l", dest="amount", required=True,
                   help="in your volume unit (kWh for an electric vehicle)")
    a.add_argument("--reading", "-o", required=True)
    a.add_argument("--cost", "-c"); a.add_argument("--date")
    a.add_argument("--partial", action="store_true", help="not filled (or charged) to the usual full level")
    a.add_argument("--station"); a.add_argument("--ron"); a.add_argument("--notes")
    ss.add_parser("list")
    a = ss.add_parser("rm"); a.add_argument("id")
    s.set_defaults(fn=cmd_fuel)

    # reminders
    s = sub.add_parser("reminder", help="reminders by date or meter")
    ss = s.add_subparsers(dest="action", required=True)
    a = ss.add_parser("add"); a.add_argument("title")
    a.add_argument("--due", help="due date"); a.add_argument("--reading", help="due at this meter")
    a.add_argument("--repeat-months", type=int); a.add_argument("--repeat-every", dest="repeat_use", type=int, help="distance or hours, in your unit")
    a.add_argument("--part"); a.add_argument("--notes")
    a = ss.add_parser("list"); a.add_argument("--all", action="store_true")
    a = ss.add_parser("done"); a.add_argument("id"); a.add_argument("--date")
    a = ss.add_parser("rm"); a.add_argument("id")
    s.set_defaults(fn=cmd_reminder)

    s = sub.add_parser("renewal", help="insurance and registration expiry reminders")
    ss = s.add_subparsers(dest="action")
    ss.add_parser("list")
    a = ss.add_parser("set", help="set (or renew to) a new expiry date")
    a.add_argument("kind", help="insurance or licence"); a.add_argument("expires", help="expiry date YYYY-MM-DD")
    a.add_argument("--provider", help="insurer / issuing office"); a.add_argument("--ref", help="policy or licence number")
    a.add_argument("--notes")
    s.set_defaults(fn=cmd_renewal, action="list")

    s = sub.add_parser("schedule", help="service schedule and what is due")
    s.add_argument("action", nargs="?", choices=["show", "set", "reset"], default="show",
                   help="set your own interval (kept through pack updates), or reset to the pack's")
    s.add_argument("id", nargs="?")
    s.add_argument("--every", type=int, help="distance in your unit, or engine hours (0 = none)")
    s.add_argument("--months", type=int, help="time interval (0 = none)")
    s.add_argument("--name", help="your own name for it; with a new id this adds your own item")
    s.add_argument("--note"); s.add_argument("--part")
    s.add_argument("--disable", action="store_true"); s.add_argument("--enable", action="store_true")
    s.set_defaults(fn=cmd_schedule)

    # documents
    s = sub.add_parser("doc", help="inspection reports, invoices, photos, manuals")
    ss = s.add_subparsers(dest="action", required=True)
    a = ss.add_parser("add"); a.add_argument("paths", nargs="+")
    a.add_argument("--name"); a.add_argument("--category", "-c", choices=store.DOC_CATEGORIES, default="other")
    a.add_argument("--link", help="record or issue id"); a.add_argument("--date"); a.add_argument("--notes")
    a.add_argument("--manual", action="store_true",
                   help=f"keep it with your manuals and index it for `{CLI} kb search`")
    a = ss.add_parser("list"); a.add_argument("--category", "-c", choices=store.DOC_CATEGORIES)
    a = ss.add_parser("show"); a.add_argument("id")
    a = ss.add_parser("path"); a.add_argument("id")
    a = ss.add_parser("update"); a.add_argument("id")
    a.add_argument("--name"); a.add_argument("--category", "-c", choices=store.DOC_CATEGORIES)
    a.add_argument("--date"); a.add_argument("--notes"); a.add_argument("--link")
    a = ss.add_parser("rm"); a.add_argument("id")
    s.set_defaults(fn=cmd_doc)

    # parts
    s = sub.add_parser("part", help="the vehicle's parts as shown on the 3D model")
    ss = s.add_subparsers(dest="action", required=True)
    a = ss.add_parser("list"); a.add_argument("--system")
    a.add_argument("--flagged", action="store_true", help="only parts with a problem")
    a = ss.add_parser("show"); a.add_argument("id")
    a = ss.add_parser("set"); a.add_argument("id")
    a.add_argument("--status", required=True, choices=store.PART_STATUS + ["clear"])
    a.add_argument("--note"); a.add_argument("--date")
    a = ss.add_parser("edit", help="your own wording for a part, kept through pack updates"); a.add_argument("id")
    for flag in store.PART_TEXT_FIELDS:
        a.add_argument(f"--{flag}")
    s.set_defaults(fn=cmd_part)

    s = sub.add_parser("point", help="make the open dashboard fly to a part and show a note")
    s.add_argument("part", nargs="?"); s.add_argument("--note", "-n")
    s.add_argument("--clear", action="store_true")
    s.set_defaults(fn=cmd_point)

    s = sub.add_parser("tour", help="send a multi-stop guided tour: part:note part:note …")
    s.add_argument("steps", nargs="+", metavar="part:note"); s.add_argument("--title")
    s.set_defaults(fn=cmd_tour)

    # knowledge
    s = sub.add_parser("kb", help="search and read the vehicle pack's articles")
    ss = s.add_subparsers(dest="action", required=True)
    ss.add_parser("list")
    a = ss.add_parser("search"); a.add_argument("query", nargs="+"); a.add_argument("-n", type=int, default=6)
    a = ss.add_parser("show"); a.add_argument("slug"); a.add_argument("--section")
    s.set_defaults(fn=cmd_kb)

    s = sub.add_parser("note", help="free-form notes")
    ss = s.add_subparsers(dest="action", required=True)
    a = ss.add_parser("add"); a.add_argument("text"); a.add_argument("--part"); a.add_argument("--date")
    ss.add_parser("list")
    a = ss.add_parser("rm"); a.add_argument("id")
    s.set_defaults(fn=cmd_note)

    s = sub.add_parser("export", help="dump the whole garage as JSON (one vehicle with --vehicle)"); s.add_argument("--out")
    s.set_defaults(fn=cmd_export)
    from . import cli_finance
    cli_finance.register(sub)
    from . import cli_mods
    cli_mods.register(sub)

    s = sub.add_parser("serve", help="run the dashboard server")
    s.add_argument("--port", type=int)
    s.add_argument("--host", help="address to listen on (default 127.0.0.1; any other needs a login)")
    s.set_defaults(fn=cmd_serve)

    s = sub.add_parser("auth", help="set up the sign-in (user name, password hash, signing secret)")
    ss = s.add_subparsers(dest="action", required=True)
    a = ss.add_parser("init", help="make the sign-in values to put in the host's environment")
    a.add_argument("--user"); a.add_argument("--save", action="store_true",
                                             help=f"also turn sign-in on for this computer's `{CLI} serve`")
    a.add_argument("--vercel", action="store_true",
                   help="put the values straight into the linked Vercel project instead of printing them")
    ss.add_parser("hash", help="hash a new password (for OPENGARAGE_PASSWORD_HASH)")
    s.set_defaults(fn=cmd_auth)

    s = sub.add_parser("token", help="API tokens and connected AI apps")
    ss = s.add_subparsers(dest="action")
    ss.add_parser("list")
    a = ss.add_parser("create"); a.add_argument("name")
    a = ss.add_parser("revoke"); a.add_argument("id")
    s.set_defaults(fn=cmd_token, action="list")

    s = sub.add_parser("login", help="use a hosted garage from this computer")
    s.add_argument("url"); s.add_argument("--user"); s.add_argument("--name", help="name for this computer's token")
    s.set_defaults(fn=cmd_login)
    sub.add_parser("logout", help="stop using the hosted garage and revoke this computer's token").set_defaults(fn=cmd_logout)
    sub.add_parser("remote", help="show whether commands go to a hosted garage").set_defaults(fn=cmd_remote)
    s = sub.add_parser("push", help="copy this computer's data and files to the hosted garage")
    s.add_argument("--yes", action="store_true", help="replace what the hosted garage already has")
    s.set_defaults(fn=cmd_push)
    sub.add_parser("open", help="open the dashboard in the browser").set_defaults(fn=cmd_open)
    s = sub.add_parser("connect", help="connect an AI app on this computer (Claude, Codex, Cursor, Gemini, VS Code …)")
    s.add_argument("app", nargs="?", choices=("claude-desktop", "claude-code", "codex", "cursor", "gemini-cli", "vscode", "other"))
    s.add_argument("--write", action="store_true", help="add it to the app's settings file for you; the old file is kept as a copy")
    s.set_defaults(fn=cmd_connect)
    sub.add_parser("mcp", help="talk to an AI app that starts this command itself (see connect)").set_defaults(fn=cmd_mcp)
    return p


# ------------------------------------------------------------------ running on the server for a remote CLI / MCP

CAPTURED = ""             # "cli" or "mcp" while a command runs for a remote CLI or an MCP client


def own_path(path) -> Path:
    """A file the user named on the command line. Every command that opens one goes through here, so someone
    sending commands to a server can never make it read or write its own files."""
    if CAPTURED:
        raise store.GarageError("This command works with files on your own computer, so it can't run on the server.")
    return Path(path).expanduser()


LOCAL_ONLY = {"serve", "open", "connect", "mcp", "login", "logout", "remote", "auth", "push"}
_RUN_LOCK = __import__("threading").Lock()


def split_globals(argv) -> tuple:
    """--json, --local and --vehicle work anywhere on the line: (the rest, {"json", "local", "vehicle"})."""
    rest, found, argv = [], {"json": False, "local": False, "vehicle": None}, [str(a) for a in argv]
    while argv:
        a = argv.pop(0)
        if a == "--":
            rest += [a, *argv]
            break
        if a in ("--json", "--local"):
            found[a[2:]] = True
        elif a == "--vehicle" or a.startswith("--vehicle="):
            value = a[10:] if "=" in a else argv.pop(0) if argv else ""
            if not value or value.startswith("-"):
                raise store.GarageError(f"--vehicle needs an id. See `{CLI} vehicle list`.")
            if found["vehicle"] not in (None, value):
                raise store.GarageError("--vehicle is given twice.")
            found["vehicle"] = value
        else:
            rest.append(a)
    return rest, found


def _command_of(argv):
    return next((a for a in argv if not a.startswith("-")), "status")


# ------------------------------------------------------------------ which vehicle: this computer's own choice

def _garage_key() -> str:
    from . import remote
    conf = remote.settings() if not LOCAL else None
    return conf["url"] if conf else str(store.DATA.resolve())


def _choices_file() -> Path:
    from . import remote
    return remote.CONFIG.with_name("vehicles.json")


def saved_choice():
    """What `vehicle use` last chose for this garage on this computer. The garage itself never knows it."""
    try:
        return json.loads(_choices_file().read_text(encoding="utf-8")).get(_garage_key())
    except (OSError, ValueError, AttributeError):
        return None


def save_choice(vid) -> None:
    path = _choices_file()
    try:
        rows = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        rows = {}
    rows.pop(_garage_key(), None)
    if vid:
        rows[_garage_key()] = vid
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(rows, indent=2) + "\n", encoding="utf-8")


def wanted_vehicle(given=None):
    """--vehicle, then OPENGARAGE_VEHICLE, then `vehicle use`. None: implied when there is only one vehicle."""
    if CAPTURED:                  # for someone else: only what they said counts, never this machine's settings
        return given
    return given or os.environ.get("OPENGARAGE_VEHICLE") or saved_choice()


LOCAL = False                     # --local was given


def run_captured(argv, colour=False, via="cli", vehicle=None, as_json=False, literal=False):
    """Run one command in this process and capture what it prints: (exit code, stdout, stderr).

    Used by the server for remote CLIs (`via="cli"`) and MCP tools (`via="mcp"`). Commands that read or write
    files on the machine they run on are refused; the remote CLI handles those itself (uploads, downloads).
    With `literal`, the words in `argv` are data from a tool call: none is taken for --json or --vehicle."""
    import contextlib
    import io
    global USE_COLOUR, CAPTURED, LOCAL
    argv = [str(a) for a in argv]
    try:
        plain = argv if literal else split_globals(argv)[0]
    except store.GarageError as exc:
        return 2, "", f"{exc}\n"
    cmd = _command_of(plain)
    rest = plain[plain.index(cmd) + 1:] if cmd in plain else []
    refuse = None
    if cmd in LOCAL_ONLY:
        refuse = f"`{CLI} {cmd}` only runs on your own computer."
    elif cmd == "notify" and rest[:1] == ["setup"]:
        refuse = f"`{CLI} notify setup` asks for the bot token on your own computer."
    elif cmd == "doc" and rest[:1] == ["add"]:
        refuse = f"Files are uploaded, not read from the server: use `{CLI} doc add` from your own computer, the dashboard, or the upload_document tool."
    elif "--attach" in plain:
        refuse = f"Attach files from your own computer (`{CLI} record add … --attach`) or upload them, then link them with `{CLI} doc update DOC-… --link REC-…`."
    elif cmd == "export" and "--out" in plain:
        refuse = "`--out` writes a file; run export without it and save the output yourself."
    elif cmd == "pack" and (rest[:1] and rest[0] in ("export", "publish", "validate")
                            or rest[:1] == ["install"] and not any(packs.ID_RE.match(a) for a in rest[1:])):
        refuse = f"`{CLI} pack {rest[0]}` works with files on your own computer. In the dashboard, use the Vehicle page."
    if refuse:
        return 2, "", refuse + "\n"
    out, err = io.StringIO(), io.StringIO()
    with _RUN_LOCK, store.acting_on(None):
        saved = USE_COLOUR, CAPTURED, LOCAL, sys.stdin
        USE_COLOUR, CAPTURED, LOCAL = bool(colour), via, False
        sys.stdin = io.StringIO()          # nobody is there to answer a question
        try:
            with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
                try:
                    code = run_local(argv, vehicle, as_json, literal)
                except SystemExit as exc:          # argparse: --help, usage errors
                    code = exc.code if isinstance(exc.code, int) else (0 if exc.code is None else 2)
        finally:
            USE_COLOUR, CAPTURED, LOCAL, sys.stdin = saved
    return code, out.getvalue(), err.getvalue()


ALWAYS_LOCAL = {"serve", "connect", "mcp", "auth", "login", "logout", "remote", "push"}


def main(argv=None):
    """Entry point: sends the command to the hosted garage after `login`, else runs it here."""
    global LOCAL
    argv = list(sys.argv[1:] if argv is None else argv)
    try:
        plain, found = split_globals(argv)
    except store.GarageError as exc:
        print(f"✗ {exc}", file=sys.stderr)
        return 2
    LOCAL = found["local"]
    cmd = _command_of(plain)
    setup = cmd == "notify" and "setup" in plain
    if not LOCAL and cmd not in ALWAYS_LOCAL and not setup and not any(a in ("-h", "--help") for a in plain[:1]):
        from . import remote
        if remote.settings():
            return remote.run_remote(argv)
    return run_local(argv)


def run_local(argv, vehicle=None, as_json=False, literal=False):
    global CURRENCY, UNITS
    CURRENCY, UNITS = "", units.Units()
    argv = list(argv)
    try:
        if not literal:
            argv, found = split_globals(argv)
            as_json, vehicle = as_json or found["json"], vehicle or found["vehicle"]
        args = build_parser().parse_args(argv)
        args.json, args.vehicle = as_json, vehicle
        if not getattr(args, "fn", None):
            args.fn = cmd_status
        wanted = wanted_vehicle(vehicle)
        with store.acting_on(store.check_vehicle_id(wanted) if wanted else None):
            return _run(args)
    except (store.GarageError, packs.PackError) as exc:
        return _failed(exc, as_json)


def _run(args):
    try:
        read_units(store.load())
    except (store.GarageError, packs.PackError):
        pass                      # not every command is about a vehicle; the ones that are report what is wrong
    store.untouched()
    try:
        args.fn(args)
    except (store.GarageError, packs.PackError) as exc:
        return _failed(exc, args.json)
    except BrokenPipeError:
        pass
    return 0


def read_units(db) -> None:
    """Print and read figures the way this vehicle counts."""
    global CURRENCY, UNITS
    CURRENCY, UNITS = store.currency_prefix(store.currency_of(db)), store.units_for(db)


def _failed(exc, as_json) -> int:
    problems, text = getattr(exc, "problems", []), str(exc)
    if isinstance(exc, store.WhichVehicle):
        text += " Give it as `vehicle`." if CAPTURED == "mcp" else f" Add --vehicle ID, or choose one for this computer: `{CLI} vehicle use ID`."
    elif store.used() and store.used() not in text and (CAPTURED == "mcp" or fleet.several()):
        text += f" (vehicle: {store.used()})"
    if as_json:
        print(json.dumps({"error": text, "problems": problems}, ensure_ascii=False))
    else:
        print(col(f"✗ {text}", "red"), file=sys.stderr)
        for line in problems[1:]:
            print(f"  - {line}", file=sys.stderr)
    return 1


if __name__ == "__main__":
    sys.exit(main())
