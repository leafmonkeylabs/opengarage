"""`finance …` (the loan on the vehicle) and `notify …` (reminders sent to you)."""
from __future__ import annotations

import json
import os

from . import brand, cli, finance, fleet, store

CLI = brand.CLI

STATE_COLOUR = {"paid": "ok", "settled": "ok", "overdue": "critical", "due": "attention", "partial": "advisory",
                "upcoming": None}


def _tag(state):
    return cli.col(state, {"ok": "green", "critical": "red", "attention": "yellow", "advisory": "yellow"}
                   .get(STATE_COLOUR.get(state)))


def _days(d):
    return "today" if d == 0 else f"in {d} days" if d > 0 else f"{-d} days ago"


def _terms(args):
    return {"lender": args.lender, "product": args.product, "account": args.account, "contact": args.contact,
            "principal": args.principal, "term_months": args.term, "instalment": args.instalment,
            "rate_pa": args.rate, "rate_type": args.rate_type, "first_due": args.first_due,
            "start_date": args.start, "grace_days": args.grace, "late_rate_pa": args.late_rate,
            "settlement_fee_pct": args.settle_fee, "remind_days": args.remind, "notes": args.notes,
            "structure": args.structure, "maturity": args.maturity}


def _print_plan(r, table=False):
    m = cli.money
    head = (f"Finish in {r['target_months']} months: pay {m(r['monthly'])} a month" if r["mode"] == "months"
            else f"Pay {m(r['monthly'])} a month")
    print(cli.col(head, "bold") + f" → paid off {r['end_date']} after {r['months']} payments (last {m(r['last_payment'])})")
    print(f"  Interest {m(r['total_interest'])} · total paid {m(r['total_paid'])} · "
          f"saves {m(r['interest_saved_vs_interest_only'])} against paying only interest until {r['maturity']}")
    if r["beyond_maturity"]:
        print(cli.col(f"  ⚠ The facility ends {r['maturity']} with {m(r['balance_at_maturity'])} still drawn: that needs a "
                      "longer term, a renewal, or a lump sum then.", "yellow"))
    if table:
        cli.table([[x["n"], x["due"], m(x["payment"]), m(x["interest"]), m(x["capital"]), m(x["balance"]),
                    "after facility end" if x["after_maturity"] else ""] for x in r["rows"]],
                  ["#", "month end", "payment", "interest", "capital", "capital left", ""])
    print()


def _print_revolving(st):
    m = cli.money
    loan = st["loan"]
    print(cli.col(f"{loan['id']}  {loan['lender']} {loan.get('product') or ''}".rstrip(), "bold")
          + cli.col(f"  {loan['status']} · revolving, interest only" + (f" · facility {loan['account']}" if loan.get("account") else ""), "dim"))
    print(f"  Capital drawn {m(st['capital_outstanding'])} at {loan['rate_pa']}% a year · repay by {st['maturity']} "
          f"({_days(st['days_to_maturity'])})")
    print(f"  Interest about {m(st['interest_per_month'])} a month ({m(st['interest_per_day'])} a day) · "
          f"interest paid {m(st['paid'])} · capital repaid {m(st['capital_paid'])}")
    if st["charges_paid"]:
        print(f"  Charges paid: {m(st['charges_paid'])}")
    if loan["status"] != "active":
        steps = loan["steps"]
        print(f"  Settled {loan.get('settled_date')} · closing steps {sum(s['done'] for s in steps)}/{len(steps)} done")
        return
    if st["overdue_count"]:
        print(cli.col(f"  ARREARS {m(st['arrears'])}, oldest {st['arrears_days']} days overdue", "red")
              + (cli.col(f" · late charges roughly {m(st['late_estimate'])}", "red") if st["late_estimate"] else ""))
    nxt = st["next"]
    if nxt:
        print(f"  Next: interest for {nxt['from']} to {nxt['due']} ({nxt['days']} days), about "
              f"{m(nxt['amount'] - nxt['paid'])} due {nxt['due']} ({_days(nxt['days_left'])})")
    if st["settlement_estimate"]:
        print(cli.col(f"  Settling today: about {m(st['settlement_estimate'])} (capital + interest built up since the last "
                      f"month end); every month the capital stays drawn costs about {m(st['interest_per_month'])}.", "dim"))


