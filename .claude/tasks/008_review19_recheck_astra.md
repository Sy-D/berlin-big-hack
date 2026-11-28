# PR #19 re-check at a67cd67

All six checklist outcomes are verified. Two CodeRabbit findings still apply. Paths below are relative to `apps/web/` unless labeled repository root.

| Judge checklist | Result | Evidence |
| --- | --- | --- |
| 1. Enforce CSP | Verified | `scripts/serve.ts:15` exports the policy. `e2e/scaffold.pw.ts:45,52,69` checks script rejection, style rejection and header equality. Adding `'unsafe-inline'` to both directives in the Caddyfile made both probes fail with “Received promise resolved instead of rejected” (exit 1). |
| 2. Record gate evidence | Verified | Root `docs/SECURITY.md:50` links to `docs/gates.md:7–14`, which records the budget, environment, CSP and axe failures, including both inline probes. |
| 3. Isolate deferred filtering | Verified | `src/routes/units.index.tsx:23,40,59`. In fresh builds, the block containing both `.filter()` and row mapping compares only page, deferred search and units. See `units.index-DXQ65bpm.js:1` (React DOM) and `units.index-CR8SPQpr.js:1` (Redact). Changing only pending state updates the buttons without recomputing rows. |
| 4. Repair renderer comparison | Verified | `e2e/renderer.pw.ts:63,76,88,113,139` measures the frame after the result changes, opens fresh contexts, checks four distinct counts, alternates order and drops two warm-ups per renderer. `docs/renderer-comparison.md:8,25` records the measured SHA and table. Independent replay passed. Result p75 was 13 ms for React DOM and 10 ms for Redact. |
| 5. Align hosting CSP | Verified | Root `infra/gcp-vm/hosts.tf:35` deploys the same Caddyfile that `scripts/serve.ts:4–15` reads. This implements the hosting requirement directly. Appending an extra directive only to the outgoing test-server header made `e2e/scaffold.pw.ts:69` fail with the expected/received policy difference (exit 1). |
| 6. Seven nits | Verified | `index.html:6` removes the image preload and sets no-referrer. `src/vitals.ts:34` emits the renamed metric. `scripts/check-env.ts:11,37` isolates and removes the canary build. `src/routes/units.$unitId.tsx:22` remounts on parameter change. `e2e/scaffold.pw.ts:129,149,172` checks both axe states and the missing Referer. `scripts/budget.ts:23–35` recognizes single-quoted script/style preloads. |

| CodeRabbit thread | Ruling | Reason and minimal fix |
| --- | --- | --- |
| 4727532673 | Already fixed | `e2e/renderer.pw.ts:104,109,121` waits for overview timing, navigation timing and both sample arrays. The units snapshot follows four completed frame samples. No change. |
| 4727532679 | Agree | `src/queries.ts:24` resolves after 350 ms. An 800 ms runner pause before `e2e/scaffold.pw.ts:101` made the assertion time out while the page correctly showed “Fixture reservation: 7 nights”. Hold the fixture timer until the test observes loading, then advance it and assert completion. |
| 4727532681 | Agree | `src/main.tsx:12–15` unsubscribes before the dynamic import resolves. `src/vitals.ts:15–22,29` therefore has no history of intervening renders when attributing buffered INP/CLS. Start recording timestamped route templates synchronously for sampled loads and pass the history to the observer. Preserve the entry template for LCP. |
| 4727548695 | Already fixed | Root `docs/SECURITY.md:50` links the recorded failures as permitted by checklist item 2. No change. |

No regression identified in the fix range. Both remaining findings predate it. All seven unmodified browser tests passed on each renderer. The benchmark passed, and the temporary worktree was removed.

**Score 9/10 · ready to merge: no**

Required changes:

1. Make the reservation-loading test control fixture completion.
2. Capture sampled route transitions during the vitals import and verify attribution with the chunk delayed across a navigation.
