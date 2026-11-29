"""Hausmeister tickets: per-building caretaker work with traced status changes, updates, reassignment, removal and
archive. Each change needs a reason, evidence and a reasoning chain; the history is rebuilt from the event log.

The future Hausmeister portal logs each caretaker in and filters by `hausmeister`; until then `by` names the actor.
"""

import re

from fastapi import APIRouter, HTTPException, Query, Request

from case_brain.application.hausmeister_desk import HausmeisterDesk
from case_brain.domain.hausmeister import CLOSED, STATUSES, TRANSITIONS, TicketError, roster
from case_brain.infrastructure.data_pack import pack
from case_brain.interfaces.http.schemas import (
    HM_ID,
    HmReassignIn,
    HmStatusIn,
    HmTicketIn,
    HmUpdateIn,
    Trace,
)

router = APIRouter()
TICKET_ID = r"^hmt-[0-9a-f]{10}$"
HTTP = {"missing": 404, "conflict": 409, "invalid": 422}


def _desk(request: Request) -> HausmeisterDesk:
    return request.app.state.hausmeister


def _run(fn, *args, **kw) -> dict:
    try:
        return fn(*args, **kw).to_dict()
    except TicketError as exc:
        raise HTTPException(HTTP[exc.code], str(exc)) from exc


def _building_name(bid: str) -> str:
    prop = pack().ancestor(bid, "property") or {}
    ref = (pack().nodes.get(bid) or {}).get("idReference") or bid
    return f"{(prop.get('profile') or {}).get('name') or ''} {ref}".strip()


@router.get("/api/hausmeister")
def hausmeister_list(request: Request) -> list[dict]:
    """The roster: each Hausmeister, their buildings and open ticket counts."""
    tickets = [t for t in _desk(request).tickets().values() if t.active]
    return [
        {
            "id": h.id,
            "name": h.name,
            "area": h.area,
            "languages": list(h.languages),
            "buildings": [{"id": b, "name": _building_name(b)} for b in h.buildings],
            "open": sum(1 for t in tickets if t.hausmeister_id == h.id and t.status not in CLOSED),
            "blocked": sum(1 for t in tickets if t.hausmeister_id == h.id and t.status == "blocked"),
        }
        for h in roster().values()
    ]


@router.get("/api/hausmeister/statuses")
def statuses() -> dict:
    return {"statuses": list(STATUSES), "transitions": {k: sorted(v) for k, v in TRANSITIONS.items()}}


@router.get("/api/hausmeister/tickets")
def tickets(
    request: Request,
    hausmeister: str | None = Query(default=None, pattern=HM_ID),
    building: str | None = Query(default=None, pattern=r"^bld-[\w-]{1,40}$"),
    status: str | None = Query(default=None, pattern=r"^[a-z_]{3,20}$"),
    include: str = Query(default="active", pattern=r"^(active|removed|archived|all)$"),
) -> list[dict]:
    out = []
    for t in _desk(request).tickets().values():
        if include == "active" and not t.active:
            continue
        if include == "removed" and not t.removed:
            continue
        if include == "archived" and not t.archived:
            continue
        if hausmeister and t.hausmeister_id != hausmeister:
            continue
        if building and t.building_id != building:
            continue
        if status and t.status != status:
            continue
        out.append(t.to_dict(with_history=False))
    return sorted(out, key=lambda t: (t["status"] in CLOSED, t["priority"], t["updated_at"]), reverse=False)


@router.get("/api/hausmeister/tickets/{ticket_id}")
def ticket(ticket_id: str, request: Request) -> dict:
    if not _valid(ticket_id):
        raise HTTPException(404, "ticket not found")
    return _run(_desk(request).get, ticket_id)


@router.post("/api/hausmeister/tickets", status_code=201)
def create(body: HmTicketIn, request: Request) -> dict:
    t = body.trace()
    return _run(
        _desk(request).create,
        title=body.title,
        building_id=body.building_id,
        unit_id=body.unit_id,
        case_id=body.case_id,
        category=body.category,
        priority=body.priority,
        hausmeister_id=body.hausmeister_id,
        **t,
    )


def _valid(ticket_id: str) -> bool:
    return re.fullmatch(TICKET_ID, ticket_id) is not None


def _command(request: Request, ticket_id: str, action: str, body: Trace, **args) -> dict:
    if not _valid(ticket_id):
        raise HTTPException(404, "ticket not found")
    return _run(_desk(request).command, ticket_id, action, **body.trace(), **args)


@router.post("/api/hausmeister/tickets/{ticket_id}/status")
def set_status(ticket_id: str, body: HmStatusIn, request: Request) -> dict:
    return _command(request, ticket_id, "status", body, to=body.to)


@router.post("/api/hausmeister/tickets/{ticket_id}/update")
def update(ticket_id: str, body: HmUpdateIn, request: Request) -> dict:
    fields = body.model_dump(include={"title", "priority", "category", "note", "due"})
    return _command(request, ticket_id, "update", body, **fields)


@router.post("/api/hausmeister/tickets/{ticket_id}/reassign")
def reassign(ticket_id: str, body: HmReassignIn, request: Request) -> dict:
    return _command(request, ticket_id, "reassign", body, to=body.to)


@router.post("/api/hausmeister/tickets/{ticket_id}/remove")
def remove(ticket_id: str, body: Trace, request: Request) -> dict:
    return _command(request, ticket_id, "remove", body)


@router.post("/api/hausmeister/tickets/{ticket_id}/archive")
def archive(ticket_id: str, body: Trace, request: Request) -> dict:
    return _command(request, ticket_id, "archive", body)


@router.post("/api/hausmeister/tickets/{ticket_id}/alternatives")
def alternatives(ticket_id: str, body: Trace, request: Request) -> dict:
    """Search the web for alternative technicians and help near the building now (Tavily). Results are untrusted."""
    if not _valid(ticket_id):
        raise HTTPException(404, "ticket not found")
    return _run(_desk(request).find_alternatives, ticket_id, f"asked by {body.by}: {body.reason}"[:200], body.by)
