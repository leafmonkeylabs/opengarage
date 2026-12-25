"""Vehicle finance: the loan or lease on the vehicle, its instalment schedule, payments, arrears,
an early-settlement estimate, and the steps to close it and get the ownership transferred.

Everything is worked out from the loan's terms plus the payments recorded against it, so a
payment entered from the CLI, the dashboard or an agent updates every figure at once. The
lender's own statement and settlement letter stay the authority: the split between interest
and principal and the settlement figure here are estimates (reducing balance at the rate given,
or at the rate implied by the instalment when only the instalment is known).
"""
from __future__ import annotations

import datetime as dt
import sys

from . import brand, store
from .store import GarageError, find, now, opt_date, parse_date, to_number

RATE_TYPES = ["reducing", "flat"]
STRUCTURES = ["amortising", "revolving"]
# instalment = a scheduled payment (the monthly interest on a revolving facility); capital = paying back
# some of a revolving facility; drawdown = borrowing again within its limit
PAYMENT_KINDS = ["instalment", "capital", "drawdown", "charge", "settlement"]
DEFAULT_REMIND_DAYS = [7, 3, 1, 0]
CLOSING_STEPS = [
    ("final_payment", "Pay the last instalment, or the settlement amount the lender quotes"),
    ("closure_letter", "Get the lender's letter confirming the facility is fully settled"),
    ("release_papers", "Collect the papers that release the lender's claim on the vehicle (lien, charge or title release)"),
    ("registry_update", "Have the lender removed from the vehicle record at your registration authority, if it is listed there"),
    ("ownership_proof", "Check that your ownership document or online record now shows no finance on the vehicle"),
    ("insurance", "Tell the insurer the finance is closed so the lender is taken off the policy"),
    ("return_items", "Get back anything the lender holds (original documents, cheques, spare key)"),
]


# ---------------------------------------------------------------- helpers

def _round(x):
    return round(float(x) + 1e-9, 2)


def _annuity(principal, r, n):
    if r <= 0:
        return principal / n
    return principal * r / (1 - (1 + r) ** -n)


def _implied_rate(principal, instalment, n):
    """Monthly rate at which n equal instalments repay the principal (0 if they don't cover it)."""
    if instalment * n <= principal + 0.01:
        return 0.0
    lo, hi = 0.0, 0.2
    for _ in range(200):
        mid = (lo + hi) / 2
        if _annuity(principal, mid, n) > instalment:
            hi = mid
        else:
            lo = mid
    return (lo + hi) / 2


def _monthly_rate(loan):
    """(effective monthly rate, standard instalment) for the loan's terms."""
    p, n = loan["principal"], loan["term_months"]
    if loan.get("instalment"):
        inst = loan["instalment"]
        if loan.get("rate_pa") is not None and loan.get("rate_type") == "reducing":
            return loan["rate_pa"] / 1200, inst
        return _implied_rate(p, inst, n), inst
    rate = loan.get("rate_pa") or 0
    if loan.get("rate_type") == "flat":
        inst = (p + p * rate / 100 * n / 12) / n
        return _implied_rate(p, inst, n), _round(inst)
    r = rate / 1200
    return r, _round(_annuity(p, r, n))


def loan_ids(db):
    return [x["id"] for x in db["loans"]]


def find_loan(db, loan_id=None):
    """The loan with that id, or the only active one when no id is given."""
    if loan_id:
        return find(db, "loans", loan_id)
    active = [x for x in db["loans"] if x["status"] != "closed"] or db["loans"]
    if not active:
        raise GarageError(f"No loan yet. Add one with `{brand.CLI} finance add` (or the Finance page).")
    if len(active) > 1:
        raise GarageError("More than one loan: give its id (" + ", ".join(x["id"] for x in active) + ").")
    return active[0]


# ---------------------------------------------------------------- loans

def _clean_terms(fields, loan=None):
    out = {}
    for key, value in fields.items():
        if value is None:
            continue
        if key in ("principal", "instalment", "rate_pa", "late_rate_pa", "settlement_fee_pct", "fees", "plan_monthly"):
            out[key] = to_number(value, key) if value != "" else None
        elif key in ("term_months", "grace_days", "plan_months"):
            out[key] = to_number(value, key, integer=True) if value != "" else None
        elif key in ("first_due", "start_date", "maturity"):
            out[key] = opt_date(value)
        elif key == "rate_type":
            value = str(value or "reducing").lower()
            if value not in RATE_TYPES:
                raise GarageError("Rate type is reducing or flat.")
            out[key] = value
        elif key == "structure":
            value = str(value or "amortising").lower()
            if value not in STRUCTURES:
                raise GarageError("Structure is amortising (equal instalments) or revolving (interest only, "
                                  "capital whenever you like, such as a credit line or overdraft).")
            out[key] = value
        elif key == "remind_days":
            days = value if isinstance(value, list) else str(value).replace(" ", "").split(",")
            try:
                out[key] = sorted({int(d) for d in days if str(d) != ""}, reverse=True)
            except ValueError:
                raise GarageError("Reminder days are whole numbers, e.g. 7,3,1,0.") from None
        elif key in ("lender", "product", "account", "notes", "contact"):
            out[key] = str(value or "").strip()
    merged = dict(loan or {}, **out)
    if not merged.get("lender"):
        raise GarageError("Give the lender.")
    if not merged.get("principal") or merged["principal"] <= 0:
        raise GarageError("Give the amount financed (principal).")
    if not merged.get("term_months") or merged["term_months"] <= 0:
        raise GarageError("Give the term in months.")
    if not merged.get("first_due"):
        raise GarageError("Give the first instalment's due date.")
    if merged.get("structure") == "revolving":
        if merged.get("rate_pa") is None:
            raise GarageError("A revolving facility needs its interest rate (% a year).")
    elif not merged.get("instalment") and merged.get("rate_pa") is None:
        raise GarageError("Give the monthly instalment, the interest rate, or both.")
    return out


