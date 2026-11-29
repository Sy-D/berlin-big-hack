"""The Hausmeister desk: commands from people and reactions to the case brain, written as `hm.ticket.*` events.

People (a Hausmeister, the Verwaltung) change tickets through `command()`; each change must carry a reason, the
evidence it rests on and the reasoning steps. The case brain changes them through `react()`: a booked job opens a
ticket for the building's Hausmeister, a vendor drop-out blocks it and searches the web for alternatives in the
area, a replacement unblocks it, a resolved case closes it. Brain changes take their reason, evidence and reasoning
from the case's own events, so every ticket can be traced back to the guest message and the decisions behind it.
"""

import asyncio
import json
import logging
import threading
import uuid
from collections.abc import Callable

from case_brain.application import local_search
from case_brain.domain.case import current
from case_brain.domain.events import Event
from case_brain.domain.hausmeister import (
    CLOSED,
    PREFIX,
    HmTicket,
    TicketError,
    can_move,
    fold,
    hausmeister_for,
    roster,
)
from case_brain.infrastructure.data_pack import pack
from case_brain.infrastructure.event_store import EventStore

log = logging.getLogger("case_brain")
BRAIN = "hausmeister_desk"
REACTS_TO = {"job.created", "job.disrupted", "case.resolved", "case.reopened", "case.archived"}


def _trace(reason: str, evidence: list[dict] | None, reasoning: list[str] | None) -> dict:
    return {
        "reason": reason[:500],
        "evidence": (evidence or [])[:10],
        "reasoning": [s[:300] for s in (reasoning or [])][:8],
    }


