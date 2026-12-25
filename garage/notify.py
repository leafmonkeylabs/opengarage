"""Reminders that come to you: instalments due or overdue, and dated garage reminders.

`run()` works out today's messages for every vehicle in use (not archived ones) and sends each one once (remembered in the store for 40 days),
through Telegram when TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID are set. On Vercel a daily cron calls
/api/cron/notify; locally `./opengarage notify run` does the same. `./opengarage notify check` only prints them.
"""
from __future__ import annotations

import datetime as dt
import json
import os
import urllib.error
import urllib.request

from . import brand, finance, fleet, store

OVERDUE_DAYS = {1, 3, 7, 14, 21, 28}          # then every 7 days


def _money(db, x):
    return f"{store.currency_prefix(store.currency_of(db))}{x:,.2f}"


def _when(days):
    return "today" if days == 0 else "tomorrow" if days == 1 else f"in {days} days"


def messages(db, on=None) -> list:
    on = on or store.today()
    out = []
    for loan in db["loans"]:
        if loan["status"] != "active":
            continue
        st = finance.loan_status(db, loan, on)
        name = f"{loan['lender']} {loan.get('product') or 'loan'}".strip()
        rev = st["structure"] == "revolving"
        for row in st["schedule"]:
            owed = row["amount"] - row["paid"]
            what = "interest payment" if rev else f"instalment {row['n']}/{loan['term_months']}"
            if row["state"] == "overdue":
                late = -row["days_left"]
                if late in OVERDUE_DAYS or (late > 28 and late % 7 == 0):
                    out.append({"key": f"{loan['id']}:{row['n']}:late{late}", "level": "overdue",
                                "text": f"⚠️ OVERDUE {late} day{'s' if late != 1 else ''}: {name} {what}, "
                                        f"{_money(db, owed)} (was due "
                                        f"{row['due']}). Arrears in total: {_money(db, st['arrears'])}."
                                        + (f" Late charges so far roughly {_money(db, st['late_estimate'])}."
                                           if st.get("late_estimate") else "")})
            elif row["state"] in ("due", "partial", "upcoming") and row["days_left"] in (loan.get("remind_days") or []):
                out.append({"key": f"{loan['id']}:{row['n']}:d{row['days_left']}", "level": "due",
                            "text": f"💳 {name} {what}: {_money(db, owed)} due "
                                    f"{_when(row['days_left'])} ({row['due']})."
                                    + (f" Account {loan['account']}." if loan.get("account") else "")
                                    + f" Record it with `{brand.CLI} finance pay` once paid."})
        if rev and st["capital_outstanding"] > 0.5 and st["days_to_maturity"] in (60, 30, 14, 7, 1, 0):
            d = st["days_to_maturity"]
            out.append({"key": f"{loan['id']}:capital:d{d}", "level": "due",
                        "text": f"💰 {name} ends {_when(d)} ({st['maturity']}): {_money(db, st['capital_outstanding'])} "
                                "of capital is still drawn and has to be repaid or the facility renewed."})
    today = dt.date.fromisoformat(on)
    for rem in db["reminders"]:
        if rem.get("done") or not rem.get("due_date"):
            continue
        days = (dt.date.fromisoformat(rem["due_date"]) - today).days
        kind = rem.get("renewal")
        if kind and days >= 0:
            if days in store.RENEWALS[kind]["alert_days"]:
                label = store.renewal_meta(db, kind)["label"]
                out.append({"key": f"{rem['id']}:d{days}", "level": "due",
                            "text": f"🛡️ {label} expires {_when(days)} ({rem['due_date']}). Renew it, then "
                                    f"`{brand.CLI} renewal set {kind} <new expiry>`."})
            continue
        if days in (30, 7, 1, 0):
            out.append({"key": f"{rem['id']}:d{days}", "level": "due",
                        "text": f"📅 {rem['title']} due {_when(days)} ({rem['due_date']})."})
        elif days < 0 and -days in OVERDUE_DAYS:
            out.append({"key": f"{rem['id']}:late{-days}", "level": "overdue",
                        "text": f"⚠️ {rem['title']} is {-days} day{'s' if days != -1 else ''} overdue ({rem['due_date']})."})
    return out


def channel():
    token, chat = os.environ.get("TELEGRAM_BOT_TOKEN"), os.environ.get("TELEGRAM_CHAT_ID")
    return ("telegram", token, chat) if token and chat else None


def send(text) -> None:
    ch = channel()
    if not ch:
        raise store.GarageError("No notification channel: set TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID "
                                f"(`{brand.CLI} notify setup`).")
    _, token, chat = ch
    req = urllib.request.Request(f"https://api.telegram.org/bot{token}/sendMessage",
                                 data=json.dumps({"chat_id": chat, "text": text,
                                                  "disable_web_page_preview": True}).encode(),
                                 headers={"Content-Type": "application/json"}, method="POST")
    try:
        with urllib.request.urlopen(req, timeout=20) as res:
            res.read()
    except urllib.error.HTTPError as exc:
        raise store.GarageError(f"Telegram refused the message ({exc.code}): {exc.read()[:200]!r}") from None
    except urllib.error.URLError as exc:
        raise store.GarageError(f"Cannot reach Telegram: {exc.reason}") from None


def todays(on=None) -> tuple:
    """(messages, problems) over every vehicle in use. With several, each message starts with the vehicle's name."""
    idx = fleet.index()
    active = fleet.ids(idx)
    out, problems = [], []
    for vid, db in fleet.records(active, idx).items():
        with store.acting_on(vid):
            try:
                rows = messages(db, on)
            except store.GarageError as exc:             # one broken vehicle must not silence the others
                problems.append(f"{vid}: {exc}")
                continue
        name = store.name_of(db)
        out += [{**m, "vehicle": vid, "key": f"{vid}:{m['key']}", "text": f"{name}: {m['text']}" if len(active) > 1 else m["text"]}
                for m in rows]
    return out, problems


def run(dry_run=False, on=None) -> dict:
    msgs, problems = todays(on)
    sent, skipped = [], []
    for m in msgs:
        if dry_run:
            sent.append(m)
            continue
        if not store.KV().set_once(f"notified:{m['key']}", 40 * 86400):
            skipped.append(m)
            continue
        try:
            send(m["text"])
        except Exception:
            store.KV().forget(f"notified:{m['key']}")      # try again on the next run
            raise
        sent.append(m)
    return {"sent": sent, "already_sent": skipped, "problems": problems, "channel": channel()[0] if channel() else None,
            "dry_run": dry_run}