def add_loan(db, **fields) -> dict:
    terms = _clean_terms(fields)
    loan = {
        "id": store._next_id(db, "loans"),
        "lender": "", "product": "", "account": "", "contact": "",
        "structure": "amortising", "maturity": None, "plan_monthly": None, "plan_months": None,
        "principal": None, "instalment": None, "rate_pa": None, "rate_type": "reducing",
        "term_months": None, "first_due": None, "start_date": None, "grace_days": 0,
        "late_rate_pa": None, "settlement_fee_pct": None, "fees": None,
        "remind_days": list(DEFAULT_REMIND_DAYS), "notes": "",
        "overrides": {}, "status": "active", "settled_date": None,
        "steps": [{"id": sid, "title": title, "done": False, "date": None} for sid, title in CLOSING_STEPS],
        "created": now(),
    }
    loan.update(terms)
    loan["start_date"] = loan["start_date"] or store.today()
    db["loans"].append(loan)
    return loan


def update_loan(db, loan_id, fields) -> dict:
    loan = find(db, "loans", loan_id)
    loan.update(_clean_terms(fields, loan))
    return loan


def set_instalment(db, loan_id, number, amount=None, due=None) -> dict:
    """Override one instalment's amount or due date to match the lender's schedule."""
    loan = find(db, "loans", loan_id)
    n = to_number(number, "instalment number", integer=True)
    count = len(_revolving_rows(loan, [])) if loan.get("structure") == "revolving" else loan["term_months"]
    if not n or n < 1 or n > count:
        raise GarageError(f"Instalment number is 1 to {count}.")
    ov = loan["overrides"].setdefault(str(n), {})
    if amount not in (None, ""):
        ov["amount"] = to_number(amount, "amount")
    if due not in (None, ""):
        ov["due"] = parse_date(due)
    if not ov:
        loan["overrides"].pop(str(n), None)
    return loan


def step(db, loan_id, step_id, done=True, date=None, title=None) -> dict:
    """Tick (or untick) a closing step; with `title` and a new id, add your own step."""
    loan = find(db, "loans", loan_id)
    match = next((s for s in loan["steps"] if s["id"] == step_id), None)
    if not match:
        if not title:
            raise GarageError(f"No step '{step_id}'. Steps: " + ", ".join(s["id"] for s in loan["steps"]))
        match = {"id": step_id, "title": str(title).strip(), "done": False, "date": None}
        loan["steps"].append(match)
    match["done"] = bool(done)
    match["date"] = parse_date(date) if done else None
    if title:
        match["title"] = str(title).strip()
    if loan["status"] == "settled" and all(s["done"] for s in loan["steps"]):
        loan["status"] = "closed"
    elif loan["status"] == "closed" and not all(s["done"] for s in loan["steps"]):
        loan["status"] = "settled"
    return match


# ---------------------------------------------------------------- payments

def add_payment(db, loan_id=None, amount=None, date=None, kind="instalment", method="", reference="",
                notes="") -> dict:
    loan = find_loan(db, loan_id)
    amount = to_number(amount, "amount")
    if not amount or amount <= 0:
        raise GarageError("Give the amount paid.")
    kind = (kind or "instalment").lower()
    if kind not in PAYMENT_KINDS:
        raise GarageError("Payment kind is instalment (the monthly payment), capital, drawdown, charge "
                          "(late fee or other charge) or settlement.")
    if kind in ("capital", "drawdown") and loan.get("structure") != "revolving":
        raise GarageError("Capital repayments and drawdowns are for revolving facilities; on this loan use "
                          "instalment or settlement.")
    pay = {
        "id": store._next_id(db, "payments"),
        "loan": loan["id"], "date": parse_date(date), "amount": amount, "kind": kind,
        "method": str(method or "").strip(), "reference": str(reference or "").strip(),
        "notes": str(notes or "").strip(), "attachments": [], "created": now(),
    }
    db["payments"].append(pay)
    st = loan_status(db, loan)
    if loan["status"] == "active" and (kind == "settlement" or st["paid_off"]):
        loan["status"], loan["settled_date"] = "settled", pay["date"]
        step(db, loan["id"], "final_payment", True, pay["date"])
    return pay