def _print_status(st):
    if st.get("structure") == "revolving":
        return _print_revolving(st)
    m = cli.money
    loan = st["loan"]
    print(cli.col(f"{loan['id']}  {loan['lender']} {loan.get('product') or ''}".rstrip(), "bold")
          + cli.col(f"  {loan['status']}" + (f" · account {loan['account']}" if loan.get("account") else ""), "dim"))
    rate = f"{st['rate_effective_pa']:.2f}% p.a. reducing" + (f" ({st['rate_note']})" if st["rate_note"] else "")
    if loan.get("rate_type") == "flat" and loan.get("rate_pa") is not None:
        rate = f"{loan['rate_pa']}% flat ≈ " + rate
    print(f"  Financed {m(loan['principal'])} over {loan['term_months']} months · instalment "
          f"{m(st['standard_instalment'])} · {rate}")
    print(f"  Paid {m(st['paid'])} of {m(st['total_payable'])} ({st['percent']}%) · "
          f"{st['instalments_paid']}/{st['instalments_total']} instalments · ends {st['end_date']}")
    if st["charges_paid"]:
        print(f"  Charges paid: {m(st['charges_paid'])}")
    if loan["status"] != "active":
        steps = loan["steps"]
        print(f"  Settled {loan.get('settled_date')} · closing steps {sum(s['done'] for s in steps)}/{len(steps)} done"
              f" (`{CLI} finance steps`)")
        return
    nxt = st["next"]
    if st["overdue_count"]:
        print(cli.col(f"  ARREARS {m(st['arrears'])}: {st['overdue_count']} instalment(s), oldest "
                      f"{st['arrears_days']} days overdue", "red")
              + (cli.col(f" · late charges roughly {m(st['late_estimate'])}", "red") if st["late_estimate"] else ""))
    if nxt:
        owed = nxt["amount"] - nxt["paid"]
        print(f"  Next: instalment {nxt['n']}, {m(owed)} due {nxt['due']} ({_days(nxt['days_left'])})")
    if st["settlement_estimate"]:
        print(cli.col(f"  Settling today would cost roughly {m(st['settlement_estimate'])} "
                      f"(saves about {m(st['settlement_saves'])} of interest; ask the lender for the exact figure)",
                      "dim"))


