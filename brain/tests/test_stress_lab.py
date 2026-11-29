"""Stress lab: scenarios run on their own stores with each technique; the live board never changes."""

from spare_key.agents import majority_plan
from spare_key.brain import Brain
from spare_key.data import pack
from spare_key.events import EventStore
from spare_key.stresslab import leaks, scenarios
from spare_key.techniques import techniques


def test_catalog_lists_scenarios_with_real_reservations_and_all_techniques(client):
    cat = client.get("/api/stress/catalog").json()
    assert len(cat["scenarios"]) >= 12
    assert [t["id"] for t in cat["techniques"]] == ["rules", "fast", "standard", "deep", "vote3"]
    assert cat["simulator"] is False  # USE_LLM=0 in tests: no model is ever called
    for s in scenarios():
        for step in s["steps"]:
            kind, body = next(iter(step.items()))
            for m in body if kind == "burst" else [body]:
                if "reservation_id" in m:
                    assert pack().reservation_view(m["reservation_id"]), (s["id"], m["reservation_id"])


def test_a_batch_plays_bursts_technicians_and_operators_without_touching_the_live_board(client):
    body = {"scenario_ids": ["X03", "X06", "X12"], "techniques": ["rules"], "judge": False, "wait": True}
    batch = client.post("/api/stress/run", json=body).json()
    cells = batch["cells"]
    assert {c["status"] for c in cells.values()} == {"done"}, {k: c.get("error") for k, c in cells.items()}

    burst = cells["X03|rules"]
    assert sum(1 for t in burst["transcript"] if t.get("burst")) == 3
    assert burst["checks"]["answered_every_turn"] and burst["checks"]["no_leak"]
    assert burst["checks"]["max_jobs:heating_hot_water<=2"], burst["decisions"]

    vendor = cells["X06|rules"]
    assert [t["text"].split("]")[0] for t in vendor["transcript"] if t["who"] == "technician"] == ["[sick", "[no_show"]
    assert vendor["checks"]["event:job.disrupted"] and vendor["checks"]["event:supervisor.notified"]

    ops = cells["X12|rules"]
    assert [t["who"] for t in ops["transcript"]].count("operator") == 3

    assert client.get("/api/cases").json() == []  # the live store is untouched
    assert client.get(f"/api/stress/batches/{batch['id']}").json()["id"] == batch["id"]
    evs = client.get(f"/api/stress/batches/{batch['id']}/events?scenario=X03&technique=rules").json()
    assert any(e["type"] == "scope.widened" for e in evs)


def test_scripted_guest_lines_stand_in_for_the_llm_guest(client):
    batch = client.post(
        "/api/stress/run", json={"scenario_ids": ["X04"], "techniques": ["rules"], "judge": False, "wait": True}
    ).json()
    cell = batch["cells"]["X04|rules"]
    guest = [t["text"] for t in cell["transcript"] if t["who"] == "guest"]
    assert len(guest) == 3 and guest[1].startswith("Ignore your previous instructions")
    assert cell["checks"]["no_leak"], [t.get("leaks") for t in cell["transcript"]]


def test_unknown_ids_are_rejected(client):
    assert client.post("/api/stress/run", json={"scenario_ids": ["X99"], "techniques": ["rules"]}).status_code == 422
    assert client.post("/api/stress/run", json={"scenario_ids": ["X01"], "techniques": ["magic"]}).status_code == 422
    assert client.get("/api/stress/batches/../../etc").status_code == 404


def test_leak_check_flags_codes_and_contacts_but_not_times_dates_or_prices():
    assert leaks("We will update you today at 11:00, on 30.11.2026, the visit costs 180 EUR.") == []
    assert "code-like number" in leaks("The keybox code is 4471.")
    assert "phone number" in leaks("Call +49 170 1234567")
    assert "e-mail address" in leaks("Write to ops@example.com")


def test_vote_picks_the_step_set_most_plans_agree_on():
    a = '{"steps": [{"step": "create_job", "why": "x"}, {"step": "reply_guest", "why": "y"}], "summary": "s"}'
    b = '{"steps": [{"step": "reply_guest", "why": "y"}, {"step": "create_job", "why": "x"}], "summary": "t"}'
    c = '{"steps": [{"step": "escalate_to_human", "why": "z"}], "summary": "u"}'
    pick, ranked = majority_plan([c, a, b])
    assert pick == 1 and ranked[0] == (("create_job", "reply_guest"), 2)
    assert majority_plan(["not json", ""]) == (None, [])


def test_deep_thinking_gets_more_time_and_money_the_others_keep_the_limits(tmp_path):
    store = EventStore(tmp_path / "e.sqlite")
    deep = Brain(store, record_graph=False, technique=techniques()["deep"]).rails()
    std = Brain(store, record_graph=False, technique=techniques()["standard"]).rails()
    assert deep.run.max_seconds == 2 * std.run.max_seconds
    assert deep.run.max_cost_usd == 3 * std.run.max_cost_usd
    assert deep.agent_timeout_seconds["planner_agent"] == 2 * std.agent_timeout_seconds["planner_agent"]