def add_monthly_payment(db, loan_id=None, amount=None, date=None, method="", reference="", notes="") -> list:
    """One payment to a revolving facility split the way the plan assumes: the interest due (anything overdue plus
    the month ending within 10 days of the payment) first, the rest off the capital."""
    loan = find_loan(db, loan_id)
    if loan.get("structure") != "revolving":
        raise GarageError("A monthly (interest + capital) payment is for revolving facilities; use instalment here.")
    amount = to_number(amount, "amount")
    if not amount or amount <= 0:
        raise GarageError("Give the amount paid.")
    date = parse_date(date)
    st = loan_status(db, loan)
    horizon = (dt.date.fromisoformat(date) + dt.timedelta(days=10)).isoformat()
    interest = _round(sum(x["amount"] - x["paid"] for x in st["schedule"]
                          if x["state"] not in ("paid", "settled") and x["due"] <= horizon))
    interest = min(interest, amount)
    out = []
    if interest > 0:
        out.append(add_payment(db, loan["id"], interest, date, "instalment", method, reference,
                               (notes + " " if notes else "") + "(interest part of a monthly payment)"))
    if amount - interest > 0.005:
        out.append(add_payment(db, loan["id"], _round(amount - interest), date, "capital", method, reference,
                               (notes + " " if notes else "") + "(capital part of a monthly payment)"))
    return out


def update_payment(db, pay_id, fields) -> dict:
    pay = find(db, "payments", pay_id)
    for key, value in fields.items():
        if value is None:
            continue
        if key == "amount":
            pay[key] = to_number(value, "amount")
        elif key == "date":
            pay[key] = parse_date(value)
        elif key == "kind":
            if value not in PAYMENT_KINDS:
                raise GarageError("Payment kind is instalment, capital, drawdown, charge or settlement.")
            pay[key] = value
        elif key in ("method", "reference", "notes"):
            pay[key] = str(value or "").strip()
    return pay


# ---------------------------------------------------------------- derived figures

def schedule(loan) -> list:
    r, inst = _monthly_rate(loan)
    n, balance = loan["term_months"], float(loan["principal"])
    rows = []
    for k in range(1, n + 1):
        ov = loan["overrides"].get(str(k), {})
        due = ov.get("due") or store._add_months(loan["first_due"], k - 1)
        amount = ov.get("amount")
        interest = _round(balance * r)
        if amount is None:
            amount = inst
            if k == n and not loan.get("instalment"):
                amount = _round(balance + interest)    # computed schedules clear the balance exactly
        principal = _round(min(amount - interest, balance)) if k < n else _round(balance)
        balance = max(0.0, balance - principal)
        rows.append({"n": k, "due": due, "amount": _round(amount), "interest": interest,
                     "principal": principal, "balance": _round(balance)})
    return rows


