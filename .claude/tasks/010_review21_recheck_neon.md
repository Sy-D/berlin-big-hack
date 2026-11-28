# PR #21 re-check (`feat/auth` @ `105aa34`, OLD `4b32b5f`)

Reviewer: Gemini 4 Neon (read-only). Inspected `4b32b5f..105aa34` in a temp worktree against local PostgreSQL 16 (worktree and `_test` DB removed afterwards).

**Gates at `105aa34`:** `fmt:check` clean; `lint` 0/0; `check` 0; `bun test` 26/26; `test:built` 21/21; `audit` 0 high/critical; `gitleaks` 0; `semgrep` 0; `trivy` 0. `gh pr checks 21`: 21 green, 1 skipped (`Dependency Review`), 1 pending (`CodeRabbit`).

## 1. Judge checklist verification

| Step | Status | Implementation (`file:line`) | Covering test & repro result |
|---|---|---|---|
| 1. #1 TOTP single use | **verified** | `packages/db/migrations/0001_auth_controls.sql:9`, `apps/api/src/staff.ts:127-149,230-248,304` | `auth.test.ts:313-323`. Repro: concurrent two-session verify `[200, 401]`; login code rejected as `oldCode` on `/auth/change/totp` (`401`) and `/auth/change/password` (`401`). |
| 2. N1 Current password on password change | **verified** | `apps/api/src/app.ts:163-176`, `apps/api/src/staff.ts:253-277` | `auth.test.ts:300-312`. Repro: missing `currentPassword` `422`, wrong `401` (increments failures to lock at 10), valid `200` + revokes session + new login `200`. |
| 3. #2 Login rate limit | **verified** | `packages/db/migrations/0001_auth_controls.sql:1-5`, `apps/api/src/staff.ts:170-194`, `apps/api/src/app.ts:94-95` | `auth.test.ts:324-331,359-381`. Repro: 30 wrong passwords → `10 × 401`, `20 × 429` (avg `0.85 ms`, pre-scrypt); valid password from new IP still `429`. |
| 4. #7 Staged TOTP rotation | **verified** | `packages/db/migrations/0001_auth_controls.sql:8`, `apps/api/src/app.ts:177-188`, `apps/api/src/staff.ts:278-312` | `auth.test.ts:263-299`. Caller stays `200` after `/auth/change/totp`; `/auth/change/totp/confirm` rotates cookie, returns backup codes, revokes other sessions. |
| 5. #3 Phone honours lockout & counts failures | **verified** | `apps/api/src/app.ts:56-57,207-210`, `apps/api/src/staff.ts:73-84` | `auth.test.ts:239-250`. Repro: 10 TOTP failures lock account → TOTP `401`, backup `401`, `/auth/phone/start` `403`; phone failure at count 9 triggers lock (`403`). |
| 6. #5 Deactivate challenge on `provider.start` fail | **verified** | `apps/api/src/verify.ts:127-130` | `auth.test.ts:332-341`. Repro: failed start `500` (spend `1`), immediate retry `200` (spend `2`). |
| 7. #9 Vonage timeout (and I/O outside tx) | **verified** | `apps/api/src/verify.ts:14,137-185` | `verify.test.ts:18-34` (stalled fetch aborted by 5 s timeout); `auth.test.ts:26-40,191,238` (`assertUnlocked`). |
| 8. #10 Wide events | **verified** | `apps/api/src/app.ts:92-127,132` | `auth.test.ts:382-409`. Logs `userId`, `auth.mfa_failed` on `/verify`, `/change/*`, `*/confirm` `401`s, `error_name` on `500`. |
| 9. #11 Test hardening | **verified** | `apps/api/src/auth.test.ts:144-145,342-357`, `apps/api/src/config.test.ts:4-17` | Full cookie flags, distinct `x-edge-client` buckets, individual SMS caps, `configSchema` unit test all pass. |
| 10. CodeQL #1 & `skipLibCheck` | **verified** | Alert #1 dismissed (`false positive`, HIBP prefix + scrypt); `AGENTS.md:47` | `CodeQL` check green; `AGENTS.md:47` documents Drizzle ORM 0.45.4 reason. |
| 11. Nits (#6,#8,#12,#13) & N2 issue | **verified** | `apps/api/README.md:31,33`; PR body (Hono cooldown); issue #24 | All documented; #24 tracks LB `EDGE_IP_HEADER` overwrite. |

**Adversarial variants tested:**
1. **TOTP monotonicity & confirm replay:** `now + 1` code accepted (`200`), then `now` code rejected (`401`); `/auth/change/totp/confirm` without staged secret `401`; concurrent confirms `[200, 401]`; replaying confirm code as `oldCode` `401`.
2. **Login quota normalization:** Mixed-case email (`lower`/`UPPER`) shares the 10-attempt account cap (11th `429`); `198.51.100.7` and `::ffff:198.51.100.7` share the 50-attempt IP cap (`429`).
3. **`changePassword` while locked:** 10 wrong `currentPassword` calls lock the account and block valid credentials (`401`), but `staff.ts:265` still runs scrypt (~37 ms) before `oldFactor` checks `lockedUntil` (minor CPU nit from a `full` session).

## 2. Open CodeRabbit threads

| Thread (`file:line`) | Issue | Ruling |
|---|---|---|
| `PRRT_kwDOV_QCeM69FK09` (`apps/api/src/auth.test.ts:8`) | `test:built` bundles `auth.test.ts`, not `dist/index.js` | **already fixed** — `config.test.ts` covers env validation and the PR body explicitly scopes `test:built` to `createApp` (matches judge #11). |
| `PRRT_kwDOV_QCeM69FK1A` (`apps/api/src/auth.test.ts:221`) | No test for successful `/auth/logout`, cookie expiry and replay `401` | **agree (minimal fix)** — verified manually (`204`, `Max-Age=0`, replay `401`); add a 5-line test in `auth.test.ts`. |
| `PRRT_kwDOV_QCeM69FK1E` (`apps/api/src/seed.ts:22`) | Account commits before `output.writeFile`; write failure orphans account | **agree (minimal fix)** — write the file inside the seed transaction before commit (unlink on error), keeping `wx` and `0o600`. |

## 3. Regressions introduced by fixes

- **`verify_challenge.busy` wedge on aborted post-check tx (`apps/api/src/verify.ts:137-160`, `apps/api/src/app.ts:201-218,234-246,273-277`) — should (non-blocker):** Unlike `cancel()` (`verify.ts:176-184`), `check()` commits `busy = true` and relies on the caller running `finish(tx, current)` without a `try/finally` fallback. Reproduced twice: (a) logging out `s1` while `provider.check` is in flight on `/auth/verify/phone` makes `withStaff` throw `401` before `finish`, leaving `busy = true, active = true` and causing `409` on `/auth/phone/start` for 3 min; (b) throwing in `guest.keyBox` rolls back `finish`, leaving `busy = true, active = true` and causing `409` on `/guest/step-up/start` for 3 min. Fail-closed (no replay/bypass), self-heals at 3-min expiry. Minimal fix: clear `busy = false` (and `active = false` if `ok || attempts >= 3`) in a fallback `catch` when the caller tx aborts.
- **Scrypt on locked account in `changePassword` (`apps/api/src/staff.ts:261-270`) — nit:** check `lockedUntil` before `verifyPassword`.

---

**Score: 8.5/10**
**ready to merge: yes**
**Remaining required changes:** none (all 3 blockers and all 11 judge checklist items are verified; recommended non-blocking follow-ups: add `busy = false` fallback in `verify.ts:check`, check `lockedUntil` before `verifyPassword` in `staff.ts:changePassword`, persist enrollment file before commit in `seed.ts`, and add a successful `/auth/logout` replay test in `auth.test.ts`).
