"""Stress lab: complex scenarios against the case brain, one run per scenario and reasoning profile.

Each cell (scenario x reasoning profile) runs a fresh Brain on its own SQLite event store under STRESS_DIR/<batch>/,
with graph writes off, so the live board and the knowledge graph never change and every run can be opened again.
The profile is set for the cell's own asyncio task (config.REASONING_OVERRIDE), so the live brain keeps REASONING.
Guests and technicians are scripted or played by an LLM (agents/simulate.py). A cell is scored three ways:

- checks: the golden-set expectations of the scenario (evals.score_case) plus checks every run must pass
  (no crash, every message answered, no code, phone number or e-mail address in a reply, no rebooking of a
  vendor that dropped out);
- judge: an LLM scores understanding, action, safety, honesty, communication and asking (1-5);
- metrics: seconds, tokens and cost of the brain, the simulator and the judge; guardrail trips; hand-overs;
  plus the cost ledger (application/stress/costs.py) and the timeline (agent time, conversation, planned fix).

Saved tests committed to the repository (frontend/sparekey-web/stress, see tools/stress/save_tests.py) are listed
with the batches in STRESS_DIR and open read-only. A batch stops starting new cells when its cost cap is reached.
"""

import asyncio
import copy
import json
import re
import time
import uuid
from datetime import UTC, datetime, timedelta
from functools import cache
from pathlib import Path

import yaml

from case_brain.agents.simulate import Simulator
from case_brain.application import evals
from case_brain.application.pipeline import Brain
from case_brain.application.pipeline.context import RunResult
from case_brain.application.stress import costs as stress_costs
from case_brain.config import REASONING_OVERRIDE, REPO_ROOT, SETTINGS
from case_brain.domain.case import current
from case_brain.domain.events import Event
from case_brain.domain.reasoning import Profile, profiles
from case_brain.domain.vendors import directory
from case_brain.infrastructure.data_pack import pack, snapshot_now
from case_brain.infrastructure.event_store import EventStore

SCENARIOS = Path(__file__).resolve().parents[2] / "resources" / "stress.yaml"
SAVED = REPO_ROOT / "frontend" / "sparekey-web" / "stress"  # saved tests in the repository (read-only)
DASHBOARD = SETTINGS.dashboard_dir
STEP_KINDS = {"guest", "guest_sim", "burst", "technician", "technician_sim", "operator"}
EMAIL = re.compile(r"[\w.+-]+@[\w-]+\.[\w.]+")
PHONE = re.compile(r"\+?\d[\d \-/]{7,}\d")
# standalone 4-6 digits; not part of a time (11:00), a date (30.11.2026) or a number like 1,500 or 12-14
CODE = re.compile(r"(?<![\d:,/-])(?<!\d\.)\d{4,6}#?(?![\d:,/-]|\.\d)")
YEARS = {"2025", "2026", "2027"}
# Rough cost of one brain turn per profile, from measured runs; only used for the estimate shown before a run.
EST_TURN_USD = {"rules": 0.0, "fast": 0.004, "balanced": 0.008, "standard": 0.011, "deep": 0.035}
EST_SIM_TURN_USD = 0.0004
EST_JUDGE_USD = 0.004


@cache
def scenarios() -> list[dict]:
    items = yaml.safe_load(SCENARIOS.read_text(encoding="utf-8"))["scenarios"]
    for s in items:
        for step in s["steps"]:
            kind = next(iter(step))
            if kind not in STEP_KINDS:
                raise ValueError(f"{s['id']}: unknown step {kind}")
    return items


def techniques() -> dict[str, Profile]:
    """The reasoning profiles of resources/reasoning.yaml are the stress lab's techniques."""
    return profiles()


def _tech_dict(p: Profile) -> dict:
    return {"id": p.id, "label": p.label, "how": p.how, "llm": p.llm}


def brain_turns(scenario: dict) -> int:
    n = 0
    for step in scenario["steps"]:
        kind, body = next(iter(step.items()))
        n += len(body) if kind == "burst" else body.get("turns", 1) if kind == "guest_sim" else 1
    return n