def loan_status(db, loan, on=None) -> dict:
    if loan.get("structure") == "revolving":
        return revolving_status(db, loan, on)
    on = on or store.today()
    today = dt.date.fromisoformat(on)
    r, inst = _monthly_rate(loan)
    rows = schedule(loan)
    pays = sorted((p for p in db["payments"] if p["loan"] == loan["id"]), key=lambda p: (p["date"], p["id"]))
    toward = [p for p in pays if p["kind"] in ("instalment", "settlement")]
    settled = next((p for p in toward if p["kind"] == "settlement"), None)
    # allocate instalment payments to instalments, oldest first
    queue = [[p["date"], p["amount"], p["id"]] for p in toward if p["kind"] == "instalment"]
    grace = int(loan.get("grace_days") or 0)
    for row in rows:
        need, paid, paid_date, by = row["amount"], 0.0, None, []
        while queue and paid < need - 0.005:
            take = min(queue[0][1], need - paid)
            paid += take
            queue[0][1] -= take
            by.append(queue[0][2])
            paid_date = queue[0][0]
            if queue[0][1] <= 0.005:
                queue.pop(0)
        row["paid"] = _round(paid)
        row["paid_date"] = paid_date if paid >= need - 0.5 else None
        row["payments"] = by
        due = dt.date.fromisoformat(row["due"])
        row["days_left"] = (due - today).days
        if paid >= need - 0.5:
            row["state"] = "paid"
            row["late_days"] = max(0, (dt.date.fromisoformat(paid_date) - due).days - grace)
        elif settled:
            row["state"] = "settled"
        elif row["days_left"] < -grace:
            row["state"] = "overdue"
        elif row["days_left"] <= 7:
            row["state"] = "due"
        else:
            row["state"] = "upcoming" if paid <= 0 else "partial"
        if row["state"] in ("due", "upcoming") and paid > 0:
            row["state"] = "partial" if row["days_left"] >= 0 else "overdue"
    extra = _round(sum(q[1] for q in queue))             # paid in advance beyond the schedule

    total = _round(sum(x["amount"] for x in rows))
    paid_inst = _round(sum(p["amount"] for p in toward if p["kind"] == "instalment"))
    charges = _round(sum(p["amount"] for p in pays if p["kind"] == "charge"))
    unpaid = [x for x in rows if x["state"] not in ("paid", "settled")]
    overdue = [x for x in unpaid if x["state"] == "overdue"]
    arrears = _round(sum(x["amount"] - x["paid"] for x in overdue))
    late_rate = loan.get("late_rate_pa")
    late_est = _round(sum((x["amount"] - x["paid"]) * (late_rate or 0) / 100 / 365 * -x["days_left"]
                          for x in overdue)) if late_rate else None

    # principal still owed: the schedule's principal of every instalment not fully paid,
    # less whatever part-payment went towards it beyond its interest
    out_principal = 0.0
    for x in unpaid:
        out_principal += max(0.0, x["principal"] - max(0.0, x["paid"] - x["interest"]))
    out_principal = _round(max(0.0, out_principal - extra))
    # interest due on overdue instalments, plus interest building up since the last due date
    last_due = max([dt.date.fromisoformat(x["due"]) for x in rows if dt.date.fromisoformat(x["due"]) <= today]
                   or [dt.date.fromisoformat(loan["start_date"])])
    accrued = _round(out_principal * r * 12 / 365 * max(0, (today - last_due).days))
    overdue_interest = _round(sum(max(0.0, x["interest"] - x["paid"]) for x in overdue))
    fee = _round(out_principal * (loan.get("settlement_fee_pct") or 0) / 100)
    settlement = None if settled or not unpaid else _round(out_principal + accrued + overdue_interest + fee + (late_est or 0))
    remaining = _round(sum(x["amount"] - x["paid"] for x in unpaid))
    nxt = next((x for x in unpaid), None)
    late_paid = [x for x in rows if x["state"] == "paid" and x.get("late_days")]
    return {
        "loan": loan, "structure": "amortising",
        "rate_monthly": r, "rate_effective_pa": round(r * 1200, 3), "standard_instalment": inst,
        "rate_note": None if loan.get("rate_pa") is not None and loan.get("rate_type") == "reducing"
        else "implied by the instalment" if loan.get("instalment") else "flat rate converted to reducing balance",
        "schedule": rows,
        "total_payable": total, "total_interest": _round(total - loan["principal"]),
        "paid": paid_inst, "charges_paid": charges, "paid_in_advance": extra,
        "remaining": 0.0 if settled else remaining,
        "instalments_paid": sum(1 for x in rows if x["state"] == "paid"),
        "instalments_total": len(rows),
        "percent": round(100 * (paid_inst + (settled["amount"] if settled else 0)) / total, 1) if total else 0,
        "next": nxt, "overdue_count": len(overdue), "arrears": arrears,
        "arrears_days": -overdue[0]["days_left"] if overdue else 0,
        "late_estimate": late_est, "late_paid_count": len(late_paid),
        "outstanding_principal": 0.0 if settled else out_principal,
        "settlement_estimate": settlement,
        "settlement_saves": _round(remaining - settlement) if settlement else None,
        "interest_paid": _round(sum(min(x["paid"], x["interest"]) for x in rows)),
        "end_date": rows[-1]["due"] if rows else None,
        "paid_off": not unpaid or bool(settled),
        "settled_payment": settled["id"] if settled else None,
        "payments": pays,
    }


# ---------------------------------------------------------------- revolving (interest only)

def _month_end(date_iso):
    d = dt.date.fromisoformat(date_iso)
    nxt = (d.replace(day=28) + dt.timedelta(days=4)).replace(day=1)
    return (nxt - dt.timedelta(days=1)).isoformat()


def maturity(loan):
    return loan.get("maturity") or store._add_months(loan["start_date"], loan["term_months"])


def _balance_events(loan, pays):
    """(date, change) to the amount drawn: capital repaid lowers it, a drawdown raises it."""
    out = []
    for p in pays:
        if p["kind"] == "capital":
            out.append((p["date"], -p["amount"]))
        elif p["kind"] == "drawdown":
            out.append((p["date"], p["amount"]))
    return sorted(out)


def _balance_on(loan, events, day):
    bal = float(loan["principal"])
    for date, change in events:
        if date < day:                 # a payment counts from the next day: interest is charged on the day it's paid
            bal += change
    return max(0.0, bal)


def _revolving_rows(loan, events):
    """Interest periods: from the drawdown to each month end (first_due onwards), the last one ending at maturity.
    Interest is worked out day by day on the amount drawn, at rate/365."""
    end = maturity(loan)
    dues, k = [], 0
    while True:
        due = loan["first_due"] if k == 0 else _month_end(store._add_months(loan["first_due"][:8] + "01", k))
        if due >= end:
            break
        dues.append(due)
        k += 1
    dues.append(end)
    daily = (loan["rate_pa"] or 0) / 100 / 365
    rows, start = [], loan["start_date"]
    for n, due in enumerate(dues, 1):
        ov = loan["overrides"].get(str(n), {})
        due = ov.get("due") or due
        a, b = dt.date.fromisoformat(start), dt.date.fromisoformat(due)
        interest, day = 0.0, a
        while day < b:
            interest += _balance_on(loan, events, day.isoformat()) * daily
            day += dt.timedelta(days=1)
        amount = ov.get("amount")
        rows.append({"n": n, "from": start, "due": due, "days": (b - a).days,
                     "amount": _round(interest if amount is None else amount), "interest": _round(interest),
                     "principal": 0.0, "balance": _round(_balance_on(loan, events, due)),
                     "estimated": amount is None})
        start = due
    return rows


