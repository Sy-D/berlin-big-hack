# PR #29 recheck at 009fec5

**Merge blocker.** A later playbook escalation can fire early. With a schema-valid hot-water playbook containing 30- and 90-minute `no_ack` rules, a ticket opened at minute 0, `ackDueAt` at minute 30, and the first rule already recorded, I ran `evaluate` at minute 31. It emitted the 90-minute rule. At `packages/playbook/src/predicates.ts:57`, a stored acknowledgment deadline overrides every rule’s configured minutes. The original predicate respected each interval. The seeded playbooks each have one such rule.

I reviewed 47ecd65..009fec5. Local PostgreSQL 16.14 and Bun 1.4.4 passed 216 source tests, 44 bundled integration tests and the built-server smoke. Format, lint, types, audit, Gitleaks, Semgrep and Trivy passed. GitHub showed 14 successful checks and CodeRabbit pending. Below, CT means `apps/api/src/cases.test.ts`. API source filenames are relative to `apps/api/src`.

| Judge step | Result and evidence |
|---|---|
| 1 | Verified. Merge 2772374 includes the #27 voice head. Frozen install passed. |
| 2 | Verified. HTTP and voice share the string resolver at `reservations.ts:19` and `app.ts:280`. Production supplies reservation access at `index.ts:58`. CT 516, 523. |
| 3 | Verified. CT 516 and 523 observed 101 and one new fake wire for a live reservation, 401 and zero new wires after expiry. |
| 4 | Implementation verified. CT 374 checks exact copy, no paging claim and one emergency ticket for ops_lead. See `case-actions.ts:190`, playbook `reconcile.ts:19`, `examples.ts:241` and playbook README line 30. Copy sign-off unverified. |
| 5 | Implementation verified. CT 394 observes one urgent-review reply and an urgent operations ticket for the beeping smoke alarm. Playbook `reconcile.ts:35`. Copy sign-off unverified. |
| 6 | Verified. `case-routes.ts:90` filters seven ticket event kinds. CT 405 declines the proposal and checks the original ticket reason. |
| 7 | Verified. `case-routes.ts:251` and 403 authenticate first, then read board and initial SSE state in separate read-only repeatable-read transactions. CT 617 exercises concurrent writes for both. |
| 8 | Partly verified. CT 325 checks a fresh 30-minute deadline on reopen and subsequent hw.no_ack. `case-actions.ts:144` clears acknowledgment. Multiple rule intervals regress as described above. |
| 9 | Verified. `app.ts:312` commits verification before returning 404. CT 534 observes inactive, non-busy challenge. |
| 10 | Verified. `case-timer.ts:18` filters acknowledged work and line 44 logs per-ticket failures. CT 562 exercises both. |
| 11 | Verified. CI line 82 invokes the built suite. `apps/api/scripts/built-smoke.ts:17` launches dist/index.js. Seeded intake returned 201, anonymous board 401, SIGTERM exit 0. |
| 12 | Verified. CT 345 checks one completion event per case, CT 674 checks SSE revocation, CT 221 checks singular “minute”. Writer closes at `index.ts:28`. |
| 13 | Verified. API README lines 57–62 match filed issues #36–39. |

**Seed and access.** CT 188 verified units 1–9, riser membership exactly 1/4/7 and reports from 4/7. Independent checks on both guest ID routes returned 403 across same-building and different-building reservations, 401 without credentials, and preserved the owner’s open case. Guest credentials alone returned 401 on all three staff ID mutations with valid payloads.

**Open CodeRabbit threads.** Agree with both. At `case-actions.ts:75`, a city such as Frankfurt (Oder) fails the writer schema and line 337 ignores rejection. At CT 184 the SSE reader discards earlier complete frames, so its privacy assertion misses tokens in an earlier snapshot.

**Score 8/10. Ready to merge: no.**

Remaining required changes:

1. Preserve independent acknowledgment rule intervals across opening and reopening. Test 30- and 90-minute rules at both boundaries.
2. Map unsupported analytics cities to null using the writer’s city contract and test delivery.
3. Accumulate complete SSE frames and check earlier frames for the guest token.
4. Confirm the judge-required taste reviewer approved both guest replies.
