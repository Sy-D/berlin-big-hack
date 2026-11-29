"""Copy saved stress tests of the case brain into the SpareKey office console (Stress lab tab).

    python tools/stress/save_tests.py <STRESS_DIR> [batch-id ...]

STRESS_DIR is where the brain's stress lab keeps its batches (one folder per batch with batch.json and
report.html). Without batch ids every finished batch is taken. Each report is copied to
frontend/sparekey-web/stress/<batch>.html and summarised in stress/index.json.

A report holds the whole event log of its runs, so it is scanned first: a report with an access code from the data
pack (smart_locks.json, properties.json under ARBIO_DATA_DIR), a number written after "code", "PIN" or "key box",
an e-mail address or a phone number anywhere in it is refused and listed, never copied.
"""

from __future__ import annotations

import json
import os
import re
import shutil
import sys
from pathlib import Path

DEST = Path(__file__).resolve().parents[2] / "frontend" / "sparekey-web" / "stress"
CODE_WORD = re.compile(r"(?i)\b(code|pin|keybox|key box|key-box|schlüssel)\b(?!_)")
NUMBER = re.compile(r"(?<![\w.,:/-])\d{4,6}(?![\w.,:/-])")
YEAR = re.compile(r"^(19|20)\d\d$")  # years (a boiler from 2009); real access codes are matched exactly above
EMAIL = re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+\.[A-Za-z]{2,}")
PHONE = re.compile(r"\+\d{2}[\d ]{7,}\d")


def pack_codes() -> set[str]:
    """Access codes in the data pack (lock codes, default building codes), when ARBIO_DATA_DIR is set."""
    data = Path(os.environ.get("ARBIO_DATA_DIR", Path(__file__).resolve().parents[3] / "arbio-bbh-2026" / "data"))
    codes: set[str] = set()

    def walk(x) -> None:
        if isinstance(x, dict):
            for k, v in x.items():
                if k.lower() in ("code", "defaultcode") and str(v).strip().rstrip("#").isdigit():
                    codes.add(str(v).strip().rstrip("#"))
                walk(v)
        elif isinstance(x, list):
            for v in x:
                walk(v)

    for name in ("smart_locks.json", "properties.json"):
        if (data / name).exists():
            walk(json.loads((data / name).read_text()))
    return codes


def leaks(text: str, codes: set[str]) -> list[str]:
    found = [c for c in codes if re.search(r"(?<![\w.,:/-])" + re.escape(c) + r"(?![\w.,:/-])", text)]
    for m in CODE_WORD.finditer(text):  # a number right after "code", "PIN" or "key box" that is not a year
        found += [n for n in NUMBER.findall(text[m.end() : m.end() + 40]) if not YEAR.match(n)]
    found += [m.group(0) for m in EMAIL.finditer(text) if not m.group(0).startswith(("@media", "@keyframes"))]
    found += PHONE.findall(text)
    return found


def embedded(report: str) -> dict:
    """The data a saved report carries (catalog, batch), to name scenarios and techniques in words."""
    start = report.find("window.STRESS_STATIC = ")
    end = report.find(";</script>", start)
    if start < 0 or end < 0:
        return {}
    return json.loads(report[start + len("window.STRESS_STATIC = ") : end].replace("<\\/", "</"))


def technique_stats(cells: list[dict]) -> dict:
    turns = sum(c["metrics"]["brain_turns"] for c in cells)
    secs = sum((c["metrics"].get("avg_turn_seconds") or 0) * c["metrics"]["brain_turns"] for c in cells)
    rep = [c["timeline"] for c in cells if c.get("timeline") and c["timeline"].get("solved") is not None]
    judged = [c["judge"]["overall"] for c in cells if c.get("judge")]
    return {
        "solved": sum(1 for t in rep if t["solved"]),
        "with_repair": len(rep),
        "judge": round(sum(judged) / len(judged), 2) if judged else None,
        "per_reply_s": round(secs / turns, 1) if turns else None,
    }