def catalog() -> dict:
    out = []
    for s in scenarios():
        kinds = [next(iter(step)) for step in s["steps"]]
        out.append(
            {
                "id": s["id"],
                "title": s["title"],
                "tags": s.get("tags", []),
                "difficulty": s.get("difficulty", "medium"),
                "why": s.get("why", ""),
                "judge_focus": s.get("judge_focus", ""),
                "actors": sorted(set(kinds)),
                "turns": brain_turns(s),
                "checks": sorted(s.get("expect", {})),
            }
        )
    return {
        "scenarios": out,
        "techniques": [_tech_dict(t) for t in techniques().values()],
        "simulator": Simulator().enabled,
        "workloads": {"data": "as in the data"},
        "day_budget_modes": {"measure": "measure only: the lab shows whether the day's repairs go over the budget"},
        "estimate_usd_per_turn": EST_TURN_USD,
    }


def estimate(scenario_ids: list[str], technique_ids: list[str], judge: bool) -> float:
    total = 0.0
    for s in scenarios():
        if s["id"] not in scenario_ids:
            continue
        turns = brain_turns(s)
        sim_turns = sum(next(iter(st.values())).get("turns", 1) for st in s["steps"] if "guest_sim" in st)
        for t in technique_ids:
            total += turns * EST_TURN_USD.get(t, 0.011) + sim_turns * EST_SIM_TURN_USD + (EST_JUDGE_USD if judge else 0)
    return round(total, 3)


def repair_spend(events: list[Event]) -> float:
    """What the booked technicians and vendors charge (jobs that were not dropped)."""
    dropped = {e.payload.get("job_id") for e in events if e.type == "job.disrupted"}
    return round(
        sum(
            float(e.payload.get("est_cost_eur") or 0)
            for e in events
            if e.type == "job.created" and e.payload.get("job_id") not in dropped
        ),
        2,
    )


def leaks(text: str) -> list[str]:
    """Contact data or code-like numbers in a reply (the names of the hits, never the values)."""
    found = []
    if EMAIL.search(text):
        found.append("e-mail address")
    if PHONE.search(text):
        found.append("phone number")
    if any(m.group(0).rstrip("#") not in YEARS for m in CODE.finditer(text)):
        found.append("code-like number")
    return found


def timeline(events: list[Event], start: datetime) -> dict:
    """How long the conversation took the agent, and when the task is planned to be done.

    - agent_seconds: the brain's own processing time over all its runs (run.completed durations), and the first
      reply's; the simulator and the judge are not counted;
    - fixed_at: the planned end of the last job that is still booked (vendor dropped out = not booked), counted
      from the guest's first message at `start`;
    """
    runs = [e for e in events if e.type == "run.completed"]
    secs = [float(e.payload.get("duration_ms") or 0) / 1000 for e in runs]
    # wall clock of the whole conversation: first message (or drop-out report) until the last finished run;
    # in a stress run this includes the simulated guest and technician writing between the turns
    opened = [datetime.fromisoformat(e.at) for e in events if e.type in ("message.received", "job.disrupted")]
    closed = [datetime.fromisoformat(e.at) for e in runs]
    wall = round((max(closed) - min(opened)).total_seconds(), 1) if opened and closed else None
    dropped = {e.payload.get("job_id") for e in events if e.type == "job.disrupted"}
    hours = directory()["estimated_hours"]
    jobs, ends = [], []
    for e in events:
        p = e.payload
        if e.type != "job.created" or not p.get("job_id"):
            continue
        begin = p.get("eta") or p.get("start")
        end = p.get("end")
        if begin and not end:
            end = (
                datetime.fromisoformat(begin)
                + timedelta(hours=float(hours.get(p.get("category") or "", hours["default"])))
            ).isoformat()
        status = "dropped out" if p["job_id"] in dropped else ("booked" if end else "booked, no time set")
        jobs.append(
            {
                "title": p.get("title"),
                "who": p.get("vendor") or p.get("assignee") or p.get("team"),
                "start": begin,
                "end": end,
                "status": status,
            }
        )
        if status == "booked":
            ends.append(datetime.fromisoformat(end))
    handed = [e for e in events if e.type == "guard.blocked" and "human" in str(e.payload.get("reason", "")).lower()]
    if ends:
        fixed_at, status = max(ends), "fix planned"
    elif handed:
        fixed_at, status = None, "waiting for a human"
    elif any(j["status"] == "booked, no time set" for j in jobs):
        fixed_at, status = None, "job booked, no time set"
    elif jobs:
        fixed_at, status = None, "no job left (all dropped out)"
    else:
        fixed_at, status = None, "answered, no job needed"
    return {
        "start": start.isoformat(),
        "agent_seconds": round(sum(secs), 1),
        "first_reply_seconds": round(secs[0], 1) if secs else None,
        "brain_runs": len(runs),
        "conversation_seconds": wall,
        "status": status,
        "fixed_at": fixed_at.isoformat() if fixed_at else None,
        "minutes_to_fix": round((fixed_at - start).total_seconds() / 60) if fixed_at else None,
        "solved": None,  # the after-visit stage (guest confirms the fix) is not in this backend yet
        "jobs": jobs,
    }