def cmd_finance(args):
    act = args.action or "status"
    if act in ("add", "update"):
        with store.edit() as db:
            loan = (finance.add_loan(db, **_terms(args)) if act == "add"
                    else finance.update_loan(db, args.id, _terms(args)))
        db = store.load()
        st = finance.loan_status(db, finance.find(db, "loans", loan["id"]))
        return cli.out(args, st, lambda: (print(("Added " if act == "add" else "Updated ") + loan["id"]),
                                          _print_status(st)))
    if act == "pay" and args.kind == "monthly":
        with store.edit() as db:
            parts = finance.add_monthly_payment(db, args.loan, args.amount, args.date, args.method, args.ref,
                                                args.notes or "")
            from pathlib import Path
            for path in args.attach or []:
                store.add_document(db, None, src=cli.own_path(path), link=parts[0]["id"], date=parts[0]["date"],
                                   category="finance")
        db = store.load()
        st = finance.loan_status(db, finance.find(db, "loans", parts[0]["loan"]))
        return cli.out(args, {"payment": parts[0], "parts": parts, "status": st}, lambda: (
            [print(f"Recorded {p['id']}: {cli.money(p['amount'])} ({'interest' if p['kind'] == 'instalment' else p['kind']}) "
                   f"on {p['date']}") for p in parts], _print_status(st)))
    if act == "pay":
        with store.edit() as db:
            pay = finance.add_payment(db, args.loan, args.amount, args.date, args.kind, args.method, args.ref,
                                      args.notes or "")
            from pathlib import Path
            for path in args.attach or []:
                store.add_document(db, None, src=cli.own_path(path), link=pay["id"], date=pay["date"],
                                   category="finance")
        db = store.load()
        st = finance.loan_status(db, finance.find(db, "loans", pay["loan"]))
        covered = [r["n"] for r in st["schedule"] if pay["id"] in r["payments"]]
        return cli.out(args, {"payment": pay, "status": st}, lambda: (
            print(f"Recorded {pay['id']}: {cli.money(pay['amount'])} ({pay['kind']}) on {pay['date']}"
                  + (f" → instalment {', '.join(map(str, covered))}" if covered else "")),
            _print_status(st)))
    if act == "plan":
        if args.save:
            with store.edit() as db:
                loan = finance.find_loan(db, args.id)
                finance.update_loan(db, loan["id"], {"plan_monthly": args.monthly, "plan_months": args.months})
        db = store.load()
        loan = finance.find_loan(db, args.id)
        if args.monthly or args.months:
            runs = [finance.project(db, loan, monthly=args.monthly)] if args.monthly else []
            runs += [finance.project(db, loan, months=args.months)] if args.months else []
        else:
            p = finance.plans(db, loan) or {}
            runs = [r for r in (p.get("fixed"), p.get("target")) if r and "error" not in r]
        return cli.out(args, runs, lambda: [_print_plan(r, args.table) for r in runs])
    if act == "rm":
        if not args.id.upper().startswith(("PAY-", "LN-")):
            raise store.GarageError("Give a payment (PAY-…) or loan (LN-…) id.")
        with store.edit() as db:
            store.delete(db, args.id)
        return cli.out(args, {"deleted": args.id.upper()}, lambda: print(f"Deleted {args.id.upper()}."))
    if act == "set-instalment":
        with store.edit() as db:
            loan = finance.set_instalment(db, args.id, args.number, args.amount, args.due)
        return cli.out(args, loan["overrides"], lambda: print(f"Instalment {args.number} of {loan['id']} updated."))
    if act == "step":
        with store.edit() as db:
            s = finance.step(db, args.id, args.step, not args.undo, args.date, args.title)
        return cli.out(args, s, lambda: print(("Done: " if s["done"] else "Not done: ") + s["title"]))
    if act == "calendar":
        key = fleet.calendar_key(reset=args.reset)
        base = (os.environ.get("OPENGARAGE_PUBLIC_URL")
                or (f"https://{os.environ['VERCEL_PROJECT_PRODUCTION_URL']}" if os.environ.get("VERCEL_PROJECT_PRODUCTION_URL") else None)
                or f"http://127.0.0.1:{os.environ.get('OPENGARAGE_PORT') or 3190}")
        url = f"{base.rstrip('/')}/calendar.ics?key={key}"
        return cli.out(args, {"url": url}, lambda: (
            print("Subscribe to this address in your calendar app (Google Calendar: Other calendars → From URL;"),
            print("Apple Calendar: File → New Calendar Subscription). Anyone with it can read the dates and amounts:"),
            print(f"it carries instalments, renewals, reminders and service items of every vehicle in use. `{CLI} calendar --reset` makes a new one.\n"),
            print(url)))

    db = store.load()
    if not db["loans"]:
        raise store.GarageError(f"No loan yet. Add it: {CLI} finance add --lender \"Your bank\" "
                                "--principal 15000 --term 48 --instalment … --first-due YYYY-MM-DD")
    if act == "list":
        data = [finance.loan_status(db, x) for x in db["loans"]]
        return cli.out(args, data, lambda: [(_print_status(s), print()) for s in data])
    loan = finance.find_loan(db, getattr(args, "id", None) or getattr(args, "loan", None))
    st = finance.loan_status(db, loan, getattr(args, "on", None))
    if act == "status":
        return cli.out(args, st, lambda: _print_status(st))
    if act == "schedule":
        rows = st["schedule"]
        if not args.all:
            first = next((i for i, r in enumerate(rows) if r["state"] not in ("paid", "settled")), len(rows))
            rows = rows[max(0, first - 2):first + 12]

        def human():
            m = cli.money
            if st["structure"] == "revolving":
                cli.table([[r["n"], f"{r['from']} → {r['due']}", r["days"], m(r["amount"]), m(r["balance"]), _tag(r["state"]),
                            (r["paid_date"] or "") if r["state"] == "paid" else (m(r["paid"]) + " paid" if r["paid"] else "")]
                           for r in rows], ["#", "period", "days", "interest", "capital drawn", "state", "paid"])
                print(cli.col(f"  Capital {m(st['capital_outstanding'])} to repay by {st['maturity']}. Interest is "
                              "worked out day by day at the rate shown; the lender's statement is the authority.", "dim"))
                return
            cli.table([[r["n"], r["due"], m(r["amount"]), m(r["interest"]), m(r["principal"]), m(r["balance"]),
                        _tag(r["state"]), (r["paid_date"] or "") + (f" ({r['late_days']}d late)" if r.get("late_days") else "")
                        if r["state"] == "paid" else (m(r["paid"]) + " paid" if r["paid"] else "")]
                       for r in rows], ["#", "due", "amount", "interest", "principal", "balance after", "state", "paid"])
            if not args.all:
                print(cli.col("  Showing the instalments around today; --all for every one.", "dim"))
            print(cli.col("  Interest/principal split is an estimate at the rate shown; the lender's statement rules.",
                          "dim"))
        return cli.out(args, rows, human)
    if act == "payments":
        pays = st["payments"]
        return cli.out(args, pays, lambda: cli.table(
            [[p["id"], p["date"], cli.money(p["amount"]), p["kind"], p["method"], p["reference"],
              ", ".join(str(r["n"]) for r in st["schedule"] if p["id"] in r["payments"])] for p in pays],
            ["id", "date", "amount", "kind", "method", "reference", "instalments"]))
    if act == "steps":
        return cli.out(args, loan["steps"], lambda: (
            cli.table([["✓" if s["done"] else "·", s["id"], s["title"], s["date"] or ""] for s in loan["steps"]],
                      ["", "id", "step", "done"]),
            print(cli.col("  Typical steps for closing vehicle finance; they differ by country and lender, so confirm the exact list with the "
                          f"lender. Tick one: {CLI} finance step <loan> <id>", "dim"))))
    if act == "quote":
        return cli.out(args, {k: st[k] for k in ("outstanding_principal", "settlement_estimate", "settlement_saves",
                                                  "arrears", "late_estimate", "remaining")},
                       lambda: _print_status(st))
    raise store.GarageError("Unknown finance command.")


