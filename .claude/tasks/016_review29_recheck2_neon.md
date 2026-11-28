# PR #29 recheck at `2ba2ef4`

Diff reviewed: `89fcd1c..2ba2ef4` on `feat/case-api` (5 files, +95/-26). All four required changes from `016_review29_final_astra.md` are verified.

## Checklist

| Required change | Verdict and evidence |
|---|---|
| Key-box auth re-check and proof consumption | Verified. `apps/api/src/app.ts:33-36,314-319` passes `b` into `config.guest.keyBox(b, tx)` in the same transaction after `finish(tx, b)` sets `active: false, busy: false`. `apps/api/src/reservations.ts:47-69` locks the reservation row `FOR SHARE`, then checks `id`, `guestTokenHash`, `phone`, `channel`, and `guestTokenExpiresAt > clock_timestamp()`. Returning `undefined` commits proof consumption and returns `401 { error: "invalid_factor" }` (logging `auth.mfa_failed`). Covered by `apps/api/src/cases.test.ts:589-625`. |
| Standalone built-test command | Verified. `apps/api/package.json:11` prepends `bun run build &&` to `test:built`; `.github/workflows/ci.yml:80-81` drops the separate build step. Verified after `rm -rf apps/api/dist` and after overwriting `apps/api/dist/index.js` with invalid JS: both rebuilt `dist/index.js`, passed 47/47 bundled tests, and passed `built-smoke.ts`. |
| Accumulate initial SSE board frame | Verified. `apps/api/src/cases.test.ts:172-203` adds `streamFrames` (streaming `TextDecoder`, `\n\n` framing) and `readBoardFrame` (advances via `.next()` without closing the generator). `apps/api/src/cases.test.ts:793-796` uses `readBoardFrame(streamFrames(reader))`. |
| Drain queued SSE frames at revocation | Verified. `apps/api/src/cases.test.ts:803-822` reads the board frame, deletes the staff session, drains queued frames to EOF via `await Array.fromAsync(frames)`, and asserts `signal.aborted === false` within the 4 s timeout. |

## Independent Postgres reproductions

Executed against local PostgreSQL 16.14 on `2ba2ef4`:

1. **Expiry during `provider.check`**: returned `401 { error: "invalid_factor" }`, committed challenge `{ active: false, busy: false }`, and rejected replay even after extending `guestTokenExpiresAt` back into the future (0 further provider calls).
2. **Token revoked (hash rotated)**: between `/start` and `/verify` blocked both old and new tokens with `401` and 0 provider calls; during `provider.check` returned `401`, consumed the proof, and blocked replay with the new token.
3. **Reservation ended (deleted)**: between `/start` and `/verify` returned `401` with 0 provider calls; during `provider.check` returned `401` and consumed the proof.
4. **Concurrent `FOR UPDATE` + `clock_timestamp()`**: confirmed via `pg_stat_activity`/`pg_blocking_pids` that `keyBox`'s `FOR SHARE` waited on an uncommitted reservation lock, then denied with `401` and consumed the proof both when the lock rotated the token hash and when wall-clock expiry elapsed during the wait (`now() < expiresAt < clock_timestamp()`).
5. **Phone/channel change & non-demo seed**: changing `phone` or `channel` during `provider.check` returned `401` and consumed the proof; `seed = null` returned `404` when valid and `401` when expired, consuming the proof in both.
6. **SSE framing & revocation**: 1-byte split UTF-8 `event: board` reassembled cleanly while keeping trailing frames intact; live `/api/ops/stream` drained a queued `: keepalive` after session deletion and reached EOF with `signal.aborted === false`.

## Open CodeRabbit threads

| Thread | Ruling |
|---|---|
| `apps/api/src/app.ts` — Key-box link re-check | Already fixed in `2ba2ef4` (`app.ts:314-319`, `reservations.ts:47-69`, `cases.test.ts:589-625`). |
| `apps/api/src/case-state.ts` — Reopened `hw.no_ack` escalation | Already fixed (`case-state.ts:145-175`, `cases.test.ts:395-435`). |

## Gates and regressions

Local gates on detached worktree at `2ba2ef4`: `fmt:check`, `lint` (0 errors, 0 warnings), `check`, `bun test` (221 pass), `test:built` (47 pass + built smoke), `audit` (0 high/critical), `gitleaks`, `semgrep` (352 rules, 0 findings), and `trivy` all passed. GitHub checks: 15/15 passing (including CodeRabbit). No regressions found in `89fcd1c..2ba2ef4`. Note: `origin/main` advanced (`52e39ed`, PR #35), introducing merge conflicts in `apps/api/src/config.ts` and `apps/api/src/index.ts`.

**Score: 9/10. Ready to merge: yes** (once rebased/merged with `origin/main`).

Remaining required changes: none for `2ba2ef4` (rebase/merge `origin/main` to clear conflicts in `apps/api/src/config.ts` and `apps/api/src/index.ts`, and resolve the two outdated CodeRabbit threads).