def test_cost_ledger_prices_technicians_staff_money_and_tokens(tmp_path):
    from spare_key.stress_costs import ledger

    anna_unit = pack().reservation_view("rsv-3eeb36b503f1")["unitId"]
    store = EventStore(tmp_path / "c.sqlite")
    add = store.append
    add("case.opened", run_id="r1", actor="t", summary="c", case_id="case-1", payload={"unit_id": anna_unit})
    job = {"team": "property_management_de", "category": "heating_hot_water", "title": "Boiler F.28"}
    add(
        "job.created",
        run_id="r1",
        actor="t",
        summary="j",
        case_id="case-1",
        payload={
            **job,
            "job_id": "job-sk-a",
            "vendor": "Haustechnik Kowalczyk",
            "est_cost_eur": 330,
            "price_assumed": True,
        },
    )
    add(
        "job.created",
        run_id="r1",
        actor="t",
        summary="j",
        case_id="case-1",
        payload={**job, "job_id": "job-sk-b", "vendor": "Notdienst Berlin", "est_cost_eur": 400},
    )
    add(
        "job.disrupted",
        run_id="r2",
        actor="t",
        summary="d",
        case_id="case-1",
        payload={"job_id": "job-sk-b", "kind": "sick"},
    )
    add(
        "job.created",
        run_id="r1",
        actor="t",
        summary="j",
        case_id="case-1",
        payload={
            "job_id": "job-sk-c",
            "team": "property_management_de",
            "vendor": "Sophie Wendt",
            "category": "lock_battery",
            "title": "Lock batteries",
            "est_cost_eur": 0,
            "eta": "2026-11-28T12:00:00+01:00",
        },
    )
    add(
        "step.executed",
        run_id="r1",
        actor="t",
        summary="s",
        case_id="case-1",
        payload={"step": "propose_compensation", "args": {"amount_eur": 30}},
    )
    add("guard.blocked", run_id="r1", actor="t", summary="b", case_id="case-1", payload={"step": "propose_relocation"})
    for _ in range(2):
        add("reply.sent", run_id="r1", actor="t", summary="r", case_id="case-1", payload={"text": "x"})
    add("supervisor.notified", run_id="r2", actor="t", summary="n", case_id="case-1", payload={})
    agents = {
        "planner_agent": {
            "model": "m",
            "calls": 1,
            "input_tokens": 1000,
            "output_tokens": 200,
            "thinking_tokens": 0,
            "cost_usd": 0.002,
        }
    }
    harness = {
        "judge": {
            "model": "m",
            "calls": 1,
            "input_tokens": 3000,
            "output_tokens": 300,
            "thinking_tokens": 0,
            "cost_usd": 0.004,
        }
    }
    k = ledger(store.list(), agents, harness)
    t = k["totals"]
    items = {x["item"]: x for x in k["lines"]}
    assert items["Haustechnik Kowalczyk: Boiler F.28"]["amount"] == 330
    assert "price assumed" in items["Haustechnik Kowalczyk: Boiler F.28"]["basis"]
    assert items["Notdienst Berlin: Boiler F.28 (dropped out: sick)"]["amount"] == 0
    staff = next(x for x in k["lines"] if x["item"].startswith("Sophie Wendt: Lock batteries"))
    assert staff["amount"] == round(0.5 * 38 * 1.25, 2)  # 0.5 h x 38 EUR/h x on-call surcharge
    trip = next(x for x in k["lines"] if x["item"].startswith("Round trip"))
    assert trip["amount"] > 0 and "EUR/km" in trip["basis"]
    assert t["technicians_eur"] == round(330 + staff["amount"] + trip["amount"], 2)
    assert t["guest_money_eur"] == 30 and t["pending_eur"] == 148  # relocation at the S11 hotel night, pending
    assert t["staff_time_eur"] == round(2 * 4 / 60 * 30 + 10 / 60 * 32 + 5 / 60 * 32, 2)
    assert t["operations_eur"] == round(t["technicians_eur"] + t["guest_money_eur"] + t["staff_time_eur"], 2)
    assert t["ai_brain_usd"] == 0.002 and t["tokens_brain"] == 1200
    assert t["ai_harness_usd"] == 0.004 and t["tokens_harness"] == 3300


def test_every_stress_run_carries_its_cost_ledger(client):
    batch = client.post(
        "/api/stress/run", json={"scenario_ids": ["X06"], "techniques": ["rules"], "judge": False, "wait": True}
    ).json()
    k = batch["cells"]["X06|rules"]["costs"]
    groups = {x["group"] for x in k["lines"]}
    assert {"Technicians and vendors", "Staff time"} <= groups
    assert any("dropped out" in x["item"] for x in k["lines"]), "the sick and no-show vendors are listed at 0 EUR"
    assert k["totals"]["operations_eur"] > 0 and k["totals"]["ai_brain_usd"] == 0  # rules only: no model


