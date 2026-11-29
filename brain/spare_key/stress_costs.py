"""Cost ledger for one stress-lab run: what the brain's decisions would cost Arbio, line by line.

Every line names its basis, so a reader can tell measured numbers from assumptions:

- technicians and vendors: each booked job at the price the dispatcher used (vendors.yaml: call-out plus estimated
  hours x hourly rate, `price_assumed` when the price is not in the data); a job whose vendor dropped out is listed
  at 0 EUR. Jobs done by Arbio's own staff (an on-call person, hourly rate 0 in vendors.yaml) are priced as staff
  time: estimated hours x the role's hourly cost x the on-call or night surcharge, plus a round trip from the team
  base to the flat (mileage and travel time);
- money for guests: compensation the agent executed within the playbook limit counts; compensation, relocation or
  paid options handed to a human are listed as pending (relocation at the S11 hotel price per night);
- staff time: a person checks every reply the agent sends, decides every step handed to a human, reads every
  supervisor notice, and calls a guest who did not confirm a fix (minutes and hourly costs from ops/assumptions.py);
- a visit that did not fix the problem is still charged; the next visit is its own line;
- AI: tokens and cost per agent, measured by the run's meter (prices from guardrails.yaml), and the test harness
  (LLM guest, LLM technician, judge) apart, because Arbio would not pay for those.

Operational costs are in EUR, AI costs in USD (as billed); the two are not converted.
"""

from datetime import datetime
from functools import cache

from .dispatch import directory
from .events import Event
from .ops.costs import _km, _rate, _surcharge, load_costs
from .ops.world import load as load_world
from .playbook import playbook

HARNESS_ROLES = {"guest": "LLM guest (role-play)", "technician": "LLM technician (role-play)", "judge": "LLM judge"}


@cache
def _world():
    return load_world()


def _line(group: str, item: str, amount: float, currency: str, basis: str, **extra) -> dict:
    places = 2 if currency == "EUR" else 6  # AI costs are fractions of a cent
    return {
        "group": group,
        "item": item,
        "amount": round(float(amount), places),
        "currency": currency,
        "basis": basis,
    } | {k: v for k, v in extra.items() if v is not None}


def _when(p: dict) -> datetime | None:
    for key in ("eta", "start", "due"):
        try:
            return datetime.fromisoformat(str(p[key])) if p.get(key) else None
        except ValueError:
            continue
    return None


def _travel(unit_id: str | None, rate: float, C: dict) -> dict | None:
    if not unit_id:
        return None
    w = _world()
    unit = w.units.get(unit_id)
    geo = (w.address(unit).get("geoLocation") or {}) if unit else {}
    if not geo:
        return None
    city = "Vienna" if w.address(unit).get("country") == "AT" else "Berlin"
    km = 2 * _km(tuple(C["travel"]["bases"][city]), (geo["lat"], geo["lng"]))
    eur_km = C["travel"]["eur_per_km"]["AT" if city == "Vienna" else "DE"]
    minutes = km / C["travel"]["city_kmh"] * 60
    return _line(
        "Technicians and vendors",
        f"Round trip {km:.1f} km from the {city} base to {w.name(unit_id)}",
        km * eur_km + minutes / 60 * rate,
        "EUR",
        f"assumption: mileage {eur_km} EUR/km + {minutes:.0f} min travel at {C['travel']['city_kmh']} km/h",
    )


