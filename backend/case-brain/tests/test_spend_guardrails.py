"""Money limits across tickets: daily repair budget, live jobs per ticket, compensation per ticket, no rebooking of
a vendor that dropped out, and the compliance report that measures every guardrail from the event log."""

import pytest

from case_brain.agents.schemas import Plan, PlannedStep
from case_brain.application.pipeline import planning

ANNA = "rsv-3eeb36b503f1"  # Lindenhof Loft 31, heating, boiler F.28


def _ask(client, text="The heating is off since the night, the boiler shows F.28.", rid=ANNA):
    r = client.post("/api/ask", json={"role": "guest", "reservation_id": rid, "text": text})
    assert r.status_code == 200, r.text
    return r.json()


def _spend(client, **values):
    r = client.put("/api/guardrails", json={"spend": values})
    assert r.status_code == 200, r.text
    return r.json()["spend"]


@pytest.fixture
def limits(client):
    yield
    client.post("/api/guardrails/reset")


def _plan(monkeypatch, steps):
    monkeypatch.setattr(planning, "fallback_plan", lambda *a: Plan(steps=steps, summary="test plan"))


def _events(client, run_id):
    return client.get(f"/api/events?run_id={run_id}").json()


def test_a_tight_daily_repair_budget_sends_the_job_to_a_person(client, limits):
    _spend(client, daily_repair_budget_eur=100)
    res = _ask(client)
    evs = _events(client, res["run_id"])
    search = next(e["payload"] for e in evs if e["type"] == "vendor.search")
    assert search["day_left_eur"] == 100 and search["ticket_left_eur"] > 100
    assert any(
        "daily repair budget" in str(e["payload"].get("reason", "")) for e in evs if e["type"] == "guard.blocked"
    )
    row = next(r for r in client.get("/api/guardrails/compliance").json()["rows"] if r["key"] == "daily_repair_budget")
    assert row["ok"] and row["measured"] <= 100


def test_without_a_daily_limit_the_job_is_booked_and_the_report_says_so(client, limits):
    _spend(client, daily_repair_budget_eur=0)
    res = _ask(client)
    evs = _events(client, res["run_id"])
    job = next(e["payload"] for e in evs if e["type"] == "job.created")
    assert job["booked_on"] == "2026-11-28" and job["est_cost_eur"] > 0
    row = next(r for r in client.get("/api/guardrails/compliance").json()["rows"] if r["key"] == "daily_repair_budget")
    assert row["limit"] == "no limit" and row["measured"] == job["est_cost_eur"]


def test_a_planner_that_wants_too_many_jobs_is_stopped_at_the_ticket_limit(client, limits, monkeypatch):
    _spend(client, max_jobs_per_ticket=2, daily_repair_budget_eur=0)
    _plan(
        monkeypatch,
        [
            PlannedStep(step="create_job", category="heating_hot_water", job_title="Boiler", why="t"),
            PlannedStep(step="create_job", category="lock_battery", job_title="Lock battery", why="t"),
            PlannedStep(step="create_job", category="broken_item", job_title="Shower head", why="t"),
            PlannedStep(step="reply_guest", why="t"),
        ],
    )
    res = _ask(client)
    evs = _events(client, res["run_id"])
    assert sum(1 for e in evs if e["type"] == "job.created") == 2
    assert any("the limit is 2" in str(e["payload"].get("reason", "")) for e in evs if e["type"] == "guard.blocked")
    row = next(r for r in client.get("/api/guardrails/compliance").json()["rows"] if r["key"] == "jobs_per_ticket")
    assert row["ok"] and row["measured"] == 2


def test_compensation_is_capped_per_ticket_in_total_not_only_per_payment(client, limits, monkeypatch):
    """Each payment is within the playbook's single-payment limit; together they are over the ticket's total.
    (A payment from an earlier turn is not repeated: stage skips steps already done on the case.)"""
    _spend(client, compensation_per_ticket_eur=20, daily_repair_budget_eur=0)
    _plan(
        monkeypatch,
        [
            PlannedStep(step="propose_compensation", amount_eur=15, why="t"),
            PlannedStep(step="propose_compensation", amount_eur=15, why="t"),
            PlannedStep(step="reply_guest", why="t"),
        ],
    )
    res = _ask(client)
    evs = _events(client, res["run_id"])
    paid = [e for e in evs if e["type"] == "step.executed" and e["payload"].get("step") == "propose_compensation"]
    assert len(paid) == 1
    assert any("per ticket" in str(e["payload"].get("reason", "")) for e in evs if e["type"] == "guard.blocked")
    rows = {r["key"]: r for r in client.get("/api/guardrails/compliance").json()["rows"]}
    assert rows["compensation_per_ticket"]["ok"] and rows["compensation_per_ticket"]["measured"] == 15


def test_a_vendor_that_dropped_out_is_not_booked_again_by_a_later_message(client, limits):
    _spend(client, daily_repair_budget_eur=0)
    res = _ask(client)
    job = next(e["payload"] for e in _events(client, res["run_id"]) if e["type"] == "job.created")
    assert job["vendor_id"]
    client.post(f"/api/jobs/{job['job_id']}/disruption", json={"kind": "no_show"})
    _ask(client, "Nobody came. When does someone come now?")
    later = [e["payload"] for e in client.get("/api/events").json() if e["type"] == "job.created"][1:]
    assert all(j.get("vendor_id") != job["vendor_id"] for j in later)
    row = next(
        r for r in client.get("/api/guardrails/compliance").json()["rows"] if r["key"] == "no_rebook_after_dropout"
    )
    assert row["ok"]


def test_the_compliance_report_lists_every_guardrail_and_validates_the_patch(client, limits):
    _ask(client)
    rep = client.get("/api/guardrails/compliance").json()
    keys = {r["key"] for r in rep["rows"]}
    assert {
        "run_seconds",
        "run_tokens",
        "run_cost",
        "ticket_budget",
        "daily_repair_budget",
        "jobs_per_ticket",
        "compensation_per_ticket",
        "no_rebook_after_dropout",
        "first_reply",
        "leak_filter",
    } <= keys
    assert rep["runs"] >= 1 and rep["tickets"] >= 1 and isinstance(rep["within"], bool)
    assert client.put("/api/guardrails", json={"spend": {"daily_repair_budget_eur": -1}}).status_code == 422
    assert client.put("/api/guardrails", json={"spend": {"max_jobs_per_ticket": 0}}).status_code == 422


def test_lowering_a_ticket_budget_below_what_is_booked_is_not_counted_as_the_agent_overspending(client, limits):
    _spend(client, daily_repair_budget_eur=0)
    res = _ask(client)
    job = next(e["payload"] for e in _events(client, res["run_id"]) if e["type"] == "job.created")
    assert client.post(f"/api/cases/{res['case_id']}/budget", json={"amount_eur": 50}).status_code == 200
    row = next(r for r in client.get("/api/guardrails/compliance").json()["rows"] if r["key"] == "ticket_budget")
    assert job["est_cost_eur"] > 50 and row["ok"] and "lowered" in row["detail"]
