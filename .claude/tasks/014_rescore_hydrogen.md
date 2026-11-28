# Scorecard Re-score — Gemini 4 Hydrogen

Read-only review of `origin/main` at `b694566` (`infra: lab mode (#26)`) and `a6a3d2b` (identical app/package code). Unwired plans and open PRs (`#27`–`#32`) score `0–1`.

## Evidence Summary

- **Gates (`b694566`)**: `fmt:check` (102 files), `lint` (60 files, 152 rules incl. anti-slop), `check` (6 workspaces, 0 errors), `audit` (532 pkgs, 0 high/crit), `gitleaks` (135 commits, 0), `semgrep` (162 files, 352 rules, 0), `trivy fs` (0), `tofu fmt`/`validate` (4 `infra/gcp-vm` roots) pass. `aikido-local-scanner` absent.
- **Tests**: Clean `bun test` fails (`172 pass, 1 fail`: `apps/api/src/auth.test.ts:11` ZodError without `AUTH_TEST_DATABASE_URL`). With PostgreSQL 16: `bun test` passes (`193 pass, 0 fail`, 722 expects/11 files); `@spare-key/api` `test:built` passes (`21 pass`, `dist/index.js` `28.66 KB`).
- **Web (`apps/web`)**: `test:env` passes; `react-doctor` `100/100`; `budget.ts` passes on `redact` (`62.0–66.3 KB` cold JS, `366 B` CSS) and `react-dom` (`99.5–103.8 KB`, route JS `<=4.6 KB`); `e2e/scaffold.pw.ts` passes `8/8` (`redact` 5.6s, `react-dom` 7.8s).

## Scorecard (0–10)

| Dimension | Score | Evidence (`origin/main` @ `b694566`) |
| --- | ---: | --- |
| Arbio: technical complexity | 4.5 | Isolated `packages/playbook` (`engine.test.ts` 854L), auth/Verify API, 4 integration clients, 4-root IaC; zero case DB/API wiring. |
| Arbio: user experience | 1.5 | Only 3 scaffold routes (`/`, `/units`, `/units/$unitId` on `shared/fixtures.ts`); zero guest, voice, OTP, ops, or tech UIs. |
| Arbio: creativity | 4.0 | 3-level hazard routing, Blender `public/models/apartment.glb` (201 KB + 3 PNGs), Redact benchmark; unwired from product flows. |
| Arbio: "use it on Monday" | 2.0 | Playbook replay gate, `api/src/seed.ts`, and `infra/gcp-vm/README.md` exist; zero ticket tables, `index.ts:19-24` stubs `GuestAccess`, clean `bun test` fails. |
| Aikido: Most Secure Build | 5.5 | 7 gates, CSP, `test:env`, and `b694566` `lab_*` least-privilege SQL roles pass; no Aikido scan, STRIDE `TBD`, no app image, `#24`/`#25`/`#28` open. |
| Vonage 2FA | 5.5 | `api/src/verify.ts` + `0001_auth_controls.sql` implement Verify v2 SMS/WA, advisory locks, daily caps; `GuestAccess` stubbed, no UI, keys untested. |
| Gradium voice | 2.0 | `integrations/src/gradium.ts` handles PCM16 16k/24k frames, origin/socket/16 KiB limits (6 tests); no `/api/voice` WS route or browser audio UI. |
| Gemini in core path | 2.0 | `integrations/src/gemini.ts` enforces Vertex JSON Schema, `<untrusted_*>` tags, URL allowlists (8 tests); unwired from `playbook`/API. |
| ClickHouse | 2.0 | `case_events.sql` (90d TTL) + `clickhouse.ts` bounded batch writer pass 5 tests; zero live emission or city-count query. |
| Tavily | 1.5 | `integrations/src/tavily.ts` enforces 128 KiB cap and `redirect:"error"` (4 tests); uncalled by `lookup: web` or API routes. |
| UI / visual design | 2.0 | Minimal `styles.ts`/`base.css` (366 B CSS) + `overview.png`; `public/models/*.png` unreferenced; zero role screens, status chips, or map. |
| Accessibility (WCAG 2.2 AA) | 4.5 | `axe-core` passes (`0` violations) with 44px targets, `:focus-visible`, `#172a24` contrast, `showModal()` focus return; no skip link, 0% product UX built. |
| Performance (budgets) | 6.5 | Dual-renderer Brotli budgets pass (`62–104 KB` cold, `<=4.6 KB` route JS), `useDeferredValue`, lazy chart; `/api/vitals` 404s, 3D/voice unmeasured. |
| Security (app + infra) | 6.5 | TOTP anti-replay, HIBP, Origin CSRF, `__Host-` cookies, private/WAF/Wazuh/SQL-cert IaC (`b694566` `lab` mode valid); un-deployed, empty STRIDE, `#24`/`#25`/`#28` open. |
| Logging & observability | 5.5 | PII-free wide JSON events (`app.ts`, `transport.ts`), `observability.tf` 6 alerts/Wazuh, `vitals.ts`; `/api/vitals` 404s, zero case/playbook/SSE events. |
| Code quality (lint/types/tests) | 7.0 | `0` lint/fmt/TS/react-doctor issues; `193` Bun + `21` built-API + `16` Playwright pass with Postgres; docked for clean `auth.test.ts:11` fail and zero E2E flow. |
| Scope discipline | 5.0 | Strict budgets and tidy packages, yet infra, Tavily, 3D stills, and Redact tuning landed ahead of any Postgres case table, API route, or UI workflow. |
| **Overall** | **4.0** | Mean of 17 criteria (`67.5 / 17`). Strong isolated modules/gates; needs one live end-to-end case flow across UI, API, DB, AI, voice, and 2FA. |

