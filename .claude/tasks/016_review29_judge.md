# PR #29 judge ruling (`feat/case-api` @ 47ecd65)

Judge: Opus 5.5, read-only. Sources: diff `origin/main...origin/feat/case-api`, temp worktree `/tmp/judge29` (removed), Postgres 17 as in CI. The 6 tests in `cases.test.ts` pass. I also ran a throwaway repro test file (deleted).

## Rulings

| # | Source | Finding | Ruling | Severity | Minimal fix |
|---|---|---|---|---|---|
| 1 | Astra | Emergency: the guest reads "We are alerting our on-call team". Only a board ticket is created. | **Agree** | **blocker** | Change the copy so it states only what happened (see below). A real page is a follow-up issue. |
| 2 | Neon 1 | Board `because` takes the latest event of any kind | **Agree** (reproduced) | should | Filter `latest` to ticket kinds: `ticket_linked`, `scope_widened`, `ticket_updated`, `ticket_escalated`, `safety_paged`, `staff_handover`, `action_queued`. Skip the index-order nit. |
| 3 | Neon 2 + Astra | Board and SSE snapshot read under READ COMMITTED | **Agree** on the problem. **Partial** on Neon's fix. | should | Do not run `staffTransaction` itself at repeatable read. The snapshot would be fixed before the session recheck that follows the lock, so a revocation that commits during the wait would be missed. Authenticate as today, then run `board()` and the cursor read in a second transaction with `{ isolationLevel: "repeatable read", accessMode: "read only" }`. Trade-off: one more round trip. |
| 4 | Neon 3 | `keyBox` 404 rolls back `finish` and leaves the challenge `busy` | **Agree** (read from code, not run). #29 makes this path reachable for the first time: on main, `resolve` returned null, so the route always gave 401. | should | `keyBox` returns `Promise<string \| null>`. The route commits `finish`, then returns 404 when the value is null. Test: with no key-box code configured, the route returns 404 and the challenge has `busy=false`. |
| 5 | Neon 4 + Astra | A reopened ticket keeps `acknowledgedAt`, so `hw.no_ack` never fires | **Agree** (reproduced: timer at `ackDueAt + 1 min` before `dueAt`, no escalation). Not "indefinitely": `hw.unresolved` still fires at `dueAt`. | should | On reopen, set `acknowledgedAt: null` and `ackDueAt = at + ` the `no_ack` minutes from the playbook (hot water 30, heat 15). If only `acknowledgedAt` is cleared, the old `ackDueAt` is in the past and the timer escalates on the next tick. On assignment, keep `job.acknowledgedAt ?? at`. Known limit: `escalatedRuleIds` still blocks a second `no_ack` if one fired before. Test: guest says "still cold", the timer runs, `hw.no_ack` fires. |
| 6 | Neon 5 + Astra | Timer: candidates that cannot escalate, no isolation between candidates, sequential scan | **Partial** | should (isolation), nit (rest) | Add `isNull(acknowledgedAt)` to the `ackDueAt` branch. Wrap each candidate in try/catch and log `case.timer` with `ticket_id`. Today one throwing ticket aborts every tick in the same order. Skip the index. |
| 7 | Neon 6 + Astra 5 | Gaps against #1, #6, #13 | **Partial**. A follow-up issue is enough, except the last item. | should | (a) No `playbooks` table or replay, for the 160–175 s beat: issue. (b) No `hw.ask` or `hw.check_heater` (20–35 s), no `offer_credit` or fresh-TOTP approval (120–140 s), and `guestFacts` is `{}`, so there is no next update time (65–95 s): issues, and the README lists these beats as pending. (c) `uplinkId` unused: **disagree** for the demo, because the riser covers the scripted case. (d) `linkedTicket` takes one ticket: **disagree**. It takes the earliest link, which is the primary ticket. The heater ticket is linked later. (e) Running the seed again mixes demo buildings: issue, with the reset button from #6. **"Possible" hazard gets no guest update** (reproduced: `updates: []`): **agree, fix in #29.** |
| 8 | Neon 7 | Duplicate `ticket_updated` on `done`. Clock-skew 200. | **Partial** | nit | Duplicate confirmed (2 identical rows per tap). Skip the duplicate in `applyPatch`. Skew: **disagree**. The server sets both timestamps, and `done` needs earlier steps. |
| 9 | Neon 8 | No SQL `CHECK`s, no `close()` on SIGTERM, missing tests | **Partial** | nit | `CHECK`s: skip, since zod and the types cover it. SIGTERM: **agree**. Call `caseEventWriter?.close()`. Tests: add an SSE-revocation test (AGENTS.md: session changes need a test). |
| 10 | Astra 6 | `test:built` never runs `dist/index.js` | **Partial** | should | The entry bundles correctly (`dist/index.js:1545` keeps `import.meta.main`). AGENTS.md still wants a test against the built app. Add a CI smoke: `bun dist/index.js` on Postgres, then `seed:demo`. Intake with a bearer → 201. Board with no cookie → 401. |
| 11 | Judge | "within 1 minutes" on the approval card | new | nit | Pluralise at `packages/playbook/src/reconcile.ts:131`. |

