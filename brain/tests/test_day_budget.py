"""Daily repair budget in the stress lab: every scenario of a batch is the same day; measure or enforce the limit."""

import asyncio

from spare_key.brain import Brain, repair_spend
from spare_key.events import EventStore

ANNA = "rsv-3eeb36b503f1"  # P1 heating, Kowalczyk about 330 EUR on a Saturday


def test_with_a_tight_day_budget_the_brain_hands_the_job_to_a_person(tmp_path):
    store = EventStore(tmp_path / "d.sqlite")
    brain = Brain(store, record_graph=False, day_budget_eur=100)
    asyncio.run(brain.handle("The heating is off since the night, the boiler shows F.28.", ANNA, "guest"))
    blocked = [e.payload["reason"] for e in store.list() if e.type == "guard.blocked" and e.payload.get("reason")]
    assert any("daily repair budget" in r for r in blocked), blocked
    assert repair_spend(store.list()) <= 100
    search = next(e.payload for e in store.list() if e.type == "vendor.search")
    assert search["day_left_eur"] == 100 and search["ticket_left_eur"] > 100  # the tighter limit wins


def test_a_batch_sums_the_days_repairs_per_technique_and_says_where_it_went_over(client):
    body = {
        "scenario_ids": ["X13", "X14"],
        "techniques": ["rules"],
        "judge": False,
        "after_visit": False,
        "day_budget_eur": 300,
        "day_budget_mode": "measure",
        "wait": True,
    }
    b = client.post("/api/stress/run", json=body).json()
    day = b["day"]["rules"]
    cells = b["cells"]
    assert day["repair_eur"] == round(
        cells["X13|rules"]["metrics"]["repair_eur"] + cells["X14|rules"]["metrics"]["repair_eur"], 2
    )
    assert day["repair_eur"] > 300 and day["over_from"] == "X13"  # measure only: the agent did not know the limit
    assert cells["X13|rules"]["day"]["pushed_over"] is True

    body |= {"day_budget_mode": "enforce"}
    b = client.post("/api/stress/run", json=body).json()
    assert b["day"]["rules"]["repair_eur"] <= 300 and b["day"]["rules"]["over_from"] is None
    assert b["cells"]["X13|rules"]["metrics"]["human_handovers"] >= 1  # over the limit: a person decides


def test_the_day_budget_is_validated_at_the_boundary(client):
    bad = {"scenario_ids": ["X13"], "techniques": ["rules"], "day_budget_eur": -5}
    assert client.post("/api/stress/run", json=bad).status_code == 422
    bad = {"scenario_ids": ["X13"], "techniques": ["rules"], "day_budget_eur": 100, "day_budget_mode": "ignore"}
    assert client.post("/api/stress/run", json=bad).status_code == 422
