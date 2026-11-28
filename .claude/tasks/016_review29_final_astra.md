# PR #29 recheck at 89fcd1c

The 30/90-minute timer blocker is fixed. The remaining security finding concerns the final authorization check before releasing a demo key-box code.

| Checklist | Verdict and evidence |
|---|---|
| Independent acknowledgment deadlines | Verified. `packages/playbook/src/predicates.ts:57` evaluates each rule from opening or the latest effective reopen. `apps/api/src/case-state.ts:145` resets acknowledgment-rule history for that cycle. Coverage includes `engine.test.ts:743` and `cases.test.ts:378`. |
| Independent Postgres reproduction | Passed on PostgreSQL 16.14. I registered the 90-minute rule before the 30-minute rule, opened a case by HTTP, ran the real timer, then assigned, completed and reopened the ticket by HTTP. In each cycle, persisted escalation counts increased by 0, 1, 1, 1, 2 and 2 at 30 min − 1 ms, 30 min, 31 min, 90 min − 1 ms, 90 min and 90 min + 1 ms. Both first-cycle events remained in history. |
| Guest copy | Verified against Fable’s exact wording. Both 112 replies appear at `packages/playbook/src/reconcile.ts:19,36`. API tests at `cases.test.ts:458,478` check the whole reply and line 460 retains the negative paging assertion. The maintenance and scope-link replacements at `demo-playbook.ts:19` and `case-actions.ts:173` match the tracker assertions at `cases.test.ts:277,281`. Fable’s emergency wording assumes EU units. |

All seven unresolved CodeRabbit threads, in GitHub order. API paths below are relative to `apps/api/`.

| Thread | Ruling |
|---|---|
| Unsupported city | Already fixed. `src/case-actions.ts:70` parses with the writer’s schema. `src/cases.test.ts:420` observes a delivered case-opened row with null city for Frankfurt (Oder). |
| SSE privacy | Already fixed. `src/cases.test.ts:174` retains complete frames across reads. Line 252 checks the initial board and both guest tokens on every collected frame through widening. |
| Standalone built test | Agree. `package.json:11` builds only the test bundles while `scripts/built-smoke.ts:17` launches dist/index.js. The local instructions at README line 27 omit the server build. |
| Key-box authorization | Agree, by inspection. `src/app.ts:309–314` resolves the guest before provider verification. `src/reservations.ts:52` checks only the reservation ID when retrieving the demo flag. Expiry during verification can therefore permit release. |
| Second acknowledgment escalation | Already fixed. The Postgres reproduction observed each rule exactly once per cycle. |
| Split board frame | Agree. `src/cases.test.ts:743` parses one read. A valid board frame can span reads. |
| Queued frames at revocation | Agree. `src/cases.test.ts:767` requires EOF on the next read, which may contain a frame queued before revocation. |

Local format, lint, types, audit, Gitleaks, Semgrep and Trivy passed. All 220 source tests, 46 bundled tests and the built-server smoke passed. GitHub showed 14 passing checks. I found no new regression in 009fec5..89fcd1c.

**Score 8/10. Ready to merge: no.**

Remaining required changes:

1. Check the current token binding and expiry in the release transaction, consume successful proof on denial, and cover expiry during verification.
2. Build the current API server inside the documented standalone built-test command.
3. Accumulate the complete initial board frame before parsing.
4. Drain previously buffered stream data and assert EOF within the revocation test’s deadline.