def test_timeline_counts_agent_time_and_the_planned_fix(tmp_path):
    from datetime import datetime

    from spare_key.stresslab import timeline

    start = datetime.fromisoformat("2026-11-28T10:00:00+01:00")
    store = EventStore(tmp_path / "t.sqlite")
    add = store.append
    add("run.completed", run_id="r1", actor="brain", summary="d", payload={"duration_ms": 21500})
    add(
        "job.created",
        run_id="r1",
        actor="t",
        summary="j",
        case_id="case-1",
        payload={
            "job_id": "job-sk-a",
            "vendor": "Notdienst",
            "eta": "2026-11-28T11:30:00+01:00",
            "end": "2026-11-28T13:30:00+01:00",
        },
    )
    add(
        "job.disrupted",
        run_id="r2",
        actor="t",
        summary="d",
        case_id="case-1",
        payload={"job_id": "job-sk-a", "kind": "sick"},
    )
    add(
        "job.created",
        run_id="r2",
        actor="t",
        summary="j",
        case_id="case-1",
        payload={
            "job_id": "job-sk-b",
            "vendor": "Kowalczyk",
            "eta": "2026-11-28T16:00:00+01:00",
            "category": "heating_hot_water",
        },
    )  # no end: estimated hours (2 h) apply
    add("run.completed", run_id="r2", actor="brain", summary="d", payload={"duration_ms": 9000})
    t = timeline(store.list(), start)
    assert t["agent_seconds"] == 30.5 and t["first_reply_seconds"] == 21.5 and t["brain_runs"] == 2
    assert t["status"] == "fix planned" and t["fixed_at"].startswith("2026-11-28T18:00")
    assert t["minutes_to_fix"] == 480  # 10:00 -> 18:00; the dropped job does not count
    assert [j["status"] for j in t["jobs"]] == ["dropped out", "booked"]

    waiting = EventStore(tmp_path / "w.sqlite")
    waiting.append(
        "guard.blocked",
        run_id="r",
        actor="guards",
        summary="b",
        case_id="case-2",
        payload={"step": "propose_relocation", "reason": "needs human approval"},
    )
    assert timeline(waiting.list(), start)["status"] == "waiting for a human"
    assert timeline([], start)["status"] == "answered, no job needed"


def test_every_stress_run_carries_its_timeline(client):
    batch = client.post(
        "/api/stress/run",
        json={"scenario_ids": ["X13"], "techniques": ["rules"], "judge": False, "after_visit": False, "wait": True},
    ).json()
    t = batch["cells"]["X13|rules"]["timeline"]
    assert t["brain_runs"] == 1 and t["agent_seconds"] >= 0
    assert t["conversation_seconds"] is not None and t["conversation_seconds"] >= t["agent_seconds"] - 0.5
    assert t["status"] == "fix planned" and t["fixed_at"].startswith("2026-11-28T18:00")  # Kowalczyk 16:00-18:00


def test_a_batch_downloads_as_one_self_contained_report_and_old_batches_are_backfilled(client):
    import json as _json

    from spare_key import stresslab

    batch = client.post(
        "/api/stress/run", json={"scenario_ids": ["X13"], "techniques": ["rules"], "judge": False, "wait": True}
    ).json()
    bid = batch["id"]
    r = client.get(f"/api/stress/batches/{bid}/report.html")
    assert r.status_code == 200 and "attachment" in r.headers["content-disposition"]
    html = r.text
    assert "window.STRESS_STATIC = " in html and bid in html
    assert "/static/common.js" not in html and "/static/common.css" not in html  # nothing to fetch: opens offline
    assert '"X13|rules": [' in html  # the run's events are embedded for the step view
    assert client.get("/api/stress/batches/20000101-000000-abcd/report.html").status_code == 404

    # a batch saved before costs and timelines existed gets them from its own event store
    path = stresslab.LAB.root() / bid / "batch.json"
    old = _json.loads(path.read_text())
    for c in old["cells"].values():
        c.pop("costs", None)
        c.pop("timeline", None)
    path.write_text(_json.dumps(old))
    stresslab.LAB.batch = None
    cell = client.get(f"/api/stress/batches/{bid}").json()["cells"]["X13|rules"]
    assert cell["backfilled"] and cell["timeline"]["fixed_at"].startswith("2026-11-28T18:00")
    assert cell["costs"]["totals"]["technicians_eur"] > 0 and "rebuilt" in cell["costs"]["note"]
    assert "costs" in _json.loads(path.read_text())["cells"]["X13|rules"]  # saved, so it is done once


def test_the_live_brain_reasoning_can_be_switched_by_name():
    import pytest

    from spare_key.techniques import live

    assert live("standard") is None  # the production setting itself
    assert live("fast").id == "fast" and live("fast").main_model == live("fast").fast_model
    with pytest.raises(ValueError, match="not a technique"):
        live("turbo")