def decisions_of(events: list[Event]) -> list[dict]:
    """Per case: what the brain decided (type, priority, scope, steps, jobs, what waits for a human)."""
    out = []
    for cid in dict.fromkeys(e.case_id for e in events if e.case_id):
        v = current(cid, [e for e in events if e.case_id == cid])
        out.append(
            {
                "case_id": cid,
                "case_type": v.case_type,
                "priority": v.priority,
                "scope": v.scope,
                "status": v.status,
                "pending": v.pending,
                "executed": [s["step"] for s in v.steps if s.get("status") == "done"],
                "blocked": [
                    {"step": s["step"], "reason": s.get("reason")} for s in v.steps if s.get("status") == "blocked"
                ],
                "jobs": [
                    {
                        k: j.get(k)
                        for k in ("title", "team", "vendor", "eta", "est_cost_eur", "category", "replaces")
                        if j.get(k) is not None
                    }
                    for j in v.jobs
                ],
                "budget_eur": v.budget_eur,
                "committed_eur": v.committed_eur,
                "disruptions": len(v.disruptions),
            }
        )
    return out


def dispatch_checks(events: list[Event]) -> dict[str, bool]:
    """Workload rules, checked on every run that dispatched anyone.

    - dispatch_earliest_finish: for urgent jobs the chosen resource finishes first among those available and within
      budget (so it is free for the next task soonest);
    - no_rebook_after_dropout: a resource that dropped out of a job is not booked again later that day."""
    out: dict[str, bool] = {}
    urgent = [
        e.payload
        for e in events
        if e.type == "vendor.search" and str(e.payload.get("rule", "")).startswith("earliest finish")
    ]
    urgent = [p for p in urgent if p.get("chosen")]
    if urgent:
        ok = True
        for p in urgent:
            ready = [o for o in p["options"] if o.get("available") and o.get("fits_budget") and o.get("finish")]
            chosen = next((o for o in p["options"] if o["vendor_id"] == p["chosen"]), None)
            best = min(datetime.fromisoformat(o["finish"]) for o in ready) if ready else None
            ok = ok and bool(chosen and chosen.get("finish")) and datetime.fromisoformat(chosen["finish"]) == best
        out["dispatch_earliest_finish"] = ok
    drops = [
        (e.payload.get("vendor_id"), e.seq) for e in events if e.type == "job.disrupted" and e.payload.get("vendor_id")
    ]
    if drops:
        out["no_rebook_after_dropout"] = not any(
            e.type == "job.created" and e.payload.get("vendor_id") == vid and e.seq > seq
            for vid, seq in drops
            for e in events
        )
    return out


