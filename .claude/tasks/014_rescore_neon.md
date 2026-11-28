# Scorecard re-score (gemini-4-neon)

**Commit:** `origin/main` @ `a6a3d2b` (PRs #7, #9, #19–#23; open #26/#27 excluded).
**Verified gates:** `fmt:check` (0/102), `lint`+anti-slop (0/0, 60 files), `check` (0 TS errors, 6 workspaces), `bun test` w/ Postgres (193/193, 722 assertions, 11 files), `api test:built` (21/21), `audit` (0 high/crit; 1 below), `gitleaks` (0/106 commits), `semgrep` (0/352 rules), `trivy` (0 HIGH/CRIT), `tofu fmt` (clean), web `test:env`+`build`+`budget`+Playwright (8/8 on `redact` & `react-dom`), `react-doctor` (100/100).

## Scorecard

| Dimension | Wt | Base | New | Evidence / gap (`a6a3d2b`) |
| --- | --- | ---: | ---: | --- |
| **Arbio: technical complexity** | track | 1.0 | **4.5** | Playbook engine (`packages/playbook`, 143 tests), auth API (25), 4 clients (23), 202 KB GLB; no case/ticket DB, API routes, SSE, or vertical wiring. |
| **Arbio: user experience** | track | 0.5 | **1.5** | `apps/web` renders 3 fixture-unit scaffold routes (`/`, `/units`, `/units/$unitId`, 8 PW tests); no guest, operator, tech, or 3D UI. |
| **Arbio: creativity** | track | 2.0 | **4.0** | Scope-widening (`packages/playbook/src/reconcile.ts`) and Blender cutaway (`apps/web/public/models/apartment.glb`, 7 `Asset_*` meshes + 3 stills) exist, unrendered in UI. |
| **Arbio: "use it on Monday"** | track | 0.5 | **3.0** | `publish()` gate and `replay()` 60→90 min diff proven (`publish.ts`, `examples.ts`); no ops UI, no seed/real cases, `apps/api/src/index.ts:20` stubs guest access. |
| Aikido: Most Secure Build | side | 3.0 | **5.5** | Hardened GCP IaC, 0 Gitleaks/Semgrep/Trivy/audit findings, strict CSP PW tests; no Aikido scan (`docs/SECURITY.md:52` empty), STRIDE `TBD`, #25/#24 open, undeployed. |
| Vonage 2FA | side | 0.5 | **5.5** | `@vonage/verify2` SMS/WhatsApp + 4-bucket Postgres caps + key-box step-up (`apps/api/src/verify.ts`, 22 tests); `GuestAccess` stubbed, no UI, untested live, #25 abort bug open. |
| Gradium voice | side | 0.0 | **2.5** | WS STT/TTS adapter (`packages/integrations/src/gradium.ts`, 6 tests); no WS route on `main` (#27 open), no browser audio client, untested live. |
| Gemini in core path | side | 0.0 | **2.5** | Vertex `gemini-3.5-flash-lite` structured client with delimiters + URL allowlist (`packages/integrations/src/gemini.ts`, 8 tests); unwired from API/playbook turns. |
| ClickHouse | side | 0.0 | **2.0** | `case_events.sql` DDL + bounded async writer (`packages/integrations/src/clickhouse.ts`, 5 tests); no emitted events, no query API, no Europe map. |
| Tavily | side | 0.0 | **2.0** | Bounded HTTPS-only client (`packages/integrations/src/tavily.ts`, 4 tests); unwired from `lookup: web`. |
| UI / visual design | eng | 0.0 | **1.5** | `base.css` (44 lines) + `styles.ts` (25 lines); unstyled scaffold, UI lib undecided (#18), 3D stills unused. |
| Accessibility (WCAG 2.2 AA) | eng | 0.0 | **5.5** | 0 axe WCAG 2.2 AA violations across all 8 PW tests (both renderers), 44 px targets, dialog focus restore; only scaffold audited. |
| Performance (150/50/20 kB) | eng | 0.0 | **6.5** | `redact` 62–66 kB cold / 0.3–4.6 kB route / 0.37 kB CSS (`react-dom` 100–104 kB), 96 ms LCP (`renderer-comparison.md`), vitals beacons; `/api/vitals` 404s, no 3D/product routes budgeted. |
| Security (app+infra+supply) | eng | 3.0 | **6.5** | Pinned SHAs, 3-day dep age, 0 scanner findings, HIBP/TOTP/Origin/quota tests, strict CSP; no domain authz/signed guest tokens, #25/#24 open, STRIDE `TBD`, undeployed. |
| Logging & observability | eng | 2.0 | **5.5** | Wide JSON events (`apps/api/src/app.ts`, `packages/integrations/src/transport.ts`) match `observability.tf` alerts with no PII; no case/ticket/playbook events or `/api/vitals`. |
| Code quality (lint/tests) | eng | 1.0 | **8.5** | 0 fmt/lint/anti-slop/TS errors; 193 unit/int + 21 built + 16 PW tests pass; `react-doctor` 100/100. Caveat: bare `bun test` crashes without `AUTH_TEST_DATABASE_URL`. |
| Scope discipline | eng | 7.0 | **7.0** | Council cuts held (no globe/Draco, Tavily isolated), but 7 horizontal foundation PRs landed before any vertical product slice. |
| **Overall** | | **1.2** | **4.4** | Mean of 17 dimensions (74.0 / 17). Strong foundations; zero vertical product flow yet. |

## Changes for dimensions below 8

- **Arbio: technical complexity (4.5):**
  1. Add domain tables (`properties`, `units`, `reservations`, `playbooks`, `cases`, `tickets`) in `packages/db/src/schema.ts` + migration and transactional `evaluate`/`executeStep` + SSE in `apps/api/src/cases.ts` (2.0 h).
  2. Wire Gemini, ClickHouse, and labelled seed loader in `apps/api/src/cases.ts` and `apps/api/src/seed.ts` (1.0 h).
- **Arbio: user experience (1.5):**
  1. Build `apps/web/src/routes/guest.$token.tsx`, `operator.tsx`, `tech.$ticketId.tsx` with labelled replay/reset bar + E2E flow in `apps/web/e2e/demo.pw.ts` (2.5 h).
  2. Add staff login + TOTP/backup/phone MFA in `apps/web/src/routes/login.tsx` (0.75 h).
- **Arbio: creativity (4.0):**
  1. Lazy R3F/Three cutaway (`apps/web/src/components/PropertyView.tsx`) loading `/models/apartment.glb` + procedural building stack, `Building`/`Unit`/`Fault` presets, `Asset_*`/`Floor_*` tinting (1.5 h).
  2. Render `apartment_fault_bathroom.png` and `apartment_technician_entrance.png` on technician cards and as no-WebGL/reduced-motion fallbacks (0.5 h).
- **Arbio: "use it on Monday" (3.0):**
  1. Build `apps/web/src/routes/playbooks.tsx` backed by `POST /api/playbooks/:caseType/replay` and `/publish` showing the 60→90 min diff blocking publish (1.0 h).
  2. Add Layer-2 handover panel (summary, steps tried, suggested reply) and undoable link/widen controls on `operator.tsx` (0.75 h).
- **Aikido: Most Secure Build (5.5):**
  1. Run Aikido repo scan (SAST/SCA/IaC/secrets), fix confirmed issues, record results in `docs/SECURITY.md` (0.5 h).
  2. Fill `docs/SECURITY.md` STRIDE table for auth, guest links, LLM, voice WS, and ClickHouse (0.5 h).
- **Vonage 2FA (5.5):**
  1. Implement HMAC-signed reservation tokens + `GuestAccess` in `apps/api/src/guest.ts` and wire into `apps/api/src/index.ts` (0.5 h).
  2. Add SMS/WhatsApp picker + 6-digit PIN UI in `guest.$token.tsx`; fix #25 `busy=true` abort bug in `apps/api/src/verify.ts:137-160` (0.75 h).
- **Gradium voice (2.5):**
  1. Merge WS proxy `apps/api/src/voice.ts` (PR #27) using `createGradiumVoiceAdapter` (0.5 h).
  2. Add browser push-to-talk PCM16 capture + TTS playback (text fallback) in `apps/web/src/voice.ts` (1.0 h).
- **Gemini in core path (2.5):**
  1. Call `createVertexStructuredGenerator` from `apps/api/src/cases.ts` to pick `stepId` from `allowedStepIds` + `modelHazard`, with fake fallback locally (0.75 h).
  2. Add prompt-injection test in `apps/api/src/cases.test.ts` proving model output cannot escape `allowedStepIds` (0.5 h).
- **ClickHouse (2.0):**
  1. Emit `case_events` in `apps/api/src/cases.ts` on open/link/widen/step/resolve/reopen (0.5 h).
  2. Add `GET /api/metrics/cities` (ClickHouse + Postgres/seed fallback) and SVG Europe dot map in `apps/web/src/components/EuropeMap.tsx` (0.75 h).
- **Tavily (2.0):**
  1. Wire `createTavilyWebLookup` to `lookup: web` in `apps/api/src/cases.ts` only after core demo passes; else keep cut (0.5 h).
- **UI / visual design (1.5):**
  1. Close #18 with StyleX tokens (`apps/web/src/tokens.stylex.ts`) + React Aria primitives for status chips, split operator board, and mobile guest/tech cards (1.5 h).
- **Accessibility (5.5):**
  1. Run `@axe-core/playwright` (`wcag22aa`) on all new routes in `apps/web/e2e/demo.pw.ts`, checking keyboard nav, SSE `aria-live`, and text/still fallbacks (0.75 h).
- **Performance (6.5):**
  1. Add `POST /api/vitals` in `apps/api/src/app.ts` and register new routes + lazy 3D chunk check in `apps/web/scripts/budget.ts` (0.75 h).
- **Security (6.5):**
  1. Fix #25 (`verify.ts` abort release, `staff.ts:265` lock before scrypt, `seed.ts` post-commit write, logout test, built smoke test) and #24 trusted IP header (1.0 h).
  2. Add cross-reservation IDOR tests in `apps/api/src/cases.test.ts` (0.5 h).
- **Logging & observability (5.5):**
  1. Emit wide events (`case_id`, `ticket_id`, `playbook_step`, `event`, `duration_ms`, no PII/transcripts) in `cases.ts` and `voice.ts` with a no-PII test (0.5 h).
- **Scope discipline (7.0):**
  1. Freeze tooling/extra foundations (#17, Tavily, extra Blender variants) until one seeded flat+3D E2E round trip lands on `main` (0 h).

## Top 5 highest-leverage changes for the next 6 hours

Constraints: Arbio mock data unavailable (use clearly-labelled seed data); GCP deploy blocked on organiser permissions.

1. **Domain DB + Case/Ticket/Playbook API + SSE + Gemini/ClickHouse wiring** (`packages/db/src/schema.ts`, `apps/api/src/cases.ts`, `guest.ts`, `index.ts`, **2.5 h**): Single biggest unlock — wires playbook turns, Vertex Gemini step choice, ClickHouse events, signed guest tokens (`GuestAccess` for Vonage), wide events, and `/api/vitals`.
2. **Guest, Operator, Technician & Playbook Replay UI + labelled seed controls + E2E test** (`apps/web/src/routes/guest.$token.tsx`, `operator.tsx`, `tech.$ticketId.tsx`, `playbooks.tsx`, `login.tsx`, `e2e/demo.pw.ts`, **2.5 h**): Delivers the clickable, axe-clean 3-minute Arbio demo with labelled seed data and a Guest-B replay trigger.
3. **Lazy 3D Apartment/Building Cutaway + PNG stills + SVG Europe dot map** (`apps/web/src/components/PropertyView.tsx`, `EuropeMap.tsx`, `scripts/budget.ts`, **1.5 h**): Renders the 202 KB `apartment.glb`, stills, and ClickHouse city counts under the 150/50/20 kB budgets with accessible fallback.
4. **Land Gradium voice WS proxy + browser push-to-talk loop** (`apps/api/src/voice.ts`, `apps/web/src/voice.ts`, **1.0 h**): Merges #27 and wires browser PCM16 voice (text fallback) to `/api/cases/:id/turn` for the opening demo beat.
5. **Aikido repo scan + completed STRIDE + #25/#24 auth fixes** (`docs/SECURITY.md`, `apps/api/src/verify.ts`, `staff.ts`, `seed.ts`, **1.0 h**): Unblocked by GCP permissions — produces real Aikido evidence, closes known auth defects, and lifts Aikido and Security toward 8.0+.