def cmd_notify(args):
    from . import notify
    if args.action == "setup":
        return _notify_setup(args)
    if args.action == "test":
        notify.send(f"✅ Test from {brand.NAME}: instalment and reminder alerts will arrive here.")
        return print("Sent a test message.")
    res = notify.run(dry_run=args.action == "check")

    def human():
        if not res["channel"] and args.action == "check":
            print(cli.col(f"No channel set up yet (`{CLI} notify setup`); this is what would be sent today:", "dim"))
        for m in res["sent"]:
            print(("Would send: " if res["dry_run"] else "Sent: ") + m["text"])
        for p in res["problems"]:
            print(cli.col(f"✗ {p}", "red"))
        if res["already_sent"]:
            print(cli.col(f"{len(res['already_sent'])} already sent earlier.", "dim"))
        if not res["sent"] and not res["already_sent"]:
            print("Nothing to remind about today.")
    cli.out(args, res, human)


def _notify_setup(args):
    """Ask for the Telegram bot token and chat id here, and store them where the garage runs."""
    import getpass
    import shutil
    import subprocess
    print("Telegram alerts need a bot (create one with @BotFather, which gives you its token) and your chat id")
    print("(message the bot once, then open https://api.telegram.org/bot<token>/getUpdates and read chat.id).")
    token = getpass.getpass("Bot token: ").strip()
    chat = input("Chat id: ").strip()
    if not token or not chat:
        raise store.GarageError("Both the token and the chat id are needed.")
    os.environ["TELEGRAM_BOT_TOKEN"], os.environ["TELEGRAM_CHAT_ID"] = token, chat
    from . import notify
    notify.send(f"✅ {brand.NAME} can reach you here.")
    print("Test message sent.")
    if args.vercel:
        if not shutil.which("vercel"):
            raise store.GarageError("The Vercel CLI is not installed.")
        for key, value in (("TELEGRAM_BOT_TOKEN", token), ("TELEGRAM_CHAT_ID", chat)):
            done = subprocess.run(["vercel", "env", "add", key, "production", "--force", "--sensitive",
                                   "--value", value, "--yes"], cwd=store.ROOT, capture_output=True, text=True)
            if done.returncode:
                raise store.GarageError(f"vercel env add {key} failed: {(done.stderr or done.stdout).strip()[-300:]}")
            print(f"Set {key} on the Vercel project.")
        print("Redeploy for it to take effect: vercel deploy --prod")
    else:
        print("Put TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID in the environment where the garage runs "
              "(or rerun with --vercel).")