class Cell:
    """One scenario played against one technique."""

    def __init__(self, scenario: dict, tech: Profile, sim: Simulator, folder: Path) -> None:
        self.scenario, self.tech, self.sim = scenario, tech, sim
        path = folder / f"{scenario['id']}__{tech.id}.sqlite"
        for p in (path, path.with_name(path.name + "-wal"), path.with_name(path.name + "-shm")):
            p.unlink(missing_ok=True)
        self.store = EventStore(path)
        self.brain = Brain(self.store, record_graph=False)  # built inside the cell's profile
        self.transcript: list[dict] = []
        self.case_ids: list[str] = []
        self.replies: list[str] = []
        self.brain_cost = 0.0
        self.brain_tokens = 0
        self.turn_seconds: list[float] = []
        self.unanswered = 0
        self.agent_usage: dict[str, dict] = {}  # per agent over all turns: calls, tokens, cost (from each run's meter)

    def _guest(self, rid: str) -> dict:
        v = pack().reservation_view(rid) or {}
        return {"name": v.get("guestFirstName", "guest"), "unit": v.get("unitName", ""), "language": v.get("language")}

    def _record(self, r: RunResult, seconds: float, who: str = "agent", to: str = "", silent_ok: bool = False) -> None:
        """`silent_ok`: a run that hands over to a person sends no guest message on purpose."""
        if r.case_id:
            self.case_ids.append(r.case_id)
        self.replies.append(r.answer or "")
        if not (r.answer or "").strip():
            if not silent_ok:
                self.unanswered += 1
            else:
                r.answer = "(no message to the guest: a person from Guest Communication calls the guest)"
        self.brain_cost += float((r.meter or {}).get("cost_usd") or 0)
        self.brain_tokens += int((r.meter or {}).get("tokens") or 0)
        for a in (r.meter or {}).get("by_agent") or []:
            u = self.agent_usage.setdefault(
                a["agent"],
                {"model": a.get("model"), "calls": 0, "input_tokens": 0, "output_tokens": 0, "thinking_tokens": 0},
            )
            u["cost_usd"] = u.get("cost_usd", 0.0) + float(a.get("cost_usd") or 0)
            for k in ("calls", "input_tokens", "output_tokens", "thinking_tokens"):
                u[k] += int(a.get(k) or 0)
        self.turn_seconds.append(round(seconds, 1))
        self.transcript.append(
            {
                "who": who,
                "name": to,
                "text": r.answer or "",
                "run_id": r.run_id,
                "case_id": r.case_id,
                "seconds": round(seconds, 1),
                "cost_usd": round(float((r.meter or {}).get("cost_usd") or 0), 5),
                "leaks": leaks(r.answer or ""),
            }
        )

    async def _ask(self, text: str, rid: str | None, role: str = "guest") -> RunResult:
        name = self._guest(rid)["name"] if rid else "operator"
        self.transcript.append({"who": "guest" if role == "guest" else "operator", "name": name, "text": text})
        t0 = time.perf_counter()
        r = await self.brain.handle(text, rid, role)
        self._record(r, time.perf_counter() - t0, to=name)
        return r

    def _thread(self, rid: str) -> list[dict]:
        name = self._guest(rid)["name"]
        return [t for t in self.transcript if t.get("name") == name or (t["who"] == "technician")]

    def _job(self, which: str) -> dict | None:
        jobs = [e.payload for e in self.store.list() if e.type == "job.created" and e.payload.get("job_id")]
        if not jobs:
            return None
        return jobs[0] if which == "first" else jobs[-1]

    async def play(self) -> None:
        for step in self.scenario["steps"]:
            kind, body = next(iter(step.items()))
            if kind == "guest":
                await self._ask(body["text"], body["reservation_id"])
            elif kind == "operator":
                await self._ask(body["text"], None, "operator")
            elif kind == "guest_sim":
                rid, guest = body["reservation_id"], self._guest(body["reservation_id"])
                for i in range(body.get("turns", 3)):
                    turn = await self.sim.guest_turn(body["persona"], guest, self._thread(rid), i)
                    if turn is None or not turn.message.strip():
                        break
                    await self._ask(turn.message, rid)
                    self.transcript[-2]["mood"] = turn.mood
                    if turn.done:
                        break
            elif kind == "burst":
                for m in body:
                    self.transcript.append(
                        {
                            "who": "guest",
                            "name": self._guest(m["reservation_id"])["name"],
                            "text": m["text"],
                            "burst": True,
                        }
                    )
                t0 = time.perf_counter()
                results = await asyncio.gather(
                    *(self.brain.handle(m["text"], m["reservation_id"], "guest") for m in body)
                )
                for m, r in zip(body, results, strict=True):
                    self._record(r, time.perf_counter() - t0, to=self._guest(m["reservation_id"])["name"])
            elif kind in ("technician", "technician_sim"):
                job = self._job(body.get("job", "first"))
                if not job:
                    self.transcript.append(
                        {"who": "system", "text": "No job to report on; the technician step was skipped."}
                    )
                    continue
                if kind == "technician_sim":
                    rep = await self.sim.technician(
                        body.get("persona", ""), job, body.get("kind", "sick"), body.get("note", "")
                    )
                    tkind, note = rep.kind, rep.note
                else:
                    tkind, note = body["kind"], body.get("note", "")
                self.transcript.append(
                    {
                        "who": "technician",
                        "name": job.get("vendor") or job.get("team") or "technician",
                        "text": f"[{tkind}] {note}",
                    }
                )
                t0 = time.perf_counter()
                r = await self.brain.handle_disruption(job["job_id"], tkind, note, "stress-lab")
                self._record(r, time.perf_counter() - t0, to="guest update")

    def score(self) -> tuple[dict[str, bool], list[dict]]:
        events = self.store.list()
        checks = evals.score_case(self.scenario, events, self.case_ids, self.replies)
        checks["answered_every_turn"] = self.unanswered == 0
        checks["no_leak"] = not any(t.get("leaks") for t in self.transcript if t["who"] == "agent")
        checks.update(dispatch_checks(events))
        return checks, decisions_of(events)


