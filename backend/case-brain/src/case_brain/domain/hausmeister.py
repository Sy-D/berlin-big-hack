"""Hausmeister tickets: the work a building's caretaker owns, folded from `hm.ticket.*` events.

Every change is an event that carries its trace: `reason` (the argument for the change), `evidence` (what it rests
on: events, jobs, photos, web results, notes) and `reasoning` (the chain of steps from evidence to decision). The
ticket and its full history are rebuilt from the event log, so nothing is ever edited in place. Pure: no I/O.
"""

from dataclasses import asdict, dataclass, field
from pathlib import Path

import yaml

from case_brain.domain.events import Event

ROSTER_PATH = Path(__file__).resolve().parents[1] / "resources" / "hausmeister.yaml"

STATUSES = ("open", "acknowledged", "in_progress", "waiting", "blocked", "done", "cancelled")
CLOSED = frozenset({"done", "cancelled"})
TRANSITIONS: dict[str, frozenset[str]] = {
    "open": frozenset({"acknowledged", "in_progress", "waiting", "blocked", "done", "cancelled"}),
    "acknowledged": frozenset({"in_progress", "waiting", "blocked", "done", "cancelled"}),
    "in_progress": frozenset({"waiting", "blocked", "done", "cancelled"}),
    "waiting": frozenset({"in_progress", "blocked", "done", "cancelled"}),
    "blocked": frozenset({"open", "in_progress", "waiting", "done", "cancelled"}),
    "done": frozenset({"open"}),  # reopen
    "cancelled": frozenset({"open"}),
}
PREFIX = "hm.ticket."


class TicketError(Exception):
    """A change the ticket's state does not allow. `code` maps to HTTP: missing 404, conflict 409, invalid 422."""

    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code


def can_move(src: str, dst: str) -> bool:
    return dst in TRANSITIONS.get(src, frozenset())


@dataclass
class TraceEntry:
    """One change in a ticket's life, with the argument, evidence and reasoning behind it."""

    seq: int
    at: str
    type: str  # created | status | updated | reassigned | removed | archived | alternatives
    actor: str
    summary: str
    reason: str = ""
    evidence: list[dict] = field(default_factory=list)
    reasoning: list[str] = field(default_factory=list)
    changes: dict = field(default_factory=dict)  # field -> [old, new]


@dataclass
class HmTicket:
    id: str
    title: str
    building_id: str
    hausmeister_id: str
    status: str = "open"
    category: str = "default"
    priority: str = "P3"
    property_id: str | None = None
    unit_id: str | None = None
    case_id: str | None = None
    source: str = "human"  # human | brain
    note: str = ""
    due: str | None = None
    jobs: list[dict] = field(default_factory=list)
    alternatives: dict | None = None  # latest web search for replacements and help in the area
    removed: bool = False
    archived: bool = False
    created_at: str = ""
    updated_at: str = ""
    history: list[TraceEntry] = field(default_factory=list)

    @property
    def active(self) -> bool:
        return not self.removed and not self.archived

    def to_dict(self, with_history: bool = True) -> dict:
        out = asdict(self)
        if not with_history:
            out.pop("history")
            out["changes"] = len(self.history)
        return out


def _entry(ev: Event, kind: str, changes: dict | None = None) -> TraceEntry:
    p = ev.payload
    return TraceEntry(
        seq=ev.seq,
        at=ev.at,
        type=kind,
        actor=ev.actor,
        summary=ev.summary,
        reason=p.get("reason", ""),
        evidence=list(p.get("evidence") or []),
        reasoning=list(p.get("reasoning") or []),
        changes=changes or {},
    )


def apply(tickets: dict[str, HmTicket], ev: Event) -> None:
    """Fold one `hm.ticket.*` event into the tickets."""
    if not ev.type.startswith(PREFIX):
        return
    p, kind = ev.payload, ev.type[len(PREFIX) :]
    tid = p.get("ticket_id", "")
    if kind == "created":
        t = HmTicket(
            id=tid,
            title=p["title"],
            building_id=p["building_id"],
            hausmeister_id=p["hausmeister_id"],
            category=p.get("category") or "default",
            priority=p.get("priority") or "P3",
            property_id=p.get("property_id"),
            unit_id=p.get("unit_id"),
            case_id=p.get("case_id"),
            source=p.get("source", "human"),
            jobs=list(p.get("jobs") or []),
            created_at=ev.at,
        )
        tickets[tid] = t
        t.history.append(_entry(ev, kind))
    elif tid not in tickets:
        return
    t = tickets[tid]
    t.updated_at = ev.at
    if kind == "status":
        t.history.append(_entry(ev, kind, {"status": [t.status, p["to"]]}))
        t.status = p["to"]
    elif kind == "updated":
        changes = {k: [getattr(t, k), v] for k, v in (p.get("fields") or {}).items() if hasattr(t, k)}
        for k, (_, v) in changes.items():
            setattr(t, k, v)
        if p.get("job"):
            t.jobs = [j for j in t.jobs if j.get("job_id") != p["job"].get("job_id")] + [p["job"]]
            changes["jobs"] = [None, p["job"].get("job_id")]
        t.history.append(_entry(ev, kind, changes))
    elif kind == "reassigned":
        t.history.append(_entry(ev, kind, {"hausmeister_id": [t.hausmeister_id, p["to"]]}))
        t.hausmeister_id = p["to"]
    elif kind == "removed":
        t.removed = True
        t.history.append(_entry(ev, kind, {"removed": [False, True]}))
    elif kind == "archived":
        t.archived = True
        t.history.append(_entry(ev, kind, {"archived": [False, True]}))
    elif kind == "alternatives":
        t.alternatives = {k: p.get(k) for k in ("query", "area", "available", "results", "trust", "trigger")} | {
            "at": ev.at
        }
        t.history.append(_entry(ev, kind))


def fold(events: list[Event]) -> dict[str, HmTicket]:
    tickets: dict[str, HmTicket] = {}
    for ev in events:
        apply(tickets, ev)
    return tickets


@dataclass(frozen=True)
class Hausmeister:
    id: str
    name: str
    area: str
    buildings: tuple[str, ...]
    languages: tuple[str, ...] = ()


def roster() -> dict[str, Hausmeister]:
    data = yaml.safe_load(ROSTER_PATH.read_text(encoding="utf-8"))
    return {
        h["id"]: Hausmeister(
            h["id"], h["name"], h.get("area", ""), tuple(h["buildings"]), tuple(h.get("languages", []))
        )
        for h in data["hausmeister"]
    }


def search_settings() -> dict:
    return yaml.safe_load(ROSTER_PATH.read_text(encoding="utf-8"))["search"]


def hausmeister_for(building_id: str | None) -> Hausmeister | None:
    return next((h for h in roster().values() if building_id in h.buildings), None) if building_id else None