def register(sub):
    s = sub.add_parser("finance", help="the loan on the vehicle: instalments, payments, arrears, settlement")
    ss = s.add_subparsers(dest="action")

    def terms(a, required):
        a.add_argument("--lender", required=required); a.add_argument("--product"); a.add_argument("--account")
        a.add_argument("--contact", help="branch, officer or phone")
        a.add_argument("--principal", required=required, help="amount financed")
        a.add_argument("--term", type=int, required=required, help="months")
        a.add_argument("--instalment", help="monthly instalment from the lender's schedule")
        a.add_argument("--rate", help="interest rate %% per year")
        a.add_argument("--rate-type", choices=finance.RATE_TYPES)
        a.add_argument("--structure", choices=finance.STRUCTURES,
                       help="amortising (equal instalments) or revolving (interest only monthly, capital any time)")
        a.add_argument("--maturity", help="date the facility ends (default: start + term)")
        a.add_argument("--first-due", required=required, help="date of the first instalment")
        a.add_argument("--start", help="date the money was paid out")
        a.add_argument("--grace", type=int, help="days after the due date before it counts as late")
        a.add_argument("--late-rate", help="default interest %% per year on arrears, for estimates")
        a.add_argument("--settle-fee", help="early settlement fee, %% of the principal outstanding")
        a.add_argument("--remind", help="days before a due date to remind, e.g. 7,3,1,0")
        a.add_argument("--notes")

    a = ss.add_parser("status", help="where the loan stands (default)"); a.add_argument("id", nargs="?")
    a.add_argument("--on", help="as of this date")
    terms(ss.add_parser("add", help="add the loan's terms"), True)
    a = ss.add_parser("update", help="change the loan's terms"); a.add_argument("id"); terms(a, False)
    ss.add_parser("list", help="every loan")
    a = ss.add_parser("schedule", help="instalments with due dates and what is paid"); a.add_argument("id", nargs="?")
    a.add_argument("--all", action="store_true")
    a = ss.add_parser("pay", help="record a payment"); a.add_argument("amount")
    a.add_argument("--date"); a.add_argument("--loan")
    a.add_argument("--kind", choices=finance.PAYMENT_KINDS + ["monthly"], default="instalment",
                   help="monthly = one payment to a revolving facility, split into the interest due and capital")
    a.add_argument("--method", help="e.g. standing order, bank transfer, cash at branch")
    a.add_argument("--ref", help="receipt or transaction reference"); a.add_argument("--notes")
    a.add_argument("--attach", nargs="+", metavar="FILE", help="receipt files")
    a = ss.add_parser("payments", help="payments recorded"); a.add_argument("id", nargs="?")
    a = ss.add_parser("quote", help="rough early-settlement figure"); a.add_argument("id", nargs="?")
    a.add_argument("--on", help="as of this date")
    a = ss.add_parser("plan", help="pay-off projections: a fixed amount a month, or what it takes to finish in N months")
    a.add_argument("id", nargs="?"); a.add_argument("--monthly", help="pay this much every month end")
    a.add_argument("--months", type=int, help="finish in this many monthly payments")
    a.add_argument("--save", action="store_true", help="keep these as the plans shown on the Finance page")
    a.add_argument("--table", action="store_true", help="print every month")
    a = ss.add_parser("rm", help="delete a payment entered by mistake (or a loan with no payments)")
    a.add_argument("id")
    a = ss.add_parser("set-instalment", help="match one instalment to the lender's schedule")
    a.add_argument("id"); a.add_argument("number"); a.add_argument("--amount"); a.add_argument("--due")
    a = ss.add_parser("steps", help="steps to close the loan and transfer ownership"); a.add_argument("id", nargs="?")
    a = ss.add_parser("step", help="tick a closing step (or add your own with --title)")
    a.add_argument("id"); a.add_argument("step"); a.add_argument("--undo", action="store_true")
    a.add_argument("--date"); a.add_argument("--title")
    a = ss.add_parser("calendar", help="calendar feed address for due dates")
    a.add_argument("--reset", action="store_true")
    s.set_defaults(fn=cmd_finance, action=None)

    s = sub.add_parser("calendar", help="calendar feed: instalments, renewals, reminders and service items")
    s.add_argument("--reset", action="store_true", help="make a new address (the old one stops working)")
    s.set_defaults(fn=cmd_finance, action="calendar")

    s = sub.add_parser("notify", help="alerts sent to you (Telegram) for instalments and reminders")
    ss = s.add_subparsers(dest="action", required=True)
    ss.add_parser("check", help="show what would be sent today")
    ss.add_parser("run", help="send today's alerts (the daily job does this)")
    ss.add_parser("test", help="send a test message")
    a = ss.add_parser("setup", help="connect a Telegram bot"); a.add_argument("--vercel", action="store_true")
    s.set_defaults(fn=cmd_notify)


def payment_json(stdout: str):
    return json.loads(stdout)["payment"]
