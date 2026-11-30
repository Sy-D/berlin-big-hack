"""Daily repair budget: a job that does not fit what is left of the day goes to a person."""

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
