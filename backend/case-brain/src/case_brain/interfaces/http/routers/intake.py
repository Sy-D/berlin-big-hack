"""Guest reports from the SpareKey guest app, server to server (shared SPAREKEY_BRAIN_TOKEN).

The app knows a property code (the listing reference on the door, for example LST-7304) and the guest's name, never
a reservation id. The brain finds the stay in that flat whose guest has that first name, runs the case, and offers
the case's progress as guest-safe milestones the app shows under the guest's ticket.
"""

import re
import unicodedata
from datetime import UTC, datetime

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field

from case_brain.domain.case import current
from case_brain.infrastructure.data_pack import pack

router = APIRouter()
CASE_ID = re.compile(r"^case-[\w-]{1,35}$")
STAY_ORDER = {"checked_in": 0, "in_house": 0, "confirmed": 1, "upcoming": 1, "checked_out": 2}
STATUS_WORDS = {
    "new": "Received",
    "triaged": "Received",
    "in_progress": "In progress",
    "needs_human": "With our team",
    "resolved": "Resolved",
    "archived": "Closed",
}


class Intake(BaseModel):
    property_code: str = Field(pattern=r"^[A-Z]{2,5}-\d{2,6}$")
    guest_name: str = Field(min_length=1, max_length=100)
    text: str = Field(min_length=2, max_length=1200)


def _authorized(request: Request) -> None:
    adapter = request.app.state.channels.get("sparekey")
    if adapter is None or not adapter.authorized(request):
        raise HTTPException(401, "SpareKey token required")


def _fold(s: str) -> str:
    return "".join(c for c in unicodedata.normalize("NFKD", s.casefold()) if not unicodedata.combining(c))


def find_stay(property_code: str, guest_name: str) -> dict | None:
    """The reservation in the flat with this listing reference whose guest has this first name."""
    unit = next(
        (n for n in pack().nodes.values() if n.get("layer") == "unit" and n.get("idReference") == property_code), None
    )
    if unit is None:
        return None
    first = _fold(guest_name.split()[0]) if guest_name.split() else ""
    stays = [
        v
        for rid, r in pack().reservations.items()
        if r.get("unitResourceId") == unit["resourceId"] and (v := pack().reservation_view(rid))
    ]
    named = [v for v in stays if first and _fold(v.get("guestFirstName") or "") == first]
    named.sort(key=lambda v: STAY_ORDER.get(str(v.get("state") or "").lower(), 3))
    return named[0] if named else None


def _when(iso: str) -> str:
    """'Sat 28 Nov, 16:00' in the flat's local time (the ETA carries its offset)."""
    try:
        return datetime.fromisoformat(str(iso)).strftime("%a %d %b, %H:%M")
    except ValueError:
        return str(iso)[:40]


def milestones(case_id: str, store, hausmeister) -> list[dict]:
    """Guest-safe progress: what happened on the case, in plain words, without internal notes or contact data."""
    out: list[dict] = []
    for e in store.list(case_id=case_id):
        p = e.payload
        text = None
        if e.type == "case.opened":
            text = "Poppy opened a case and passed it to the team."
        elif e.type == "job.created":
            who = p.get("vendor") or str(p.get("team") or "our team").replace("_", " ")
            eta = f", expected {_when(p['eta'])}" if p.get("eta") else ""
            booked = "Replacement booked" if p.get("replaces") else "Booked"
            text = f"{booked}: {who} for {p.get('title') or 'the repair'}{eta}."
        elif e.type == "job.disrupted":
            text = "The booked technician cannot come. We are booking someone else."
        elif e.type == "reply.sent":
            text = p.get("text") or e.summary
        elif e.type == "callback.scheduled":
            text = "We will call you back in the SpareKey app."
        elif e.type == "case.resolved":
            text = "Your case is resolved."
        elif e.type == "case.reopened":
            text = "Your case is open again."
        if text:
            out.append({"id": f"brain-{e.seq}", "at": e.at, "kind": e.type, "body": str(text)[:600]})
    ticket = hausmeister.ticket_for_case(case_id)
    if ticket:
        out.append(
            {
                "id": f"hm-{ticket.id}-{len(ticket.history)}",
                "at": ticket.updated_at,
                "kind": "hausmeister",
                "body": f"Caretaker ticket: {ticket.status.replace('_', ' ')}.",
            }
        )
    return out


@router.post("/api/intake")
async def intake(body: Intake, request: Request) -> dict:
    """A guest report from the SpareKey app: find the stay, run the case brain, return the case and first reply."""
    _authorized(request)
    stay = find_stay(body.property_code, body.guest_name)
    if stay is None:
        return {"matched": False, "case_id": None, "answer": None}
    result = await request.app.state.brain.handle(body.text, stay["id"], "guest")
    return {
        "matched": True,
        "case_id": result.case_id,
        "answer": result.answer,
        "unit": stay.get("unitName"),
        "run_id": result.run_id,
    }


@router.get("/api/intake/{case_id}")
def intake_status(case_id: str, request: Request) -> dict:
    """The case's progress for the guest app."""
    _authorized(request)
    if not CASE_ID.match(case_id):
        raise HTTPException(404, "case not found")
    store = request.app.state.store
    evs = store.list(case_id=case_id)
    if not evs:
        raise HTTPException(404, "case not found")
    view = current(case_id, evs)
    jobs = [
        {"title": j.get("title"), "who": j.get("vendor") or j.get("team"), "eta": j.get("eta")}
        for j in view.jobs
        if isinstance(j, dict)
    ]
    return {
        "case_id": case_id,
        "status": view.status,
        "label": STATUS_WORDS.get(view.status, view.status),
        "priority": view.priority,
        "jobs": jobs,
        "milestones": milestones(case_id, store, request.app.state.hausmeister),
        "checked_at": datetime.now(UTC).isoformat(timespec="seconds"),
    }
