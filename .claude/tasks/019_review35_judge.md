# Judge ruling: PR #35 (`chore/local-dev-compose`, head aacd859)

Judge: Opus 5.5, read-only. Checked against the PR diff, `apps/api/src/index.ts`, `packages/integrations/src/{transport,clickhouse}.ts`, `case_events.sql` and the cached `nodemailer@10.6.1` package. Scope: the SMTP transport has no caller yet.

| # | Finding (source) | Ruling | Reason | Minimal fix | Sev. |
| --- | --- | --- | --- | --- | --- |
| A1 | README API command listens on all interfaces with public example secrets (Astra) | **Agree** | `index.ts` exports the app without `hostname`, so Bun binds `0.0.0.0` (Astra's lsof showed `*:port`). The new README pairs that with the published `AUTH_SECRET` and staff password. Compose and Vite are already on loopback. | Optional `API_HOST` in the API config (default `0.0.0.0` for the container), exported as `hostname`. Set `API_HOST=127.0.0.1` in `.env.example`. Do not use `HOSTNAME`: shells and Docker set it. | should |
| A2 | `@types/nodemailer` not needed (Astra) | **Agree** | 10.6.1 ships `dist/esm/nodemailer.d.ts`. The 8.x types are for another major version and can drift. | Remove it and refresh `bun.lock`. | nit |
| N1 | No CI tests for `mail.ts`; Mailpit test skips `From` (Neon) | **Partial** | The missing `From` check is real and cheap. A TLS/net stub suite is too much for code with no caller. Neon checked the two TLS option lines by hand. | Assert `From.Address === SMTP_FROM`. Add the stub tests with the first caller. | nit |
| N2 | Nodemailer errors carry the recipient and SMTP reply; no wide event (Neon) | **Partial** | The leak is real: a 550 message includes the address. But nothing calls `send()` or logs yet, so no PII reaches logs in this PR. Per AGENTS.md, the wide event belongs to the sending job. | None now. The first caller PR throws a coded error from `send()` and emits `{event:"mail.send",status,duration_ms}` with no addresses. Track it on the on-call issue. | nit (later must) |
| N3a | No SMTP AUTH (Neon) | **Disagree** | YAGNI: no relay is chosen. But the README line "ready for the future on-call email page" claims too much. | README: "Local SMTP transport; production relay settings are not wired yet." | nit |
| N3b | Pin TLS options and `logger:false` (Neon) | **Partial** | The defaults are already safe (Neon checked). An explicit `rejectUnauthorized: true` still stops `NODE_TLS_REJECT_UNAUTHORIZED=0` from turning checks off, for one line. `logger` is already off by default. | `tls: { minVersion: "TLSv1.2", rejectUnauthorized: true }`. | nit |
| N3c | Whitespace in `SMTP_HOST`; `localhost` skips the TLS requirement (Neon) | **Disagree** | A relay on the same host is a normal setup, and its traffic stays on the machine. A host with whitespace fails DNS lookup and cannot weaken TLS. | None. | — |
| N4 | Postgres healthcheck has a 60 s budget and no `start_period` (Neon) | **Agree** | A measured cold start took 53.9 s, which leaves 6 s. A slower laptop fails `dev:services` on first clone. Warm starts are not affected. | `start_period: 60s` on `postgres`. ClickHouse took 9.4 s, so leave it. | should |
| N5 | `.env.example` `CLICKHOUSE_URL` is HTTP, but the writer requires HTTPS (Neon) | **Agree** | The writer reads exactly this variable and rejects `http://`. Once the writer is wired, the copied `.env` makes startup fail. | Rename it to `CLICKHOUSE_LOCAL_URL`, or comment it out. | nit |
| N6 | Healthcheck password on argv; hardcoded `default.case_events`; loose rego prefix (Neon) | **Disagree** | The argv is local to the container and holds a fixture password. `case_events.sql` has no database prefix and compose does not set `CLICKHOUSE_DB`, so `default` is correct. A two-part `127.0.0.1:5432` mapping is not a bind on all interfaces. The rego check caught 5 of 5 planted violations. | None. | — |
| N7 | `test:built` misses the root `.env` locally (Neon) | **Disagree** | It is a CI-only step that the README does not document, and CI sets the variable. | None. | — |

## Fix checklist (in order)

1. [ ] A1: add `API_HOST` to the config and the export, and to `.env.example`. Check with `lsof -iTCP -sTCP:LISTEN` that the API listens on `127.0.0.1` only.
2. [ ] N4: add `start_period: 60s` to the `postgres` healthcheck.
3. [ ] N5: rename or comment out `CLICKHOUSE_URL` in `.env.example`. Update the README.
4. [ ] N3a: change the README SMTP line.
5. [ ] N3b: add the `tls` option to `mail.ts`.
6. [ ] N1: assert `From.Address`. Run `bun run test:mailpit`.
7. [ ] A2: remove `@types/nodemailer`, run `bun install`, then `bun run check`.
8. [ ] On the on-call email issue, record N1 and N2 as requirements for the first caller.
9. [ ] Re-run all gates (`fmt:check`, `lint`, `check`, `bun test`, `audit`, the Trivy compose policy).

Merge-blocking: A1 and N4. The rest is cheap hygiene or waits for the first caller.