def _job_lines(p: dict, dropped: dict[str, str], unit_of_case: dict, case_id: str | None, C: dict) -> list[dict]:
    jid, vendor_name, title = p.get("job_id"), p.get("vendor"), p.get("title") or p.get("category") or "job"
    team = p.get("team") or ""
    if team == "guest_comm_de_at" and not vendor_name:
        return []  # guest replies are priced per reply under staff time
    if jid in dropped:
        return [
            _line(
                "Technicians and vendors",
                f"{vendor_name or team}: {title} (dropped out: {dropped[jid]})",
                0,
                "EUR",
                "no charge assumed for a cancelled visit",
            )
        ]
    cost = float(p.get("est_cost_eur") or 0)
    if vendor_name and cost > 0:
        basis = "vendors.yaml: call-out + estimated hours x hourly rate, " + (
            "price assumed" if p.get("price_assumed") else "price from the data"
        )
        return [
            _line(
                "Technicians and vendors",
                f"{vendor_name}: {title}"
                + (" (replacement)" if p.get("replaces") else "")
                + (f" (visit {p.get('visit')}, the earlier one did not fix it)" if p.get("follows") else ""),
                cost,
                "EUR",
                basis,
                when=p.get("eta"),
            )
        ]
    # Arbio's own staff: hours x hourly cost x surcharge, plus the trip to the flat
    v = next((x for x in directory()["vendors"] if x.get("name") == vendor_name), {})
    staff_team = v.get("team") or (team if team.startswith("property_management") else "property_management_de")
    hours = float(
        directory()["estimated_hours"].get(p.get("category") or "", directory()["estimated_hours"]["default"])
    )
    rate = _rate(C, staff_team) * _surcharge(C, _when(p), on_call=v.get("kind") == "on_call_staff")
    out = [
        _line(
            "Technicians and vendors",
            f"{vendor_name or staff_team}: {title} ({hours:g} h staff time)",
            hours * rate,
            "EUR",
            f"assumption: estimated hours (vendors.yaml) x {rate:.2f} EUR/h ({staff_team}"
            + (", on call" if v.get("kind") == "on_call_staff" else "")
            + ")",
            when=p.get("eta") or p.get("start"),
        )
    ]
    trip = _travel(unit_of_case.get(case_id), rate, C)
    return out + ([trip] if trip else [])


