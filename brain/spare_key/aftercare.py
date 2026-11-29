"""After the visit: when is a problem really solved?

HOW_WE_WORK.md: "A case is done only when the fix is confirmed and the guest has been told. A refund alone does not
close a case." and "No answer is not a yes." The brain follows that in code:

1. the technician (or the Hausmeister) reports the visit: `fixed` or `not_fixed` (`visit.reported`);
2. `not_fixed`: a second visit is booked at once with the same workload rules;
3. `fixed`: the guest is told and asked to confirm (`case.waiting`, waiting for the guest, with a time to ask again);
4. the guest answers: yes closes the case (`fix.confirmed`, then `case.resolved`); "still not working" reopens it
   and books a second visit (`fix.rejected`); anything else goes through the normal pipeline;
5. no answer: a reminder at the time to ask again (`reminder.sent`); after the last reminder a person calls the
   guest (`confirmation.missing`). The case stays open: silence never closes it.

`read_answer` is the rule reader for the guest's answer (also the fallback when no model is used). Negative phrases
win over positive ones ("thanks, but it is still cold" is a no).
"""

import re
from datetime import datetime, timedelta
from typing import Literal

from .events import Event
from .playbook import playbook

Answer = Literal["yes", "no", "unclear"]

VISIT_WORDS = {"fixed": "reports the problem is fixed", "not_fixed": "could not fix it on this visit"}

_NO = [
    # en
    r"\bstill\b.{0,25}\b(not|no|broken|cold|leak|dripping|dirty|smell|off|down|nothing|the same)\b",
    r"\b(still|again)\s+(broken|cold|not working|leaking|off|down)\b",
    r"\b(doesn'?t|does not|isn'?t|is not|not|won'?t|didn'?t|did not)\s+(work|working|fixed|solved|help)",
    r"\bbroken again\b",
    r"\bsame problem\b",
    r"\bno (heating|hot water|internet|wifi|wi-fi|power|water)\b",
    # de
    r"\b(immer noch|noch immer|weiterhin|schon wieder)\b",
    r"\b(geht|funktioniert|läuft)\s+(\w+\s+)?(nicht|immer noch nicht|noch nicht)\b",
    r"\b(nicht|kein)\s+(repariert|behoben|warm)\b",
    r"\bkaputt\b",
    # fr
    r"\b(toujours pas|ne marche (toujours )?pas|ne fonctionne (toujours )?pas|pas réparé|encore en panne)\b",
    r"\btoujours (froid|en panne|cassé|pareil)\b",
    # it
    r"\b(ancora (non|rotto|freddo|guasto)|non funziona|non è (stato )?riparat)",
]
_YES = [
    # en
    r"\b(works?|working)\b",
    r"\b(fixed|solved|sorted|repaired)\b",
    r"\b(all good|all fine|everything is fine|it'?s fine|is fine now|perfect|great)\b",
    r"\b(warm|hot water is back|is back)\b",
    r"\byes\b",
    # de
    r"\b(funktioniert|geht wieder|läuft wieder|alles gut|alles in ordnung|repariert|behoben|wieder warm)\b",
    r"\bja\b",
    # fr
    r"\b(ça marche|ca marche|ça fonctionne|fonctionne|c'est réparé|réparé|tout va bien|parfait)\b",
    r"\boui\b",
    # it
    r"\b(funziona|tutto ok|tutto bene|riparato|perfetto)\b",
    r"\bsì\b",
]
_NO_RE = [re.compile(p, re.IGNORECASE) for p in _NO]
_YES_RE = [re.compile(p, re.IGNORECASE) for p in _YES]


def read_answer(text: str) -> Answer:
    """Does the guest confirm the fix? 'no' wins when both a yes and a no phrase appear."""
    t = " ".join((text or "").split())
    if any(r.search(t) for r in _NO_RE):
        return "no"
    if any(r.search(t) for r in _YES_RE):
        return "yes"
    return "unclear"