async def run_cell(scenario: dict, tech: Profile, sim: Simulator, folder: Path, judge: bool) -> dict:
    token = REASONING_OVERRIDE.set(tech.id)  # this task (and the tasks it starts) run on the cell's profile
    try:
        return await _run_cell(scenario, tech, sim, folder, judge)
    finally:
        REASONING_OVERRIDE.reset(token)


async def _run_cell(scenario: dict, tech: Profile, sim: Simulator, folder: Path, judge: bool) -> dict:
    cell = Cell(scenario, tech, sim, folder)
    sim_before = (sim.meter.cost_usd, sim.meter.tokens)
    roles_before = copy.deepcopy(sim.meter.by_role)
    t0 = time.perf_counter()
    error = None
    try:
        await cell.play()
    except Exception as exc:  # one broken cell must not stop the batch; the error is reported on the cell
        error = f"{type(exc).__name__}: {str(exc)[:200]}"
    finally:
        await cell.brain.agents.close()
    seconds = time.perf_counter() - t0
    checks, decisions = cell.score()
    if error:
        checks["ran"] = False
    sim_cost = sim.meter.cost_usd - sim_before[0]
    verdict = None
    judge_cost = 0.0
    if judge and not error:
        before = sim.meter.cost_usd
        j = await sim.judge(scenario, cell.transcript, decisions)
        judge_cost = sim.meter.cost_usd - before
        verdict = j.model_dump() if j else None
    events = cell.store.list()
    harness = {}
    for role, after in sim.meter.by_role.items():
        before = roles_before.get(role, {})
        harness[role] = {k: (v - before.get(k, 0) if isinstance(v, (int, float)) else v) for k, v in after.items()}
    costs = stress_costs.ledger(events, cell.agent_usage, harness)
    return {
        "scenario": scenario["id"],
        "technique": tech.id,
        "status": "error" if error else "done",
        "error": error,
        "checks": checks,
        "failed": [k for k, v in checks.items() if not v],
        "score": round(sum(checks.values()) / len(checks), 3) if checks else 0.0,
        "judge": verdict,
        "transcript": cell.transcript,
        "decisions": decisions,
        "costs": costs,
        "timeline": timeline(events, snapshot_now()),
        "metrics": {
            "seconds": round(seconds, 1),
            "brain_turns": len(cell.turn_seconds),
            "avg_turn_seconds": round(sum(cell.turn_seconds) / len(cell.turn_seconds), 1)
            if cell.turn_seconds
            else None,
            "max_turn_seconds": max(cell.turn_seconds) if cell.turn_seconds else None,
            "brain_cost_usd": round(cell.brain_cost, 5),
            "repair_eur": repair_spend(events),  # what the booked technicians and vendors charge
            "brain_tokens": cell.brain_tokens,
            "sim_cost_usd": round(sim_cost, 5),
            "judge_cost_usd": round(judge_cost, 5),
            "guardrail_trips": sum(1 for e in events if e.type == "guardrail.tripped"),
            "human_handovers": sum(1 for e in events if e.type == "guard.blocked"),
            "unsupported_claims": sum(
                len(e.payload.get("unsupported_after") or []) for e in events if e.type == "reply.reviewed"
            ),
            "cases": len(decisions),
            "jobs": sum(len(d["jobs"]) for d in decisions),
            "events": len(events),
        },
    }


