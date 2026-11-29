"""Cost ledger for one stress-lab run: what the brain's decisions would cost Arbio, line by line.

Every line names its basis, so a reader can tell measured numbers from assumptions:

- technicians and vendors: each booked job at the price the dispatcher used (vendors.yaml: call-out plus estimated
  hours x hourly rate, `price_assumed` when the price is not in the data); a job whose vendor dropped out is listed
  at 0 EUR. Jobs for Arbio's own teams (no external vendor) are priced as staff time: estimated hours x the
  team's hourly cost;
- money for guests: compensation the agent executed counts; compensation, relocation or paid options handed to a
  human are listed as pending (relocation at the S11 hotel price per night);
- staff time: a person checks every reply the agent sends, decides every step handed to a human, and reads every
  supervisor notice;
- AI: tokens and cost per agent, measured by the run's meter (prices from guardrails.yaml), and the test harness
  (LLM guest, LLM technician, judge) apart, because Arbio would not pay for those.

Hourly costs and minutes are team assumptions (STAFF_EUR_PER_HOUR, MINUTES). Operational costs are in EUR, AI costs
in USD (as billed); the two are not converted.
"""

from case_brain.domain.events import Event
from case_brain.domain.playbook import playbook
from case_brain.domain.vendors import directory

HARNESS_ROLES = {"guest": "LLM guest (role-play)", "technician": "LLM technician (role-play)", "judge": "LLM judge"}
# assumption: loaded hourly cost per role (salary + overhead), typical Berlin/Vienna operations roles
STAFF_EUR_PER_HOUR = {
    "guest_comm_de_at": 30,
    "property_management_de": 38,
    "property_management_at": 38,
    "central_ops": 32,
    "guest_experience": 32,
}
# assumption: minutes a person spends on what the agent hands over
MINUTES = {"review_reply": 4, "human_decision": 10, "supervisor_notice": 5}
HOTEL_NIGHT_EUR = 148  # data: hotel price per night in situations.json S11


def _rate(team: str) -> float:
    return float(STAFF_EUR_PER_HOUR.get(team, 30))


def _line(group: str, item: str, amount: float, currency: str, basis: str, **extra) -> dict:
    places = 2 if currency == "EUR" else 6  # AI costs are fractions of a cent
    return {
        "group": group,
        "item": item,
        "amount": round(float(amount), places),
        "currency": currency,
        "basis": basis,
    } | {k: v for k, v in extra.items() if v is not None}


def _job_lines(p: dict, dropped: dict[str, str]) -> list[dict]:
    jid, vendor_name, title = p.get("job_id"), p.get("vendor"), p.get("title") or p.get("category") or "job"
    team = p.get("team") or ""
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
                f"{vendor_name}: {title}" + (" (replacement)" if p.get("replaces") else ""),
                cost,
                "EUR",
                basis,
                when=p.get("eta"),
            )
        ]
    hours_table = directory()["estimated_hours"]
    hours = float(hours_table.get(p.get("category") or "", hours_table["default"]))
    staff_team = team if team in STAFF_EUR_PER_HOUR else "property_management_de"
    rate = _rate(staff_team)
    return [
        _line(
            "Technicians and vendors",
            f"{vendor_name or staff_team}: {title} ({hours:g} h staff time)",
            hours * rate,
            "EUR",
            f"assumption: estimated hours (vendors.yaml) x {rate:.0f} EUR/h ({staff_team})",
            when=p.get("eta") or p.get("due"),
        )
    ]


def ledger(events: list[Event], agent_usage: dict[str, dict], harness_usage: dict[str, dict]) -> dict:
    lines: list[dict] = []
    dropped = {e.payload.get("job_id"): e.payload.get("kind", "") for e in events if e.type == "job.disrupted"}
    for e in events:
        if e.type == "job.created" and e.payload.get("job_id"):
            lines += _job_lines(e.payload, dropped)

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
                amount, basis = HOTEL_NIGHT_EUR, "data: hotel price per night in situations.json S11"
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

    replies = sum(1 for e in events if e.type == "reply.sent")
    if replies:
        mins, rate = MINUTES["review_reply"], _rate("guest_comm_de_at")
        lines.append(
            _line(
                "Staff time",
                f"Guest Communication checks {replies} repl{'y' if replies == 1 else 'ies'} ({mins} min each)",
                replies * mins / 60 * rate,
                "EUR",
                f"assumption: {mins} min to check and send a draft x {rate:.0f} EUR/h",
                qty=replies,
            )
        )
    if seen_blocked:
        mins, rate = MINUTES["human_decision"], _rate("guest_experience")
        lines.append(
            _line(
                "Staff time",
                f"{len(seen_blocked)} decision(s) handed to a human ({mins} min each)",
                len(seen_blocked) * mins / 60 * rate,
                "EUR",
                f"assumption: {mins} min per decision x {rate:.0f} EUR/h (guest experience)",
                qty=len(seen_blocked),
            )
        )
    notices = sum(1 for e in events if e.type == "supervisor.notified")
    if notices:
        mins, rate = MINUTES["supervisor_notice"], _rate("central_ops")
        lines.append(
            _line(
                "Staff time",
                f"Supervisor reads {notices} drop-out notice(s) ({mins} min each)",
                notices * mins / 60 * rate,
                "EUR",
                f"assumption: {mins} min per notice x {rate:.0f} EUR/h (central ops)",
                qty=notices,
            )
        )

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