## Emergency page (finding 1)

**Ruling: change the copy now. Track a real page as a follow-up.**

A real page needs more than #29 has today:
- The only Vonage dependency is `@vonage/verify2`, which sends OTPs, not messages.
- The SMTP PR has not merged.
- The schema has no on-call roster.
- The emergency is not a beat in demo #6.

What is true today: an `emergency` ticket owned by `ops_lead` appears live on the board. For hot-water cases, an unacknowledged emergency ticket also escalates within the timer ticks, because `ackDueAt = now`. Reproduced: `hw.no_ack` fired and the owner stayed `ops_lead`.

Required:
1. `packages/playbook/src/reconcile.ts:19` (`safetyMessage`, from #20, outside #29's diff). Keep the first two sentences. Replace the third, for example: "We have marked your report as an emergency for our operations team."
2. Update the `safety-page` text in `examples.ts:241` to match.
3. Change the ticket title "Safety page" (`case-actions.ts:179`) to "Emergency report".
4. `packages/playbook/README.md:26` says "a page to the on-call operations lead". Change it to "an emergency ticket for the operations lead".
5. Keep the `safety_paged` event (ClickHouse code 14). Add one README line: no external notification is sent.
6. **Test** (extend `cases.test.ts:309`): assert the exact new text, no update matching `/on-call|alerting|paged/i`, and the `ops_lead` emergency ticket.
7. Follow-up issue: an on-call notifier. SMTP through Mailpit first, Vonage SMS later. It records `safety_page_sent` or `safety_page_failed`. The on-call sentence comes back only after a recorded delivery, with a test.

In the same file, the `possible` branch must also send a guest message, for example: "Our operations team has your report and will review it urgently." Test: "The smoke alarm is beeping" gives exactly one update. **Both sentences are guest-facing, so a taste-qualified reviewer must approve them.**

## Checked and correct

Guest isolation (hashed and expiring bearer, ownership check, 403 across guests), full-session staff guard on each SSE poll, the technician assignee check, the lock order, append-only `case_events`, no PII in logs or ClickHouse, and the two-operator race (200 and 409).

## Fix checklist (in order)

1. [ ] Merge #27 first. Rebase #29 and resolve `app.ts`, `index.ts`, `README.md`, `package.json` and `bun.lock`; `bun install --frozen-lockfile` must pass.
2. [ ] Keep a string-token guest resolver for voice. `voice.ts` already strips `reservation.` and calls `resolveGuest(token)` → `config.guest.resolve`. Make #29's header-based `resolveGuest` delegate to it, and keep `guest: reservationAccess(db, …)` in `index.ts` so voice uses it.
3. [ ] Voice tests on `/api/voice/stt`: valid seeded token → 101 and a session; expired token → 401 and no wire.
4. [ ] Row 1: copy, title, README and example text, plus the test.
5. [ ] Row 7: guest message for `possible`, plus the test.
6. [ ] Row 2, plus a test: after a decline, Unit 4's card does not read "An operator declined…".
7. [ ] Row 3: a separate read-only repeatable-read transaction for the board.
8. [ ] Row 5, plus the `hw.no_ack` test.
9. [ ] Row 4, plus the `busy=false` test.
10. [ ] Row 6.
11. [ ] Row 10: built-app smoke in CI.
12. [ ] Nits: rows 8, 9 and 11.
13. [ ] README pending beats. File issues for 7(a), 7(b), 7(e) and the on-call notifier.