def summary(bid: str, b: dict, cat: dict | None = None) -> dict | None:
    done = [c for c in b["cells"].values() if c.get("status") in ("done", "error")]
    if not done:
        return None
    turns = sum(c["metrics"]["brain_turns"] for c in done)
    secs = sum((c["metrics"].get("avg_turn_seconds") or 0) * c["metrics"]["brain_turns"] for c in done)
    solved = [c["timeline"] for c in done if c.get("timeline") and c["timeline"].get("solved") is not None]
    judged = [c["judge"]["overall"] for c in done if c.get("judge")]
    budget = b.get("day_budget_eur")
    day = None
    if budget is not None:
        per = {t: d["repair_eur"] for t, d in (b.get("day") or {}).items()}
        day = {
            "budget_eur": budget,
            "mode": b.get("day_budget_mode"),
            "per_technique": per,
            "over": [t for t, v in per.items() if v > budget],
        }
    return {
        "id": bid,
        "started": b["started"],
        "scenarios": b["scenarios"],
        "techniques": b["techniques"],
        "workload": b.get("workload", "data"),
        "after_visit": bool(b.get("after_visit")),
        "runs": len(done),
        "cells": len(b["cells"]),
        "solved": sum(1 for t in solved if t["solved"]),
        "with_repair": len(solved),
        "checks": round(sum(c.get("score", 0) for c in done) / len(done), 3),
        "judge": round(sum(judged) / len(judged), 3) if judged else None,
        "seconds_per_turn": round(secs / turns, 1) if turns else None,
        "operations_eur": round(
            sum((c.get("costs") or {}).get("totals", {}).get("operations_eur", 0) for c in done), 2
        ),
        "ai_usd": b.get("spent_usd", 0),
        "day_budget": day,
        "stopped": b.get("stopped"),
        "titles": {x["id"]: x["title"] for x in (cat or {}).get("scenarios", []) if x["id"] in b["scenarios"]},
        "per_technique": [
            {
                "id": t,
                "label": next((x["label"] for x in (cat or {}).get("techniques", []) if x["id"] == t), t),
                "uses_model": next((x.get("llm", True) for x in (cat or {}).get("techniques", []) if x["id"] == t), True),
                **technique_stats([c for c in done if c.get("technique") == t]),
            }
            for t in b["techniques"]
        ],
    }


def main() -> None:
    src = Path(sys.argv[1])
    ids = sys.argv[2:] or sorted(p.name for p in src.iterdir() if (p / "report.html").exists())
    DEST.mkdir(parents=True, exist_ok=True)
    index = DEST / "index.json"
    rows = {r["id"]: r for r in json.loads(index.read_text())["batches"]} if index.exists() else {}
    codes = pack_codes()
    if not codes:
        print("warning: no data pack found (ARBIO_DATA_DIR); only the generic code and contact patterns are checked")
    for bid in ids:
        folder = src / bid
        report = folder / "report.html"
        if not report.exists():
            print(f"skipped {bid}: no report.html (open the batch once on /stress to write it)")
            continue
        text = report.read_text(encoding="utf-8")
        hits = leaks(text, codes)
        if hits:
            print(f"refused {bid}: {len(hits)} code or contact pattern(s) in the report")
            continue
        row = summary(bid, json.loads((folder / "batch.json").read_text()), embedded(text).get("catalog"))
        if row is None:
            print(f"skipped {bid}: no finished runs")
            continue
        shutil.copyfile(report, DEST / f"{bid}.html")
        rows[bid] = row
        print(f"saved {bid}")
    ordered = sorted(rows.values(), key=lambda r: r["started"], reverse=True)
    index.write_text(json.dumps({"batches": ordered}, indent=1))
    print(f"{len(ordered)} saved test(s) in {DEST}")


if __name__ == "__main__":
    main()