class HausmeisterDesk:
    def __init__(self, store: EventStore, search: local_search.SearchFn | None = None) -> None:
        self.store = store
        self.search = search  # None: Tavily when TAVILY_API_KEY is set
        self.on_search: Callable[[str], None] | None = None  # test hook: called with the ticket id after a search
        self._lock = threading.RLock()  # the event loop and the threadpool both react

    # ---------------- reads ----------------
    def tickets(self) -> dict[str, HmTicket]:
        return fold([e for e in self.store.list() if e.type.startswith(PREFIX)])

    def get(self, ticket_id: str) -> HmTicket:
        t = self.tickets().get(ticket_id)
        if t is None:
            raise TicketError("missing", "ticket not found")
        return t

    def ticket_for_case(self, case_id: str) -> HmTicket | None:
        return next((t for t in self.tickets().values() if t.case_id == case_id and not t.removed), None)

    # ---------------- writes ----------------
    def _put(self, kind: str, t: HmTicket | None, actor: str, summary: str, payload: dict) -> Event:
        own = [t.case_id, t.building_id] if t else []
        refs = [payload.get("ticket_id"), payload.get("case_id"), payload.get("building_id"), *own]
        return self.store.append(
            PREFIX + kind,
            run_id=f"hm-{uuid.uuid4().hex[:10]}",
            actor=actor,
            summary=summary[:300],
            payload=payload,
            refs=[r for r in refs if r],
        )

    def create(
        self,
        *,
        title: str,
        building_id: str,
        by: str,
        reason: str,
        evidence: list[dict] | None = None,
        reasoning: list[str] | None = None,
        unit_id: str | None = None,
        case_id: str | None = None,
        category: str = "default",
        priority: str = "P3",
        hausmeister_id: str | None = None,
        source: str = "human",
        jobs: list[dict] | None = None,
        source_event: str | None = None,
    ) -> HmTicket:
        people = roster()
        hm = people.get(hausmeister_id) if hausmeister_id else hausmeister_for(building_id)
        if hm is None or building_id not in pack().nodes:
            raise TicketError("invalid", "unknown building or Hausmeister")
        if unit_id and (pack().ancestor(unit_id, "building") or {}).get("resourceId") != building_id:
            raise TicketError("invalid", "the flat is not in this building")
        tid = f"hmt-{uuid.uuid4().hex[:10]}"
        prop = pack().ancestor(building_id, "property") or {}
        self._put(
            "created",
            None,
            by,
            f"Ticket for {hm.name}: {title}",
            {
                "ticket_id": tid,
                "title": title[:120],
                "building_id": building_id,
                "property_id": prop.get("resourceId"),
                "unit_id": unit_id,
                "case_id": case_id,
                "category": category,
                "priority": priority,
                "hausmeister_id": hm.id,
                "source": source,
                "jobs": jobs or [],
                "source_event": source_event,
                **_trace(reason, evidence, reasoning),
            },
        )
        return self.get(tid)

    def command(self, ticket_id: str, action: str, *, by: str, reason: str, evidence=None, reasoning=None, **args):
        """A person changes a ticket. `action`: status | update | reassign | remove | archive."""
        t = self.get(ticket_id)
        trace = _trace(reason, evidence, reasoning)
        if t.archived:
            raise TicketError("conflict", "archived tickets are read-only")
        if action == "status":
            to = args["to"]
            if t.removed:
                raise TicketError("conflict", "the ticket was removed")
            if not can_move(t.status, to):
                raise TicketError("conflict", f"cannot move from {t.status} to {to}")
            self._put("status", t, by, f"{t.status} → {to}: {reason}", {"ticket_id": t.id, "to": to, **trace})
            if to == "blocked":
                self._search_soon(t.id, f"marked blocked by {by}")
        elif action == "update":
            fields = {
                k: v for k, v in args.items() if v is not None and k in {"title", "priority", "category", "note", "due"}
            }
            if not fields:
                raise TicketError("invalid", "nothing to update")
            self._put(
                "updated",
                t,
                by,
                f"Updated {', '.join(fields)}: {reason}",
                {"ticket_id": t.id, "fields": fields, **trace},
            )
        elif action == "reassign":
            to = args["to"]
            people = roster()
            if to not in people:
                raise TicketError("invalid", "unknown Hausmeister")
            if to == t.hausmeister_id:
                raise TicketError("conflict", "already assigned to this Hausmeister")
            self._put(
                "reassigned",
                t,
                by,
                f"Reassigned to {people[to].name}: {reason}",
                {"ticket_id": t.id, "from": t.hausmeister_id, "to": to, **trace},
            )
        elif action == "remove":
            if t.removed:
                raise TicketError("conflict", "already removed")
            self._put("removed", t, by, f"Removed: {reason}", {"ticket_id": t.id, **trace})
        elif action == "archive":
            if t.status not in CLOSED and not t.removed:
                raise TicketError("conflict", "close the ticket (done or cancelled) or remove it before archiving")
            self._put("archived", t, by, f"Archived: {reason}", {"ticket_id": t.id, **trace})
        else:
            raise TicketError("invalid", f"unknown action {action}")
        return self.get(t.id)

    # ---------------- web search for alternatives ----------------
    def find_alternatives(self, ticket_id: str, trigger: str, by: str = BRAIN) -> HmTicket:
        t = self.get(ticket_id)
        found = local_search.alternatives(t.category, t.building_id, self.search)
        n = len(found.get("results") or [])
        summary = (
            f"Web search for alternatives near {found['area']}: {n} leads ({trigger})"
            if found.get("available")
            else f"Web search for alternatives skipped: {found.get('note', 'unavailable')} ({trigger})"
        )
        self._put(
            "alternatives",
            t,
            by,
            summary,
            {
                "ticket_id": t.id,
                "trigger": trigger,
                **found,
                **_trace(
                    f"The job on this ticket changed ({trigger}); looked for other technicians and help nearby.",
                    [{"kind": "web", "ref": r["url"], "quote": r["title"]} for r in found.get("results", [])[:5]],
                    [
                        f"Trigger: {trigger}.",
                        f"Searched '{found['query']}' (category {t.category}, area {found['area'] or 'unknown'}).",
                        f"{n} results kept; they are untrusted leads, not bookings.",
                    ],
                ),
            },
        )
        if self.on_search:
            self.on_search(t.id)
        return self.get(t.id)

    def _search_soon(self, ticket_id: str, trigger: str) -> None:
        """Search in the background when an event loop runs (the HTTP app), right away otherwise (scripts, tests)."""
        try:
            loop = asyncio.get_running_loop()
        except RuntimeError:
            self.find_alternatives(ticket_id, trigger)
            return
        loop.run_in_executor(None, self.find_alternatives, ticket_id, trigger)

    # ---------------- reactions to the case brain ----------------
    def handled(self) -> set[str]:
        return {e.payload.get("source_event") for e in self.store.list() if e.type.startswith(PREFIX)} - {None}

    def react(self, ev: Event, live: bool = True) -> HmTicket | None:
        """Turn one case brain event into ticket changes. Idempotent: each source event is handled once."""
        with self._lock:
            return self._react(ev, live)

    def _react(self, ev: Event, live: bool) -> HmTicket | None:
        if ev.type not in REACTS_TO or not ev.case_id or ev.id in self.handled():
            return None
        case_evs = self.store.list(case_id=ev.case_id)
        view = current(ev.case_id, case_evs)
        t = self.ticket_for_case(ev.case_id)
        p = ev.payload
        src = {"source_event": ev.id}
        if ev.type == "job.created":
            job = {k: p.get(k) for k in ("job_id", "team", "title", "vendor", "eta", "category", "est_cost_eur")}
            if t is None:
                building = view.building_id or (pack().ancestor(view.unit_id or "", "building") or {}).get("resourceId")
                if not hausmeister_for(building):
                    return None
                return self.create(
                    title=p.get("title") or (view.case_type or "case").replace("_", " "),
                    building_id=building,
                    unit_id=view.unit_id,
                    case_id=ev.case_id,
                    category=p.get("category") or view.case_type or "default",
                    priority=view.priority or "P3",
                    by=BRAIN,
                    source="brain",
                    jobs=[job],
                    source_event=ev.id,
                    **self._brain_trace(ev, case_evs, "The case brain booked work in this building"),
                )
            if t.archived:
                return None
            self._put(
                "updated",
                t,
                BRAIN,
                f"Job added: {p.get('title')} → {p.get('vendor') or p.get('team')}",
                {"ticket_id": t.id, "fields": {}, "job": job, **src, **self._brain_trace(ev, case_evs, "Another job")},
            )
            if t.status == "blocked":
                self._put(
                    "status",
                    t,
                    BRAIN,
                    f"blocked → in_progress: replacement {p.get('vendor') or p.get('team')} booked",
                    {"ticket_id": t.id, "to": "in_progress", **src, **self._brain_trace(ev, case_evs, "Replacement")},
                )
        elif t is None or t.archived:
            return None
        elif ev.type == "job.disrupted":
            if can_move(t.status, "blocked"):
                self._put(
                    "status",
                    t,
                    BRAIN,
                    f"{t.status} → blocked: {ev.summary}",
                    {
                        "ticket_id": t.id,
                        "to": "blocked",
                        **src,
                        **self._brain_trace(ev, case_evs, "A vendor dropped out"),
                    },
                )
            if live:
                self._search_soon(t.id, f"{p.get('kind', 'change')} of {p.get('job_id')}")
        elif ev.type == "case.resolved" and t.status not in CLOSED and can_move(t.status, "done"):
            self._put(
                "status",
                t,
                BRAIN,
                f"{t.status} → done: case resolved",
                {"ticket_id": t.id, "to": "done", **src, **self._brain_trace(ev, case_evs, "The case was resolved")},
            )
        elif ev.type == "case.reopened" and t.status in CLOSED:
            self._put(
                "status",
                t,
                BRAIN,
                f"{t.status} → open: case reopened",
                {"ticket_id": t.id, "to": "open", **src, **self._brain_trace(ev, case_evs, "The case was reopened")},
            )
        elif ev.type == "case.archived" and (t.status in CLOSED or t.removed):
            self._put(
                "archived",
                t,
                BRAIN,
                "Archived with its case",
                {"ticket_id": t.id, **src, **self._brain_trace(ev, case_evs, "The case was archived")},
            )
        return self.tickets().get(t.id) if t else None

    @staticmethod
    def _brain_trace(ev: Event, case_evs: list[Event], headline: str) -> dict:
        """Reason, evidence and reasoning for a brain-made change, taken from the case's own events."""
        why = [
            e
            for e in case_evs
            if e.seq <= ev.seq
            and e.type
            in {"case.opened", "case.linked", "scope.widened", "step.proposed", "decision.recorded", "job.created"}
        ][-6:]
        reasoning = [f"{e.type}: {e.summary}" for e in why]
        if ev not in why:
            reasoning.append(f"{ev.type}: {ev.summary}")
        evidence = [{"kind": "event", "ref": f"seq:{e.seq}", "quote": e.summary[:300]} for e in [*why, ev][-5:]]
        photo = next((e for e in case_evs if e.type == "photo.received" and e.seq <= ev.seq), None)
        if photo:
            evidence.append({"kind": "photo", "ref": f"seq:{photo.seq}", "quote": photo.summary[:300]})
        return _trace(f"{headline}: {ev.summary}", evidence, reasoning)

    # ---------------- background loop ----------------
    async def run(self) -> None:
        """Follow the event log; catch up on events from before the start without searching the web for them."""
        q = self.store.subscribe()
        try:
            for ev in self.store.list():
                self._safe_react(ev, live=False)
            while True:
                ev = await q.get()
                if ev.type in REACTS_TO:
                    await asyncio.sleep(0)  # let the run that wrote it finish its own events first
                    self._safe_react(ev, live=True)
        finally:
            self.store.unsubscribe(q)

    def _safe_react(self, ev: Event, live: bool) -> None:
        try:
            self.react(ev, live=live)
        except (TicketError, KeyError, ValueError) as exc:  # one odd event must not stop the desk
            log.warning(json.dumps({"event": "hm.react_failed", "type": ev.type, "error": type(exc).__name__}))
