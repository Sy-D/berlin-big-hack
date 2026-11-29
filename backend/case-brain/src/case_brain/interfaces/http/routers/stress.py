"""Stress lab API: scenarios against reasoning profiles, batches kept in STRESS_DIR, saved tests read-only."""

import asyncio

from fastapi import APIRouter, HTTPException, Query
from fastapi import Path as Path_
from fastapi.responses import HTMLResponse
from pydantic import BaseModel, Field

from case_brain.application.stress import lab as stresslab

router = APIRouter()
BATCH_ID = r"^\d{8}-\d{6}-[0-9a-f]{4}$"
SCENARIO_ID = r"^X\d{2}$"
TECHNIQUE_ID = r"^[a-z0-9]{2,12}$"


class StressRun(BaseModel):
    scenario_ids: list[str] = Field(min_length=1, max_length=30)
    techniques: list[str] = Field(min_length=1, max_length=6)
    judge: bool = True
    max_cost_usd: float = Field(default=1.0, gt=0, le=5)
    day_budget_eur: float | None = Field(default=None, ge=0, le=100_000)  # repair money for the day, measured
    wait: bool = False


@router.get("/api/stress/catalog")
def stress_catalog() -> dict:
    return stresslab.catalog()


@router.post("/api/stress/run")
async def stress_run(body: StressRun) -> dict:
    known_s = {s["id"] for s in stresslab.scenarios()}
    known_t = set(stresslab.techniques())
    if not set(body.scenario_ids) <= known_s:
        raise HTTPException(422, f"unknown scenario ids; known: {sorted(known_s)}")
    if not set(body.techniques) <= known_t:
        raise HTTPException(422, f"unknown reasoning profiles; known: {sorted(known_t)}")
    lab = stresslab.LAB
    if lab.running():
        raise HTTPException(409, "a stress batch is already running")
    batch = lab.start(
        body.scenario_ids,
        body.techniques,
        judge=body.judge,
        max_cost_usd=body.max_cost_usd,
        day_budget_eur=body.day_budget_eur,
    )
    if body.wait:
        return await lab.run()
    lab.task = asyncio.create_task(lab.run())
    return {"started": True, "batch": batch["id"], "estimate_usd": batch["estimate_usd"]}


@router.post("/api/stress/stop")
def stress_stop() -> dict:
    lab = stresslab.LAB
    if not lab.running():
        return {"stopped": False}
    lab.task.cancel()
    return {"stopped": True}


@router.get("/api/stress/status")
def stress_status() -> dict:
    lab = stresslab.LAB
    return {"running": lab.running(), "batch": lab.batch}


@router.get("/api/stress/batches")
def stress_batches() -> list[dict]:
    return stresslab.LAB.history()


@router.get("/api/stress/batches/{batch_id}")
def stress_batch(batch_id: str = Path_(pattern=BATCH_ID)) -> dict:
    b = stresslab.LAB.load(batch_id)
    if not b:
        raise HTTPException(404, "batch not found")
    return b


@router.get("/api/stress/batches/{batch_id}/report.html")
def stress_report(batch_id: str = Path_(pattern=BATCH_ID)) -> HTMLResponse:
    """The batch as one self-contained HTML file (grid, charts, conversations, steps, costs) that opens offline."""
    html = stresslab.LAB.report(batch_id)
    if html is None:
        raise HTTPException(404, "batch not found")
    return HTMLResponse(html, headers={"Content-Disposition": f'attachment; filename="stress-report-{batch_id}.html"'})


@router.get("/api/stress/batches/{batch_id}/events")
def stress_events(
    batch_id: str = Path_(pattern=BATCH_ID),
    scenario: str = Query(pattern=SCENARIO_ID),
    technique: str = Query(pattern=TECHNIQUE_ID),
) -> list[dict]:
    return stresslab.LAB.events(batch_id, scenario, technique)