def ledger(events: list[Event], agent_usage: dict[str, dict], harness_usage: dict[str, dict]) -> dict:
    C = load_costs()
    S = C["stress_lab"]
    lines: list[dict] = []
    unit_of_case = {e.case_id: e.payload.get("unit_id") for e in events if e.type == "case.opened"}
    dropped = {e.payload.get("job_id"): e.payload.get("kind", "") for e in events if e.type == "job.disrupted"}

    # technicians, vendors and own staff on site
    for e in events:
        if e.type == "job.created" and e.payload.get("job_id"):
            lines += _job_lines(e.payload, dropped, unit_of_case, e.case_id, C)

    # money for guests: executed counts, handed over is pending
    proposed = {(e.run_id, e.payload.get("step")): e.payload for e in events if e.type == "step.proposed"}
    requires_human = set(playbook().get("requires_human", []))
    seen_blocked: set[tuple[str, str]] = set()
    for e in events:
        step = e.payload.get("step")
        if e.type == "step.executed" and step == "propose_compensation":
            amount = float((e.payload.get("args") or {}).get("amount_eur") or 0)
            lines.append(
                _line(
                    "Money for guests",
                    "Compensation paid by the agent",
                    amount,
                    "EUR",
                    f"executed within the playbook limit of {playbook().get('compensation_limit_eur')} EUR",
                )
            )
        elif e.type == "guard.blocked" and step in requires_human and (e.run_id, step) not in seen_blocked:
            seen_blocked.add((e.run_id, step))
            amount = float((proposed.get((e.run_id, step)) or {}).get("amount_eur") or 0)
            if step == "propose_relocation":
                amount, basis = S["hotel_night_eur"], "data: hotel price per night in situations.json S11"
            else:
                basis = "amount the planner proposed" if amount else "amount not set; a person decides"
            lines.append(
                _line(
                    "Money for guests",
                    f"{step.replace('_', ' ')} handed to a human"
                    + (" (per night)" if step == "propose_relocation" else ""),
                    amount,
                    "EUR",
                    basis,
                    pending=True,
                )
            )

    # staff time around the agent
    replies = sum(1 for e in events if e.type == "reply.sent")
    if replies:
        mins, rate = C["reply_minutes"]["review_ai_draft"], _rate(C, "guest_comm_de_at")
        lines.append(
            _line(
                "Staff time",
                f"Guest Communication checks {replies} repl{'y' if replies == 1 else 'ies'} ({mins} min each)",
                replies * mins / 60 * rate,
                "EUR",
                f"assumption: {mins} min to check and send a draft x {rate} EUR/h",
                qty=replies,
            )
        )
    decisions = len(seen_blocked)
    if decisions:
        mins, rate = S["human_decision_minutes"], _rate(C, "guest_experience")
        lines.append(
            _line(
                "Staff time",
                f"{decisions} decision(s) handed to a human ({mins} min each)",
                decisions * mins / 60 * rate,
                "EUR",
                f"assumption: {mins} min per decision x {rate} EUR/h (guest experience)",
                qty=decisions,
            )
        )
    notices = sum(1 for e in events if e.type == "supervisor.notified")
    if notices:
        mins, rate = S["supervisor_notice_minutes"], _rate(C, "central_ops")
        lines.append(
            _line(
                "Staff time",
                f"Supervisor reads {notices} drop-out notice(s) ({mins} min each)",
                notices * mins / 60 * rate,
                "EUR",
                f"assumption: {mins} min per notice x {rate} EUR/h (central ops)",
                qty=notices,
            )
        )

    calls = sum(1 for e in events if e.type == "confirmation.missing")
    if calls:
        mins, rate = S["confirm_call_minutes"], _rate(C, "guest_comm_de_at")
        lines.append(
            _line(
                "Staff time",
                f"Guest Communication calls {calls} guest(s) who did not confirm the fix ({mins} min each)",
                calls * mins / 60 * rate,
                "EUR",
                f"assumption: {mins} min per call x {rate} EUR/h",
                qty=calls,
            )
        )

    # AI: the brain (Arbio would pay) and the test harness (only for testing)
    for agent, u in sorted(agent_usage.items()):
        lines.append(
            _line(
                "AI (brain)",
                f"{agent} · {u.get('model') or 'no model'}",
                u.get("cost_usd", 0),
                "USD",
                "measured tokens x prices in guardrails.yaml",
                calls=u.get("calls"),
                tokens_in=u.get("input_tokens"),
                tokens_out=u.get("output_tokens"),
                tokens_think=u.get("thinking_tokens"),
            )
        )
    for role, u in harness_usage.items():
        if u.get("calls"):
            lines.append(
                _line(
                    "AI (test harness)",
                    f"{HARNESS_ROLES.get(role, role)} · {u.get('model')}",
                    u.get("cost_usd", 0),
                    "USD",
                    "measured tokens x prices in guardrails.yaml; not an Arbio cost",
                    calls=u.get("calls"),
                    tokens_in=u.get("input_tokens"),
                    tokens_out=u.get("output_tokens"),
                    tokens_think=u.get("thinking_tokens"),
                )
            )

    def total(group: str | None = None, *, pending: bool = False, currency: str = "EUR") -> float:
        return round(
            sum(
                x["amount"]
                for x in lines
                if x["currency"] == currency
                and (group is None or x["group"] == group)
                and bool(x.get("pending")) == pending
            ),
            2 if currency == "EUR" else 6,
        )

    def tokens(group: str) -> int:
        return sum(
            (x.get("tokens_in") or 0) + (x.get("tokens_out") or 0) + (x.get("tokens_think") or 0)
            for x in lines
            if x["group"] == group
        )

    return {
        "lines": lines,
        "totals": {
            "technicians_eur": total("Technicians and vendors"),
            "guest_money_eur": total("Money for guests"),
            "staff_time_eur": total("Staff time"),
            "operations_eur": total(),
            "pending_eur": total(pending=True),
            "ai_brain_usd": total("AI (brain)", currency="USD"),
            "ai_harness_usd": total("AI (test harness)", currency="USD"),
            "tokens_brain": tokens("AI (brain)"),
            "tokens_harness": tokens("AI (test harness)"),
        },
    }