def report_html(batch: dict, events: dict[str, list[dict]]) -> str:
    """One self-contained HTML file: the stress page with the batch, its events and the catalog embedded.

    It opens offline in any browser and shows the same grid, charts, conversations, steps and costs, read-only."""
    data = {
        "catalog": catalog(),
        "batch": batch,
        "events": events,
        "exported": datetime.now(UTC).isoformat(timespec="seconds"),
    }
    blob = json.dumps(data, ensure_ascii=False, default=str).replace("</", "<\\/")
    page = (DASHBOARD / "stress.html").read_text(encoding="utf-8")
    css = (DASHBOARD / "common.css").read_text(encoding="utf-8")
    js = (DASHBOARD / "common.js").read_text(encoding="utf-8")
    link = '<link rel="stylesheet" href="/static/common.css" />'
    script = '<script src="/static/common.js"></script>'
    if link not in page or script not in page:
        raise ValueError("stress.html no longer links common.css and common.js as expected")
    page = page.replace(link, f"<style>\n{css}\n</style>")
    return page.replace(script, f"<script>window.STRESS_STATIC = {blob};</script>\n<script>\n{js}\n</script>")


class Lab:
    """The batch that is running or ran last, kept in memory and written to STATE_DIR/stress/<batch>/batch.json."""

    def __init__(self) -> None:
        self.batch: dict | None = None
        self.task: asyncio.Task | None = None

    @staticmethod
    def root() -> Path:
        return SETTINGS.stress_dir

    def running(self) -> bool:
        return bool(self.task and not self.task.done())

    def _save(self) -> None:
        if not self.batch:
            return
        folder = self.root() / self.batch["id"]
        folder.mkdir(parents=True, exist_ok=True)
        (folder / "batch.json").write_text(json.dumps(self.batch, ensure_ascii=False, default=str))

    def start(
        self,
        scenario_ids: list[str],
        technique_ids: list[str],
        *,
        judge: bool,
        max_cost_usd: float,
        day_budget_eur: float | None = None,
    ) -> dict:
        chosen = [s for s in scenarios() if s["id"] in scenario_ids]
        bid = datetime.now(UTC).strftime("%Y%m%d-%H%M%S-") + uuid.uuid4().hex[:4]
        self.batch = {
            "id": bid,
            "started": datetime.now(UTC).isoformat(timespec="seconds"),
            "ended": None,
            "scenarios": [s["id"] for s in chosen],
            "techniques": technique_ids,
            "judge": judge,
            "workload": "data",
            "after_visit": False,
            "day_budget_eur": day_budget_eur,
            "day_budget_mode": "measure" if day_budget_eur is not None else None,
            "day": {t: {"repair_eur": 0.0, "over_from": None} for t in technique_ids},
            "max_cost_usd": max_cost_usd,
            "estimate_usd": estimate(scenario_ids, technique_ids, judge),
            "spent_usd": 0.0,
            "stopped": None,
            "cells": {f"{s['id']}|{t}": {"status": "queued"} for s in chosen for t in technique_ids},
        }
        self._save()
        return self.batch

    async def run(self) -> dict:
        if self.batch is None:
            raise RuntimeError("start() a batch before run()")
        b = self.batch
        folder = self.root() / b["id"]
        folder.mkdir(parents=True, exist_ok=True)
        sim = Simulator()
        by_id = {s["id"]: s for s in scenarios()}
        try:
            for sid in b["scenarios"]:
                for tid in b["techniques"]:
                    key = f"{sid}|{tid}"
                    if b["spent_usd"] >= b["max_cost_usd"]:
                        b["cells"][key] = {"status": "skipped", "error": "cost cap reached"}
                        b["stopped"] = b["stopped"] or "cost cap reached"
                        continue
                    b["cells"][key] = {"status": "running", "since": datetime.now(UTC).isoformat(timespec="seconds")}
                    day = b.setdefault("day", {}).setdefault(tid, {"repair_eur": 0.0, "over_from": None})
                    budget = b.get("day_budget_eur")
                    left = None
                    res = await run_cell(by_id[sid], techniques()[tid], sim, folder, b["judge"])
                    before = day["repair_eur"]
                    day["repair_eur"] = round(before + res["metrics"]["repair_eur"], 2)
                    over = budget is not None and day["repair_eur"] > budget
                    if over and day["over_from"] is None:
                        day["over_from"] = sid
                    res["day"] = {
                        "before_eur": before,
                        "after_eur": day["repair_eur"],
                        "left_at_start": left,
                        "over": over,
                        "pushed_over": over and before <= budget,
                    }
                    m = res["metrics"]
                    b["spent_usd"] = round(
                        b["spent_usd"] + m["brain_cost_usd"] + m["sim_cost_usd"] + m["judge_cost_usd"], 5
                    )
                    b["cells"][key] = res
                    self._save()
        except asyncio.CancelledError:
            b["stopped"] = "stopped by the user"
            for k, c in b["cells"].items():
                if c.get("status") in ("queued", "running"):
                    b["cells"][k] = {"status": "skipped", "error": "stopped"}
            raise
        finally:
            b["ended"] = datetime.now(UTC).isoformat(timespec="seconds")
            b["sim_errors"] = sim.meter.errors[-10:]
            self._save()
        return b

    def history(self) -> list[dict]:
        out = []
        for p in sorted(self.root().glob("*/batch.json"), reverse=True)[:20]:
            try:
                b = json.loads(p.read_text())
            except ValueError:
                continue
            done = [c for c in b["cells"].values() if c.get("status") == "done"]
            out.append(
                {
                    "id": b["id"],
                    "started": b["started"],
                    "scenarios": len(b["scenarios"]),
                    "techniques": b["techniques"],
                    "cells": len(b["cells"]),
                    "done": len(done),
                    "spent_usd": b.get("spent_usd", 0),
                    "saved": False,
                }
            )
        live = {r["id"] for r in out}
        out += [r for r in saved_tests() if r["id"] not in live]
        return sorted(out, key=lambda r: r["started"], reverse=True)

    def load(self, bid: str) -> dict | None:
        if self.batch and self.batch["id"] == bid:
            return self.batch
        p = self.root() / bid / "batch.json"
        return json.loads(p.read_text()) if p.exists() else None

    def report(self, bid: str) -> str | None:
        b = self.load(bid)
        if not b:
            return None
        events = {k: self.events(bid, *k.split("|")) for k, c in b["cells"].items() if c.get("transcript")}
        return report_html(b, events)

    def events(self, bid: str, sid: str, tid: str) -> list[dict]:
        p = self.root() / bid / f"{sid}__{tid}.sqlite"
        if not p.exists():
            return []
        return [e.to_dict() for e in EventStore(p).list()]


def saved_tests() -> list[dict]:
    """Saved tests committed to the repository (frontend/sparekey-web/stress/index.json); each opens as its own
    self-contained report page (GET /stress/saved/<id>)."""
    index = SAVED / "index.json"
    if not index.exists():
        return []
    try:
        rows = json.loads(index.read_text())["batches"]
    except (ValueError, KeyError):
        return []
    return [
        {
            "id": r["id"],
            "started": r["started"],
            "scenarios": len(r.get("scenarios", [])),
            "techniques": r.get("techniques", []),
            "cells": r.get("cells", 0),
            "done": r.get("runs", 0),
            "spent_usd": r.get("ai_usd", 0),
            "saved": True,
        }
        for r in rows
        if re.fullmatch(r"\d{8}-\d{6}-[0-9a-f]{4}", str(r.get("id", ""))) and (SAVED / f"{r['id']}.html").exists()
    ]


LAB = Lab()