def revolving_status(db, loan, on=None) -> dict:
    on = on or store.today()
    today = dt.date.fromisoformat(on)
    pays = sorted((p for p in db["payments"] if p["loan"] == loan["id"]), key=lambda p: (p["date"], p["id"]))
    events = _balance_events(loan, pays)
    rows = _revolving_rows(loan, events)
    settled = next((p for p in pays if p["kind"] == "settlement"), None)
    grace = int(loan.get("grace_days") or 0)
    queue = [[p["date"], p["amount"], p["id"]] for p in pays if p["kind"] == "instalment"]
    for row in rows:
        need, paid, paid_date, by = row["amount"], 0.0, None, []
        while queue and paid < need - 0.005:
            take = min(queue[0][1], need - paid)
            paid += take
            queue[0][1] -= take
            by.append(queue[0][2])
            paid_date = queue[0][0]
            if queue[0][1] <= 0.005:
                queue.pop(0)
        row["paid"], row["payments"] = _round(paid), by
        row["paid_date"] = paid_date if paid >= need - 0.5 else None
        due = dt.date.fromisoformat(row["due"])
        row["days_left"] = (due - today).days
        if need <= 0.5 or paid >= need - 0.5:
            row["state"] = "paid"
            row["late_days"] = max(0, (dt.date.fromisoformat(paid_date) - due).days - grace) if paid_date else 0
        elif settled and row["due"] > settled["date"]:
            row["state"] = "settled"
        elif row["days_left"] < -grace:
            row["state"] = "overdue"
        elif paid > 0:
            row["state"] = "partial"
        elif row["days_left"] <= 7:
            row["state"] = "due"
        else:
            row["state"] = "upcoming"
    extra = _round(sum(q[1] for q in queue))

    end = maturity(loan)
    balance = 0.0 if settled else _round(_balance_on(loan, events, on))
    drawn_max = max([float(loan["principal"])] + [_balance_on(loan, events, d) for d, _ in events])
    unpaid = [x for x in rows if x["state"] not in ("paid", "settled")]
    overdue = [x for x in unpaid if x["state"] == "overdue"]
    arrears = _round(sum(x["amount"] - x["paid"] for x in overdue))
    capital_overdue = balance > 0.5 and on > end
    if capital_overdue:
        arrears = _round(arrears + balance)
    late_rate = loan.get("late_rate_pa")
    late_est = _round(sum((x["amount"] - x["paid"]) * (late_rate or 0) / 100 / 365 * -x["days_left"] for x in overdue)
                      + (balance * (late_rate or 0) / 100 / 365 * (today - dt.date.fromisoformat(end)).days
                         if capital_overdue else 0)) if late_rate else None
    # interest built up since the last period end, not yet billed
    last = max([x["due"] for x in rows if x["due"] <= on] or [loan["start_date"]])
    daily = (loan["rate_pa"] or 0) / 100 / 365
    accrued = _round(sum(_balance_on(loan, events, (dt.date.fromisoformat(last) + dt.timedelta(days=i)).isoformat())
                         for i in range(max(0, (today - dt.date.fromisoformat(last)).days))) * daily)
    unpaid_billed = _round(sum(x["amount"] - x["paid"] for x in unpaid if x["due"] <= on))
    future_interest = _round(sum(x["amount"] - x["paid"] for x in unpaid if x["due"] > on))
    fee = _round(balance * (loan.get("settlement_fee_pct") or 0) / 100)
    settlement = None if settled or balance <= 0.5 else _round(balance + accrued + unpaid_billed + fee + (late_est or 0))
    interest_paid = _round(sum(p["amount"] for p in pays if p["kind"] == "instalment"))
    capital_paid = _round(sum(p["amount"] for p in pays if p["kind"] == "capital"))
    charges = _round(sum(p["amount"] for p in pays if p["kind"] == "charge"))
    total_interest = _round(sum(x["amount"] for x in rows))
    remaining = 0.0 if settled else _round(balance + sum(x["amount"] - x["paid"] for x in unpaid))
    nxt = next((x for x in unpaid), None)
    return {
        "loan": loan, "structure": "revolving",
        "rate_monthly": (loan["rate_pa"] or 0) / 1200, "rate_effective_pa": float(loan["rate_pa"] or 0),
        "standard_instalment": _round(balance * daily * 30.4375), "rate_note": "interest only, on the amount drawn",
        "schedule": rows,
        "maturity": end, "days_to_maturity": (dt.date.fromisoformat(end) - today).days,
        "capital_outstanding": balance, "capital_paid": capital_paid, "drawn_max": _round(drawn_max),
        "capital_overdue": capital_overdue,
        "interest_per_month": _round(balance * daily * 30.4375), "interest_per_day": _round(balance * daily),
        "accrued_interest": accrued,
        "total_payable": _round(float(loan["principal"]) + total_interest), "total_interest": total_interest,
        "paid": interest_paid, "charges_paid": charges, "paid_in_advance": extra,
        "remaining": remaining, "future_interest": future_interest,
        "instalments_paid": sum(1 for x in rows if x["state"] == "paid"), "instalments_total": len(rows),
        "percent": round(100 * capital_paid / drawn_max, 1) if drawn_max else 0,
        "next": nxt, "overdue_count": len(overdue) + (1 if capital_overdue else 0), "arrears": arrears,
        "arrears_days": max([-x["days_left"] for x in overdue] + ([(today - dt.date.fromisoformat(end)).days]
                                                                    if capital_overdue else [0])),
        "late_estimate": late_est, "late_paid_count": sum(1 for x in rows if x.get("late_days")),
        "outstanding_principal": balance, "settlement_estimate": settlement,
        "settlement_saves": future_interest if settlement else None,
        "interest_paid": interest_paid, "end_date": end,
        "paid_off": bool(settled), "settled_payment": settled["id"] if settled else None,
        "payments": pays,
    }