## Concrete Improvements (< 8 Dimensions)

| Dimension | Top changes (paths + action) | Effort |
| --- | --- | ---: |
| Arbio: technical complexity | Add `cases`/`tickets`/`case_events` (`packages/db/src/schema.ts`), Hono/SSE (`apps/api/src/cases.ts`) calling `evaluate`/`executeStep` + `gemini.ts`, and live `GuestAccess` (`index.ts`). | 2.5h |
| Arbio: user experience | Ship `/guest/$token` (`apps/web/src/routes/guest.$token.tsx`), `/ops` SSE widening board (`ops.tsx`), and `/tech/$ticketId` (`tech.$ticketId.tsx`). | 2.5h |
| Arbio: creativity | Render `public/models/apartment_{fault_bathroom,technician_entrance}.png` (`0.3h`), lazy R3F `apartment.glb` `Asset_*` viewer (`1.5h`), and EU fault SVG map (`0.5h`). | 2.3h |
| Arbio: "use it on Monday" | Wire Postgres `reservations` + seeded EU fixtures (`index.ts:19-24`, `0.75h`), `/login` TOTP UI (`0.5h`), clean `bun test` (`0.25h`). | 1.5h |
| Aikido: Most Secure Build | Fill 6 STRIDE rows (`docs/SECURITY.md`, `0.4h`), run Aikido scan (`0.5h`), fix `#25` (`verify.ts`, `staff.ts:265`) & `#24` (`Caddyfile`, `0.75h`). | 1.65h |
| Vonage 2FA | Wire `GuestAccess` in `index.ts` (`0.4h`), add OTP/TOTP UI (`0.75h`), fix `#25` abort lock + live check (`0.5h`). | 1.65h |
| Gradium voice | Add authenticated `/api/voice` WS proxy in `apps/api/src/index.ts` (`0.75h`) and push-to-talk PCM16 + captions UI (`1.0h`). | 1.75h |
| Gemini in core path | Call `createVertexStructuredGenerator` in `cases.ts` to pick allowed `stepId` + `modelHazard` (`0.75h`); test rejected steps (`0.25h`). | 1.0h |
| ClickHouse | Flush `queuedCaseEventWriter` in `cases.ts` (`0.25h`); add `queryCityFaultCounts()` (`clickhouse.ts`) + `/api/ops/map` (`0.75h`); load seed rows (`0.2h`). | 1.2h |
| Tavily | Wire `createTavilyWebLookup` on `lookup: web` steps (`0.6h`), or defer (`0.1h`). | 0.6h |
| UI / visual design | Add role nav + badges (`1.2h`); show `public/models/*.png` + `Demo seed data` badge + map (`0.8h`). | 2.0h |
| Accessibility | Add skip link (`__root.tsx`) + `prefers-reduced-motion` (`base.css`, `0.25h`), `aria-live` + voice text fallback + 3D alt text (`0.75h`), `axe` audit (`0.25h`). | 1.25h |
| Performance (budgets) | Implement `POST /api/vitals` (`app.ts`, `0.25h`), dynamic-import 3D/voice chunks (`0.5h`), re-run `renderer.pw.ts` (`0.25h`). | 1.0h |
| Security (app + infra) | Enforce staff/guest RBAC in `cases.ts` (`0.5h`), fix `#28` full-mode PG grants (`infra/gcp-vm/README.md`, `0.25h`), ship `Dockerfile` + `#24`/`#25` (`0.75h`). | 1.5h |
| Logging & observability | Emit `case.reported`, `playbook.step`, `ticket.widened`, `escalation.fired`, `vitals.recorded` (`cases.ts`, `app.ts`) + 500 error test. | 0.75h |
| Code quality | Guard `auth.test.ts:11` outside strict CI (`0.25h`); add `dist/index.js` startup test + demo E2E (`0.75h`). | 1.0h |
| Scope discipline | Freeze peripheral features until the seeded end-to-end demo passes Playwright. | 0.2h |

