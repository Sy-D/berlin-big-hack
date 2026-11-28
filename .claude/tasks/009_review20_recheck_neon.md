# Re-check: PR #20 (`feat/playbook-engine`, head `b16812c`)

Read-only review in temp worktree at `b16812c`. Local gates clean (`bun test` 46/46, `fmt:check`, `lint` 0/0, `check`).

## 1. Judge checklist verification

| # | Item | Status | Code | Test |
|---|---|---|---|---|
| 1 | Safety recall (#1) | **partly** | `reconcile.ts:11-18,27-42` | `engine.test.ts:104-129` (13 pass; misses water+light fitting below) |
| 2 | Safety precision (#2) | **verified** | `reconcile.ts:19,31-35`; `engine.ts:26-33` | `engine.test.ts:131-147` |
| 3 | Scope widening (#3, #11) | **verified** | `reconcile.ts:77-149`; `effects.ts:22-27,57-62`; `engine.ts:97,106-123` | `engine.test.ts:384-493` (stall assertion replaced) |
| 4 | No-step fallback (#4, #5) | **verified** | `engine.ts:70-83,100-104,116-122,145,158-159` | `engine.test.ts:260-295` |
| 5 | Timer guard (#6) | **verified** | `reconcile.ts:153` (`!isActive`) | `engine.test.ts:579-602` |
| 6 | Action decline (#7) | **verified** | `case.ts:99-104`; `engine.ts:147-160` | `engine.test.ts:318-357` (`approve` probed ok, untested) |
| 7 | Confirmation template (#8) | **verified** | `playbook.ts:92-94,142-151`; `reconcile.ts:179-191` | `engine.test.ts:87-97,620-653` |
| 8 | Ack during scope approval (#9) | **verified** | `reconcile.ts:122`; `engine.ts:119-121`; `examples.ts:121-138` | `engine.test.ts:406-441` (see regression #1) |
| 9 | `reservation_changed` deadline (#10) | **verified** | `engine.ts:175-192` | `engine.test.ts:604-618` |
| 10 | Nits (#12, #13, #14) | **verified** | `case.ts:49-52`; `index.ts:3`; `README.md:22` | `engine.test.ts:459,480,539-548` |
| 11 | Gates + hazard mutation | **verified** | Clean at `b16812c` | 46/46 pass; CO-alarm mutation logged in PR comment |

### Custom variant probes

| Variant | Outcome | Pass/Fail |
|---|---|---|
| `"there's water coming through the light fitting"` | No `page`, no `handover`, `allowedStepIds: ["hw.ask"]`, `executeStep` applies (`reconcile.ts:13-14` lacks `coming\|dripping`; `"dripping from the ceiling"` & `"coming out of the socket"` also miss) | **FAIL** |
| `"I can smell gas in the kitchen"` | `page` + safety text, `allowedStepIds: []`, choice rejected | **PASS** |
| `"the smoke alarm is going off and there's smoke"` | `page` + safety text, `allowedStepIds: []`, choice rejected (note: `"the smoke alarm is going off"` alone only hands over) | **PASS** |
| `"is the gas hob induction?"` | No page/safety text; `handover` + ack, `allowedStepIds: ["hw.ask"]` | **PASS** |
| `"fire exit sign is loose"` | No page/safety text; `handover` + ack, `allowedStepIds: ["hw.ask"]` | **PASS** |
| `"no smoke here"` | No page/safety text; `handover` + ack, `allowedStepIds: ["hw.ask"]` | **PASS** |
| 3rd & 4th unit joining widened ticket | 3rd: `["unit-4","unit-6","unit-7"]`; 4th (at 70m, within 60m of 3rd): `["unit-4","unit-6","unit-7","unit-8"]` on `scope_approval` and `widen` | **PASS** |
| Approval after target closed (`done`/`confirmed`/`cancelled`/`merged`) | Resumes `["hw.ask"]`, but re-emits `guest.ack` ("We received your report.") | **PARTIAL** |

## 2. Open CodeRabbit threads

| ID | File | Ruling | Notes |
|---|---|---|---|
| `4727571620` | `predicates.ts:56` | **already fixed** | `ticketSchema` refine (`case.ts:49-52`, `engine.test.ts:539-548`) blocks `acknowledged` without `acknowledgedAt` per judge #12. (Optional: extend refine to `in_progress`/`blocked`, which still fire `no_ack` if `acknowledgedAt` is omitted.) |
| `4727571623` | `reconcile.ts:104` | **agree** | Confirmed: `link` (`reconcile.ts:104`) and `widen` (`reconcile.ts:137-146`) never tighten `dueAt` when an attached case has an earlier `nextCheckInAt` (90m vs 240m), unlike `create` and `reservation_changed`. Either support tightening in the engine or document API recomputation on `link`/`widen` in `README.md`. |

## 3. Regressions

1. **Duplicate `guest.ack` on closed-target `scope_decision(approve)`** (`engine.ts:119-120` vs `reconcile.ts:122`): Fix #8 moved `ack` to `scope_approval` and dropped it on `decline`, but Fix #3 kept `ack` on `approve` fallback, sending `"We received your report."` twice.
2. **Double `handover` on benign hazard mention + no eligible step** (`engine.ts:31,72-80`): unverified lockout + `"can I smoke outside?"` emits two `handover` effects to `operations`.
3. **Hard-coded `"Two units..."` reason** (`reconcile.ts:116`) when a 3rd or 4th unit joins.

---

**Score: 7/10**

**ready to merge: no**

### Remaining required changes
1. **Widen water/electrical emergency recall (`reconcile.ts:13-14`)**: match water `coming (?:through|out|from)|dripping|running` near `ceiling|walls?|lights?(?: fitting)?|sockets?|outlets?`, and add `"there's water coming through the light fitting"` to the positive intake test in `engine.test.ts`.
2. **Remove duplicate `guest.ack` on `scope_decision(approve)` fallback (`engine.ts:119-121`)**: return `[]` effects (matching `decline`) and update `engine.test.ts:483-493`.
3. **Address CodeRabbit `4727571623` (`reconcile.ts:104,137-146` or `README.md`)**: either tighten ticket `dueAt` on `link`/`widen` or explicitly assign post-link/widen `dueAt` recomputation to the API in `README.md`.
