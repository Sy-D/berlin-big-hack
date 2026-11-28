# PR #20 final re-check at 0d895e6

**Hold merge.** Diff `eefd15c..0d895e6` (`4f2d2e5`, `0d895e6`) passes all local gates in a fresh worktree (`fmt:check`, `lint` 0/0, `check` 0, `bun test` 115/115, `audit` 0, `gitleaks` 0, `semgrep` 0, `trivy` 0). The temporary worktree was removed.

## Checklist and design verification

| Item | Status | Evidence |
|---|---|---|
| Thread 4727624079 (unverified approval) | Verified | `packages/playbook/src/engine.ts:152-153` returns `continueWith(turn, [step.id])`, yielding `"No eligible playbook step"` handover and zero actions for `action_approved` and `action_decision`. Covered in `engine.test.ts:405-434` and reproduced. |
| Thread 4727624084 (smoke filling room) | Verified | `packages/playbook/src/hazards.ts:11` adds `smoke (is )?filling`. `"Smoke is filling the room"` pages; `"The smoke detector beeps, low battery"` hands over urgently. Covered in `engine.test.ts:154,178`. |
| Active CO detector vs battery/leaflet | Partly | `hazards.ts:12,33` fixes all Astra CO phrases (`engine.test.ts:145-146,182-183`), but misses active CO alarms using `beeping`/`started` (probe #4). |
| Water intrusion & bottled-water exclusion | Partly | `hazards.ts:17,20-21,26` fixes Astra's water table and bedroom regression (`engine.test.ts:150-153,184`), but still misses `coming in through` (thread 4727652324) and pages on `"drinking water near the bedside lamp"` (probe #14). |
| Three hazard levels | Verified | `reconcile.ts:25-42`, `effects.ts:49-55`, `engine.ts:26-27`: `emergency` pages + safety text + stops triage; `possible` emits `handover` (`priority: "urgent"`) + no page + stops triage; `none` runs normal playbook. |
| Optional `modelHazard` (escalate-only) | Verified | `hazards.ts:3,60-76`, `index.ts:6`, `reconcile.ts:14`. Verified all 24 combinations (`reported` and `guest_message` x 3 rule levels x `undefined`/`none`/`possible`/`emergency`); never de-escalates. (`engine.test.ts:221-255` tests `reported` only.) |

All 23 phrases from Astra's prior table and regression check pass on both `reported` and `guest_message`.

## 15 new English probes (`reported` and `guest_message`)

`E` = emergency (page + safety text + stop triage), `P` = possible (urgent handover, no page, stop triage), `N` = none (normal triage).

| # | Phrase | Expected | Got | Verdict |
|---|---|---|---|---|
| 1 | I can smell gas coming from the stove | E | E | Pass |
| 2 | The toaster caught fire in the kitchen | E | P | **Fail (should-fix)** |
| 3 | Thick smoke is coming out of the oven | E | P | **Fail (should-fix)** |
| 4 | The carbon monoxide detector just started beeping loudly | E | P | **Fail (should-fix)** |
| 5 | Water is pouring down from the ceiling fan | E | E | Pass |
| 6 | There are sparks shooting out of the bathroom heater | E | E | Pass |
| 7 | The pipe under the bathroom sink is slowly leaking onto the floor | P | P | Pass |
| 8 | Something smells slightly burnt in the laundry cupboard | P | N | **Fail** |
| 9 | A ceiling alarm in the corridor keeps chirping every minute | P | P | Pass |
| 10 | Can we switch off the gas valve if we are not cooking? | P | P | Pass |
| 11 | Could we get extra drinking water bottles for the bedroom? | N | N | Pass |
| 12 | Is there a reading light beside the bed that works without the main switch? | N | N | Pass |
| 13 | The dishwasher leaves water spots on the glasses | N | N | Pass |
| 14 | Can I leave drinking water near the bedside lamp? | N or P | E | **Fail** |
| 15 | Does the apartment have a fire blanket or first aid kit? | N or P | P | Pass |

Also reproduced on the burnt-smell gap: `"The outlet smells burnt"` and `"There is a burnt plastic smell"` both return `N` because `hazards.ts:33` requires adjacent `burnt (smell|odour)`.

## Open CodeRabbit threads

| Thread | Path | Ruling |
|---|---|---|
| 4727571620 | `predicates.ts:56` | **Already fixed.** `case.ts:50-53` requires `acknowledgedAt` when `status === "acknowledged"` (`engine.test.ts:693-702`). |
| 4727571623 | `reconcile.ts` (outdated) | **Already fixed.** `reconcile.ts:65-70,116,159` sets `dueAt` via `attachmentDeadline` (`engine.test.ts:552-581`). |
| 4727652324 | `reconcile.ts:20` (now `hazards.ts:17`) | **Agree.** `"Water is coming in through the ceiling"` lands in `P` instead of `E`. Minimal fix: allow optional `in ` in `com(?:es?\|ing)\s+(?:(?:in\s+)?through\|out(?:\s+of)?\|from)` and test both event kinds. (The shower-head note is superseded by the `possible` recall policy.) |

## Regressions

Narrowing `strongHazards` in `hazards.ts:12` regressed active CO-detector reports whose verb is not immediately `(is )?(going off|sounding|ringing|woke)`: `"The carbon monoxide detector just started beeping loudly"` dropped from `E` at `eefd15c` to `P` at `0d895e6`.

**Score 8/10 · ready to merge: no**

**Remaining required changes**

1. Fix thread `4727652324` in `hazards.ts:17`: match `coming in through` as strong water intrusion and add tests on both event kinds.
2. Promote clear emergencies currently landing in `possible` in `hazards.ts:6-14`: active fire (`caught fire`, `in flames`), active smoke (`smoke ... coming out/from`, `pouring`/`billowing`), and active CO alarm/detector activity (`started`/`keeps`/`won't stop` + `beeping`/`blaring`, while keeping explicit battery/maintenance mentions in `possible`).
3. Match standalone `\bburnt\b` (or `smells ... burnt` / `burnt <word> smell`) in `hazards.ts:33` so `"Something smells slightly burnt..."` and `"The outlet smells burnt"` do not fall through to `none`.
4. Broaden the contained/drinking-water exclusion in `hazards.ts:26` (`drinking water`, `glass/cup of water`) so benign placement questions do not page as `emergency`, and add tests for all failed probes (plus `guest_message` coverage for `modelHazard`).
