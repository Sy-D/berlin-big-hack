# Re-check: PR #35 (`chore/local-dev-compose`, `aacd859..53b061c`)

Reviewer: Gemini 4 Neon (read-only, temp worktree `/tmp/neon-rc35`, removed after run). Checked `aacd859..53b061c` (`origin/main` merge `6c02adb` + fix `53b061c`).

## Judge checklist (`019_review35_judge.md`)

| # | Item | Status | Evidence (`file:line`, test/check) |
| --- | --- | --- | --- |
| 1 | A1: `API_HOST` default, export, `.env.example`, loopback bind | **verified** | `apps/api/src/config.ts:3`, `apps/api/src/index.ts:35`, `.env.example:6`, `README.md:33`. Source (`bun apps/api/src/index.ts`) and built (`apps/api` `build`+`start`) both listened only on `TCP 127.0.0.1:3000 (LISTEN)` via `lsof`. No unit test; verified via `lsof` + variants. |
| 2 | N4: `postgres` `start_period: 60s` | **verified** | `compose.yaml:19`. `docker inspect` confirmed `StartPeriod: 60000000000` (60 s), `Interval: 3s`, `Timeout: 3s`, `Retries: 20`. Cold start healthy in 17 s. |
| 3 | N5: Rename/comment `CLICKHOUSE_URL` + README | **verified** | `.env.example:30` sets `CLICKHOUSE_LOCAL_URL=http://127.0.0.1:8123` (`CLICKHOUSE_URL` unset); `README.md:19-21` separates local HTTP from HTTPS writer. `EXISTS TABLE default.case_events` via `CLICKHOUSE_LOCAL_URL` returned `1`. |
| 4 | N3a: README SMTP wording | **verified** | `README.md:40`: "Local SMTP transport is available. Production relay settings are not wired yet." |
| 5 | N3b: TLS options in `mail.ts` | **verified** | `apps/api/src/mail.ts:27` sets `tls: { minVersion: "TLSv1.2", rejectUnauthorized: true }`. Verified against live mock STARTTLS servers below. |
| 6 | N1: Assert `From.Address` + Mailpit test | **verified** | `apps/api/src/mailpit.integration.ts:8,15,40`. `bun run test:mailpit` passed (1/1, 7 expects) and passed with `SMTP_FROM=alerts@sparekey.example`. |
| 7 | A2: Remove `@types/nodemailer` | **verified** | Absent from `apps/api/package.json` and `bun.lock` (0 matches). `bun install --frozen-lockfile` and `bun run check` passed with `nodemailer@10.6.1` bundled types. |
| 8 | Record N1/N2 on on-call issue | **verified** | Issue `#36` comment `IC_kwDOV_QCeM8AAAABr623Vg` records TLS/net stub tests, coded errors without SMTP reply/address leaks, and `{event:"mail.send",status,duration_ms}` wide event. |
| 9 | All gates + clean-clone flow | **verified** | Clean clone (`cp .env.example .env` -> `dev:services` -> `db:migrate` -> `db:seed` -> `bun test` 213/213 -> `test:mailpit` 1/1 -> `test:built` 30/30 -> `dev:services:down` + `-v`): passed, 0 containers left. Local gates clean: `fmt:check`, `lint` (0/0), `check`, `audit`, `gitleaks`, `semgrep`, `trivy fs`, `trivy config` (`local-services.rego`). CI: 15/15 green on `53b061c`. |

## Blocker variants and Gradium startup check

- **A1 variants**: Omitting `API_HOST` defaulted to `0.0.0.0` in `configSchema.parse`; `API_HOST=0.0.0.0 PORT=3011` bound `TCP *:3011 (LISTEN)` and `API_HOST=::1 PORT=3012` bound `TCP [::1]:3012 (LISTEN)`. `configSchema.safeParse` accepted `127.0.0.1`, `::1`, `0.0.0.0`, `localhost` and rejected `""`, `127.0.0.1:3000`, `http://127.0.0.1`, trailing whitespace/newline, and `"bad host"`.
- **N3b TLS variants**: With `NODE_TLS_REJECT_UNAUTHORIZED=0`, `createSmtpMailTransport().send()` against an ephemeral STARTTLS server still rejected a self-signed cert (`ESOCKET self signed certificate`) and rejected TLSv1.1-only (`ESOCKET Client network socket disconnected before secure TLS connection was established`).
- **Gradium startup**: With `.env` copied from `.env.example`, `GRADIUM_API_KEY` is `undefined` (`.env.example:40`), so `bun apps/api/src/index.ts` started cleanly and returned HTTP 503 on `GET /api/voice/stt` (upgrade headers). Exporting `GRADIUM_API_KEY=""` failed startup as expected (`apps/api/src/index.ts:9`).

## Open CodeRabbit threads

CodeRabbit added a second thread after `53b061c`; both open threads are ruled below.

| Thread | Location | Ruling | Reason and minimal fix |
| --- | --- | --- | --- |
| `PRRT_kwDOV_QCeM69F13m` | `infra/gcp-vm/README.md:101` | **Agree** | `google_compute_global_address.edge` is created by the stack (`edge.tf:101`), `var.domain` is required (`variables.tf:11`), and `gce-app-cert` (`edge.tf:82-85`) lacks `create_before_destroy`, so applying with placeholder `guest.example.com` and changing `domain` later fails on the in-use cert. Fix: document keeping placeholder `domain` for `tofu plan -target=google_compute_global_address.edge -out=edge.tfplan && tofu apply edge.tfplan`, reading `tofu output -raw edge_ip`, then setting `domain` to `<edge-ip-with-dashes>.sslip.io` before full plan/apply. |
| `PRRT_kwDOV_QCeM69GCWK` | `.env.example:41` | **Agree** | `.env.example:39-42` comments out only `GRADIUM_API_KEY=` while leaving `GRADIUM_VOICE_ID=` and `GRADIUM_BROWSER_ORIGINS=` empty. Uncommenting only `GRADIUM_API_KEY` crashes API startup (`packages/integrations/src/gradium.ts:19-24`), and empty `GRADIUM_VOICE_ID=` breaks `apps/api/scripts/voice-smoke.ts:78`'s `?? "Bla6SbVMczYnOhfK"` fallback (`parseEnv` returns `""`, not `undefined`). Fix: comment out `# GRADIUM_VOICE_ID=` and `# GRADIUM_BROWSER_ORIGINS=` too, and note all three must be set together (matching `apps/api/README.md:37`). |

## Regressions

No regressions in the clean-clone flow, loopback binding, tests, or security gates. The only defect introduced by `53b061c` is leaving `GRADIUM_VOICE_ID=` and `GRADIUM_BROWSER_ORIGINS=` uncommented in `.env.example:41-42` (`PRRT_kwDOV_QCeM69GCWK`).

Score: 9/10

ready to merge: no

Remaining required changes:
1. `infra/gcp-vm/README.md:101`: Document reserving `google_compute_global_address.edge` and reading `tofu output -raw edge_ip` before setting `domain` to `<edge-ip-with-dashes>.sslip.io` for the full plan/apply.
2. `.env.example:39-42`: Comment out `# GRADIUM_VOICE_ID=` and `# GRADIUM_BROWSER_ORIGINS=` with `# GRADIUM_API_KEY=` and state all three must be set together to enable Gradium voice.