def _nice(x) -> float:
    """Round up to two significant figures: 1,234 -> 1,300."""
    if x <= 0:
        return 0.0
    unit = 10 ** max(0, len(str(int(x))) - 2)
    return float(-(-x // unit) * unit)


def plan_defaults(loan, st) -> dict:
    """Starting points worked out from the loan itself: clear it by the time the facility ends."""
    months = max(1, min(60, round(st["days_to_maturity"] / 30.4375))) if st["days_to_maturity"] > 0 else 12
    r = (loan["rate_pa"] or 0) / 1200
    level = _annuity(st["capital_outstanding"], r, months)
    return {"months": months, "monthly": _nice(level), "compare": [_nice(level * k) for k in (1, 1.25, 1.5)]}


def plans(db, loan) -> dict | None:
    """The two saved plans (a fixed monthly amount; the level amount that ends it in N months) and a comparison."""
    if loan.get("structure") != "revolving" or loan["status"] != "active":
        return None
    st = loan_status(db, loan)
    if st["capital_outstanding"] <= 0.5:
        return None
    base = plan_defaults(loan, st)
    monthly, months = loan.get("plan_monthly") or base["monthly"], loan.get("plan_months") or base["months"]
    try:
        fixed = project(db, loan, monthly=monthly)
    except GarageError as exc:
        fixed = {"error": str(exc), "monthly": monthly}
    try:
        target = project(db, loan, months=months)
    except GarageError as exc:
        target = {"error": str(exc), "target_months": months}
    compare = []
    for m in dict.fromkeys(base["compare"]):
        try:
            r = project(db, loan, monthly=m)
            compare.append({k: r[k] for k in ("monthly", "months", "end_date", "total_interest", "beyond_maturity",
                                              "balance_at_maturity")})
        except GarageError:
            compare.append({"monthly": m, "months": None})
    return {"fixed": fixed, "target": target, "compare": compare}


def snapshot(db) -> dict:
    out = []
    for loan in db["loans"]:
        st = loan_status(db, loan)
        try:
            st["plans"] = plans(db, loan)
        except GarageError:
            st["plans"] = None
        out.append(st)
    return {"loans": out,
            "payment_kinds": PAYMENT_KINDS, "rate_types": RATE_TYPES}


def due_items(db) -> list:
    """Instalments to show beside service items: overdue ones and the next one within 7 days."""
    out = []
    for loan in db["loans"]:
        if loan["status"] != "active":
            continue
        st = loan_status(db, loan)
        for row in st["schedule"]:
            if row["state"] == "overdue" or (row["state"] in ("due", "partial") and row["days_left"] <= 7):
                what = ("interest payment" if st["structure"] == "revolving"
                        else f"instalment {row['n']} of {loan['term_months']}")
                out.append({"kind": "finance", "loan": loan["id"], "n": row["n"],
                            "title": f"{loan['lender']} {what}",
                            "amount": _round(row["amount"] - row["paid"]), "due_date": row["due"],
                            "days_left": row["days_left"],
                            "state": "overdue" if row["state"] == "overdue" else "soon"})
        if st["structure"] == "revolving" and st["capital_outstanding"] > 0.5 and st["days_to_maturity"] <= 60:
            out.append({"kind": "finance", "loan": loan["id"], "n": None,
                        "title": f"{loan['lender']} capital to repay by {st['maturity']}",
                        "amount": st["capital_outstanding"], "due_date": st["maturity"],
                        "days_left": st["days_to_maturity"],
                        "state": "overdue" if st["capital_overdue"] else "soon"})
    return out


# ---------------------------------------------------------------- calendar feed

def _ics_text(s):
    return str(s).replace("\\", "\\\\").replace(";", "\\;").replace(",", "\\,").replace("\r", "").replace("\n", "\\n")


def _calendar_events(db, lines, stamp, name) -> None:
    prefix = store.currency_prefix(store.currency_of(db))

    def event(uid, date, summary, desc, alarms):
        summary = name + summary
        d = dt.date.fromisoformat(date)
        lines.extend(["BEGIN:VEVENT", f"UID:{db['id']}-{uid}@{brand.SLUG}", f"DTSTAMP:{stamp}",
                      f"DTSTART;VALUE=DATE:{d:%Y%m%d}", f"DTEND;VALUE=DATE:{d + dt.timedelta(days=1):%Y%m%d}",
                      f"SUMMARY:{_ics_text(summary)}", f"DESCRIPTION:{_ics_text(desc)}", "TRANSP:TRANSPARENT"])
        for days in alarms:
            # all-day events start at midnight: 9 am `days` days before, or 8 am on the day itself
            trigger = "PT8H" if days == 0 else f"-P{days - 1}DT15H" if days > 1 else "-PT15H"
            lines.extend(["BEGIN:VALARM", "ACTION:DISPLAY", f"DESCRIPTION:{_ics_text(summary)}",
                          f"TRIGGER:{trigger}", "END:VALARM"])
        lines.append("END:VEVENT")

    for loan in db["loans"]:
        if loan["status"] != "active":
            continue
        st = loan_status(db, loan)
        for row in st["schedule"]:
            if row["state"] in ("paid", "settled"):
                continue
            owed = row["amount"] - row["paid"]
            what = ("interest" if st["structure"] == "revolving"
                    else f"instalment {row['n']}/{loan['term_months']}")
            event(f"{loan['id']}-{row['n']}", row["due"],
                  f"{loan['lender']} {what}: {prefix}{owed:,.2f}",
                  f"{loan.get('product') or 'Loan'} {loan.get('account') or ''}\n"
                  f"Record the payment in the garage (Finance page or `{brand.CLI} finance pay`) once it is made.",
                  [d for d in loan.get("remind_days") or DEFAULT_REMIND_DAYS if d <= 14])
        if st["structure"] == "revolving" and st["capital_outstanding"] > 0.5:
            event(f"{loan['id']}-capital", st["maturity"],
                  f"{loan['lender']}: repay capital {prefix}{st['capital_outstanding']:,.2f} (facility ends)",
                  "The facility ends today: the capital still drawn has to be repaid (or the facility renewed).",
                  [30, 14, 7, 1])
    today = dt.date.today().isoformat()
    rate = store.driving_rate(db)
    u = store.units_for(db)
    rate_note = (f"Dates worked out from the meter are estimates from your recent driving (~{u.use(rate['use_per_day'] * 30)} a month); "
                 f"update the meter (Schedule page or `{brand.CLI} reading`) to keep them close." if rate else "")

    def when(due_date, due_reading):
        """(date, estimated?) whichever of the date and the km comes first; past due → today."""
        by_km = store.date_for_reading(db, due_reading, rate)
        options = [(d, est) for d, est in ((due_date, False), (by_km, True)) if d]
        if not options:
            return None, False
        date, est = min(options)
        return (today, est) if date < today else (date, est)

    for rem in db["reminders"]:
        if rem.get("done"):
            continue
        date, est = when(rem.get("due_date"), rem.get("due_reading"))
        if not date:
            continue
        overdue = (rem.get("due_date") or "9999") < today or (est and date == today)
        alarms = [d for d in store.RENEWALS[rem["renewal"]]["alert_days"] if d <= 30] if rem.get("renewal") else [7, 1]
        km = f" (about {u.use(rem['due_reading'])})" if est else ""
        event(rem["id"], date, ("Overdue: " if overdue else "") + rem["title"] + km,
              "\n".join(x for x in (rem.get("notes") or "", rate_note if est else "") if x), alarms)
    for row in store.schedule_status(db):
        if row["state"] in ("condition", "unknown"):
            continue
        date, est = when(row["due_date"], row["due_reading"])
        if not date:
            continue
        due = " or ".join(x for x in (row["due_date"], u.use(row["due_reading"]) if row["due_reading"] else None) if x)
        event(f"svc-{row['id']}", date,
              ("Overdue: " if row["state"] == "overdue" else "Service: ") + row["name"],
              f"Due {due} (last done {row['last_date']} at {u.use(row['last_reading'] or 0)}).\n"
              + (rate_note + "\n" if est else "")
              + "Record it in the garage afterwards (`" + brand.CLI + " record add … --items " + row["id"] + "`) so the next one moves on.",
              [14, 7, 1])


def calendar(dbs: list) -> str:
    """An iCalendar feed of unpaid instalments, reminders, renewals and service items, with alerts before each.
    With several vehicles, every entry starts with the name of the one it is for."""
    stamp = dt.datetime.now(dt.timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//" + brand.SLUG + "//EN", "CALSCALE:GREGORIAN",
             "METHOD:PUBLISH", f"X-WR-CALNAME:{_ics_text(brand.NAME)}", "REFRESH-INTERVAL;VALUE=DURATION:PT6H",
             "X-PUBLISHED-TTL:PT6H"]

    for db in dbs:
        with store.acting_on(db["id"]):
            try:
                _calendar_events(db, lines, stamp, f"{store.name_of(db)}: " if len(dbs) > 1 else "")
            except GarageError as exc:              # one broken vehicle must not empty the whole feed
                print(f"calendar: {db['id']} left out: {exc}", file=sys.stderr)
    lines.append("END:VCALENDAR")
    folded = []
    for line in lines:                                    # RFC 5545: lines over 75 octets are folded
        while len(line.encode()) > 75:
            cut = 74
            while len(line[:cut].encode()) > 74:
                cut -= 1
            folded.append(line[:cut])
            line = " " + line[cut:]
        folded.append(line)
    return "\r\n".join(folded) + "\r\n"


# ---------------------------------------------------------------- pay-off projections (revolving)

def _project_run(loan, st, monthly, max_months=240):
    """Pay `monthly` at each month end (interest first, the rest off the capital) from today's position."""
    daily = (loan["rate_pa"] or 0) / 100 / 365
    end = st["maturity"]
    unpaid = [x for x in st["schedule"] if x["state"] not in ("paid", "settled")]
    balance = float(st["capital_outstanding"])
    owed_before = sum(x["amount"] - x["paid"] for x in unpaid if x["due"] < store.today())   # arrears first
    first = unpaid[0] if unpaid else None
    prev = first["from"] if first else store.today()
    dues = [x["due"] for x in unpaid]                 # the facility's own dates, ending at maturity
    due = dues[0] if dues else _month_end(store.today())
    rows, total_interest, total_paid = [], 0.0, 0.0
    for n in range(1, max_months + 1):
        days = (dt.date.fromisoformat(due) - dt.date.fromisoformat(prev)).days
        interest = balance * daily * days
        if n == 1 and first:
            interest = max(0.0, interest - first["paid"]) + owed_before
        pay = min(monthly, balance + interest)
        if pay < interest - 0.005:
            return None                                  # never pays off: the payment doesn't cover the interest
        capital = pay - interest
        balance = max(0.0, balance - capital)
        total_interest += interest
        total_paid += pay
        rows.append({"n": n, "due": due, "days": days, "payment": _round(pay), "interest": _round(interest),
                     "capital": _round(capital), "balance": _round(balance), "after_maturity": due > end})
        if balance <= 0.005:
            break
        prev = due
        due = dues[n] if n < len(dues) else _month_end(store._add_months(due[:8] + "01", 1))
        if due <= prev:
            due = _month_end(store._add_months(prev[:8] + "01", 1))
    else:
        return None
    at_maturity = next((r["balance"] for r in reversed(rows) if r["due"] <= end), float(st["capital_outstanding"]))
    return {"monthly": _round(monthly), "months": len(rows), "end_date": rows[-1]["due"],
            "last_payment": rows[-1]["payment"], "total_interest": _round(total_interest),
            "total_paid": _round(total_paid), "rows": rows, "maturity": end,
            "beyond_maturity": rows[-1]["due"] > end,
            "balance_at_maturity": 0.0 if rows[-1]["due"] <= end else _round(at_maturity)}


def project(db, loan, monthly=None, months=None) -> dict:
    """Pay-off plan for a revolving facility: a fixed monthly payment, or the level payment that clears it in `months`."""
    if loan.get("structure") != "revolving":
        raise GarageError("Projections are for revolving facilities (interest monthly, capital any time).")
    st = loan_status(db, loan)
    if st["capital_outstanding"] <= 0.5:
        raise GarageError("Nothing left to pay off.")
    interest_only = _round(sum(x["amount"] - x["paid"] for x in st["schedule"] if x["state"] not in ("paid", "settled")))
    base = {"capital": st["capital_outstanding"], "rate_pa": loan["rate_pa"], "maturity": st["maturity"],
            "interest_only_until_maturity": interest_only, "interest_per_month_now": st["interest_per_month"]}
    if months is not None:
        months = int(months)
        if months < 1 or months > 240:
            raise GarageError("Months is 1 to 240.")
        lo, hi = 0.0, st["capital_outstanding"] * 1.5 + 1
        for _ in range(80):
            mid = (lo + hi) / 2
            run = _project_run(loan, st, mid, months)
            if run and run["months"] <= months:
                hi = mid
            else:
                lo = mid
        run = _project_run(loan, st, hi, months)
        unit = max(1, 10 ** (len(str(int(hi))) - 4))                 # a round figure: 1,234,567 -> 1,235,000
        run["monthly"] = _round(-(-hi // unit) * unit)
        run = _project_run(loan, st, run["monthly"], months) or run
        run["mode"] = "months"
        run["target_months"] = months
    else:
        monthly = to_number(monthly, "monthly payment")
        run = _project_run(loan, st, monthly)
        if not run:
            raise GarageError(f"{monthly:,.0f} a month doesn't cover the interest (about "
                              f"{st['interest_per_month']:,.0f} a month now), so the capital never comes down.")
        run["mode"] = "monthly"
    run["interest_saved_vs_interest_only"] = _round(interest_only - run["total_interest"])
    return dict(base, **run)