## Top 5 Highest-Impact Changes (Next 6 Hours)

Assuming Arbio mock data stays unavailable (use clearly-labelled EU seed data) and GCP owner IAM remains blocked:

1. **Case Domain API, Seed Fixtures & Live `GuestAccess` (2.0h)** — Add `cases`, `tickets`, `case_events`, `reservations` (`packages/db`), clearly-labelled EU seed data (`packages/shared`), Hono CRUD + SSE (`apps/api/src/cases.ts`) running `evaluate`/`executeStep`, and real `GuestAccess` in `index.ts`.
2. **Guest, Operator & Technician UIs With Blender Stills (1.75h)** — Build `/login`, `/guest/$token` (intake, self-help, Vonage step-up), `/ops` (SSE feed, `scope_approval`, `Demo seed data` badge, map), and `/tech/$ticketId` rendering `public/models/*.png` (lazy GLB cutaway if time permits).
3. **Wire Gemini, ClickHouse & Gradium `/api/voice` (1.0h)** — Call `gemini.ts` in `/api/cases/report` bounded by `allowedStepIds`; emit/query `clickhouse.ts` for `/ops`; mount `gradium.ts` at `/api/voice` with push-to-talk + text fallback.
4. **Demo Playwright E2E, `bun test` Fix & `/api/vitals` (0.5h)** — Fix `auth.test.ts:11` clean-checkout fail, implement `POST /api/vitals` + `dist/index.js` startup smoke test, and add `apps/web/e2e/demo-flow.pw.ts` (`report -> widen -> key-box -> close`) with `axe-core` and `budget.ts`.
5. **Security Closure & Container Runtime (0.75h)** — Fill `docs/SECURITY.md` STRIDE, run Aikido scan, fix `#24` + `#25` (`verify.ts` abort cleanup, `staff.ts:265` lock order), and ship non-root `Dockerfile` + `compose.yaml` for reproducible local demos while GCP grants are pending.