def rules() -> dict:
    """How long to wait for the guest's answer and how many reminders before a person calls (playbook.yaml)."""
    c = playbook().get("confirm_fix") or {}
    return {
        "ask_again_after_minutes": int(c.get("ask_again_after_minutes", 120)),
        "reminders_before_call": int(c.get("reminders_before_call", 1)),
    }


def _at(e: Event) -> datetime:
    """Operational time of an after-visit event (payload `at`), else the time it was recorded."""
    return datetime.fromisoformat(str(e.payload.get("at") or e.at))


def job_end(p: dict, hours: dict) -> datetime | None:
    """When a booked job is planned to end: `end`, else `eta` (or `start`) plus the category's estimated hours."""
    if p.get("end"):
        return datetime.fromisoformat(str(p["end"]))
    begin = p.get("eta") or p.get("start")
    if not begin:
        return None
    return datetime.fromisoformat(str(begin)) + timedelta(
        hours=float(hours.get(p.get("category") or "", hours["default"]))
    )


def waiting(case_events: list[Event]) -> dict | None:
    """The fix confirmation a case is waiting for, or None.

    Waiting means: the last visit report says fixed, and since then no guest answer (yes or no) and no
    case resolution. Returns the job, when the fix was reported, when to ask again, the reminders sent and whether a
    person was asked to call the guest."""
    reports = [e for e in case_events if e.type == "visit.reported"]
    if not reports or reports[-1].payload.get("outcome") != "fixed":
        return None
    last = reports[-1]
    after = [e for e in case_events if e.seq > last.seq]
    if any(e.type in ("fix.confirmed", "fix.rejected", "case.resolved") for e in after):
        return None
    asks = [e for e in after if e.type == "case.waiting" and e.payload.get("about") == "fix_confirmation"]
    due = asks[-1].payload.get("confirm_by") if asks else None
    return {
        "job_id": last.payload.get("job_id"),
        "reported_at": _at(last).isoformat(),
        "confirm_by": due,
        "reminders": sum(1 for e in after if e.type == "reminder.sent"),
        "handed_over": any(e.type == "confirmation.missing" for e in after),  # a person calls; a late yes still counts
        "reservations": last.payload.get("reservations") or [],
    }


def outcome(case_events: list[Event]) -> dict:
    """Where a case stands after the visit, in words a reader understands, and whether it is solved."""
    if any(e.type == "case.resolved" for e in case_events) and any(e.type == "fix.confirmed" for e in case_events):
        last = [e for e in case_events if e.type == "fix.confirmed"][-1]
        return {"state": "fixed and confirmed", "solved": True, "at": _at(last).isoformat()}
    if any(e.type == "case.resolved" for e in case_events):
        return {"state": "closed without the guest's confirmation", "solved": False, "at": None}
    reports = [e for e in case_events if e.type == "visit.reported"]
    w = waiting(case_events)
    if w and w["handed_over"]:
        return {"state": "fixed, guest not answering: a person calls", "solved": False, "at": None}
    if w:
        return {"state": "fixed, waiting for the guest to confirm", "solved": False, "at": None}
    failed = [
        e
        for e in case_events
        if (e.type == "visit.reported" and e.payload.get("outcome") == "not_fixed") or e.type == "fix.rejected"
    ]
    if failed and not (reports and reports[-1].payload.get("outcome") == "fixed" and reports[-1].seq > failed[-1].seq):
        later = [e for e in case_events if e.seq > failed[-1].seq]
        why = "not fixed on the visit" if failed[-1].type == "visit.reported" else "guest says it is still broken"
        if any(e.type == "job.created" for e in later):
            return {"state": f"{why}: next visit booked", "solved": False, "at": None}
        blocked = [e for e in later if e.type == "guard.blocked" and e.payload.get("step") == "create_job"]
        reason = str(blocked[-1].payload.get("reason", "")) if blocked else ""
        need = "budget approval" if "budget" in reason else "a person (no technician free)"
        return {"state": f"{why}: next visit needs {need}", "solved": False, "at": None}
    return {"state": "", "solved": None, "at": None}
