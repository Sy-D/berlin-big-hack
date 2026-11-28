# Scorecard re-score (#10), opus-5.5, 2026-11-28

Scope: `origin/main` @ `a6a3d2b` (PRs #7, #9, #19–#23). Open PRs #26 and #27 are not scored. Overall uses the baseline formula: the plain mean of all 17 rows (baseline 20.5 / 17 = 1.2).

## Evidence collected (my runs)

| Gate | Result |
|---|---|
| `bun run fmt:check` / `lint` / `check` | clean / exit 0 (0 errors, 0 warnings, anti-slop included) / 6 packages exit 0 |
| `bun test` (with a local `_test` Postgres) | **193 pass, 0 fail**, 722 expects, 11 files (matches CI run 46160971064) |
| `bun test` on a clean checkout without `AUTH_TEST_DATABASE_URL` | **172 pass, 1 fail, 1 unhandled ZodError** in `apps/api/src/auth.test.ts:11` |
| API built bundle `test:built` | 21 pass |
| `bun run audit` / gitleaks / semgrep (3 packs) / trivy HIGH,CRIT | 0 / 0 leaks / exit 0 / exit 0 |
| Web, `redact` | build ok; cold JS 61.9–66.2 kB of 150; route JS ≤4.6 kB of 50; CSS 0.4 kB of 20; Playwright 8/8 |
| Web, `react-dom` | cold JS 99.6–103.8 kB of 150; Playwright 8/8 |
| `bun run measure` (local Chromium) | LCP median 116 ms (redact), 200 ms (react-dom); input p75 10–13 ms |

Main finding: **nothing imports `@spare-key/playbook` or `@spare-key/integrations`** (grep over `apps/`). The API has auth routes only (`apps/api/src/app.ts:130-270`). In production `guest.resolve` returns `null` and `keyBox` throws (`apps/api/src/index.ts:19-24`). The web app shows fixture units and a note preview. `apartment.glb` and the stills are not referenced from `apps/web/src`. No re-score trigger in #10 has fired. There is no flat round trip.

## Scores

| Dimension | Base | Now | Evidence |
|---|---|---|---|
| Arbio: technical complexity | 1.0 | **3.5** | `packages/playbook` engine: 23 tests, among them widen-after-approval, multi-unit linking, timers, hazards, publish/replay. Not wired. No case/ticket tables, no SSE. |
| Arbio: user experience | 0.5 | **1.0** | No guest, operator or technician screen. Scaffold `routes/units.*` only. |
| Arbio: creativity | 2.0 | **3.5** | Scope widening and "playbook as tests" exist in code (`engine.test.ts:574`, `:40`). Cutaway stills exist but are not shown. |
| Arbio: "use it on Monday" | 0.5 | **2.0** | The publish gate refuses a 60→90 min change that alters outcomes (`engine.test.ts:40`). Fail-safe hazard routing. No ops screen, no data import. |
| Aikido: Most Secure Build | 3.0 | **4.5** | Every gate is 0, each with a recorded negative control (`docs/SECURITY.md`). No Aikido scan. The STRIDE table is all `TBD`. Nothing deployed. |
| Vonage 2FA | 0.5 | **4.5** | Real `Verify2` client (`verify.ts:13`). Staff TOTP + phone MFA. Guest step-up has caps and locks. 10+ Postgres attack tests. The guest path is stubbed in production. No UI. No live send seen. |
| Gradium voice | 0 | **1.5** | Client + 6 fake-socket tests. The route is in open PR #27. |
| Gemini in core path | 0 | **1.5** | Vertex client with a closed step enum + 8 tests. Not in any path. |
| ClickHouse | 0 | **1.5** | Bounded-queue client + `case_events.sql` + 5 tests. Nothing writes events. |
| Tavily | 0 | **1.0** | Client + 4 tests. Not wired. #1 marked it "first to cut". |
| UI / visual design | 0 | **1.5** | Unstyled scaffold. Good isometric stills (`public/models/*.png`) are not used. |
| Accessibility | 0 | **3.0** | axe WCAG 2.2 AA = 0 on 3 placeholder pages, with a negative control. No product UI to test. |
| Performance | 0 | **5.0** | Budgets enforced in CI with negative controls. Measured numbers above. Scaffold only. The 200 kB GLB is not loaded yet. |
| Security | 3.0 | **5.0** | `__Host-` strict cookie, Origin check, 4 kB body limit, IP/account/destination/global SMS caps, CSP from the Caddyfile tested in Playwright, IaC Trivy 0. STRIDE `TBD`. |
| Logging & observability | 2.0 | **4.0** | One wide event per API request with `event` names (`app.ts:86-112`), asserted in `auth.test.ts:382`. Integration events carry no PII. No case/ticket ids, because no case routes exist. |
| Code quality | 1.0 | **6.0** | Lint/anti-slop/types 0. 193 + 21 + 16 tests check behaviour. A clean-checkout `bun test` fails (see above). |
| Scope discipline | 7.0 | **4.0** | Four integration clients, the Tavily client ("first to cut") and a 3D asset landed before the domain model. #13 (domain model) is still `blocked`. No round trip. |
| **Overall (mean)** | 1.2 | **3.1** | Strong foundations. The product loop does not exist yet. |

## Changes (referenced below)

| ID | Change | Files | h |
|---|---|---|---|
| C1 | Domain model and case API. Add tables `units, reservations, cases, tickets, ticket_links, case_events, playbook_versions` + migration. Add `POST /guest/cases`, `POST /guest/cases/:id/messages` and `POST /ops/tickets/:id/decision`. These call `evaluate`/`executeStep` and apply effects in one transaction, with an idempotency key `(caseId,eventId)`. Seed from `packages/playbook/src/examples.ts`, labelled "SEED DATA". Implement `guest.resolve`/`keyBox` against the reservation table (signed token). | `packages/db/src/schema.ts`, `apps/api/src/cases.ts`, `apps/api/src/index.ts`, `apps/api/src/seed.ts` | 4 |
| C2 | Operator board + guest page. `GET /ops/stream` SSE. Ticket card with owner, `unit→multi_unit` scope chip and "because" line. One-click approve-widen. Guest status page `/g/$token`. A Playwright e2e performs the round trip: A reports → ticket, B reports → widen approved → chip `multi_unit`, both guests get a private line. | `apps/web/src/routes/board.tsx`, `g.$token.tsx`, `apps/web/e2e/round-trip.pw.ts` | 4 |
| C3 | Gemini chooses the step. Build the schema from `evaluate().allowedStepIds` and pass it to `createVertexStructuredGenerator`. On timeout or rejection, fall back to operator handover, and log `model.choice` with the outcome. This needs ADC to any Vertex-enabled project, not the blocked deploy. | `apps/api/src/cases.ts` | 1.5 |
| C4 | Cutaway on the board. Show `apartment_fault_bathroom.png` with CSS hotspot overlays that glow per affected unit on widen. GLB viewer later, as a lazy route with its own budget. | `apps/web/src/routes/board.tsx`, `scripts/budget.ts` | 1 |
| C5 | Security record. Fill STRIDE with the real boundaries: guest link, key-box release, staff MFA, model output, SMS pumping, edge IP header (#24). Run an Aikido scan and fill the findings table. | `docs/SECURITY.md` | 1.5 |
| C6 | Voice. Review and merge #27. Add a push-to-talk button on the guest page. The STT transcript becomes a case message. | `apps/web/src/routes/g.$token.tsx` | 2 |
| C7 | ClickHouse. Enqueue one metadata row per applied effect batch. Add a tile "open cases by building" on the board. | `apps/api/src/cases.ts`, `board.tsx` | 1.5 |
| C8 | Test DX. Without `AUTH_TEST_DATABASE_URL`, make `auth.test.ts` skip with one loud line, and have CI assert that the variable is set, so CI cannot skip silently. Add a `test:db` script that runs `createdb spare_key_test`. Add one README line. | `apps/api/src/auth.test.ts`, `package.json`, `README.md` | 0.5 |
| C9 | Local demo path. Add a `docker compose` file with Postgres + API + web, a seeded reset button, and a recorded Playwright fallback video, because the GCP deploy is blocked. | `compose.yaml`, `scripts/demo-reset.ts` | 1.5 |

## Top 1–3 changes per dimension below 8

| Dimension | Changes |
|---|---|
| Technical complexity | C1, C3, C2 (SSE) |
| User experience | C2, C4, C6 |
| Creativity | C2 (widen visible), C4, C1 (replay endpoint over seed cases, +1 h) |
| Use it on Monday | C1, C2, a playbook threshold editor that calls `publish`/`replay` (+1.5 h) |
| Aikido | C5, C1 (guest path real and tested), C9 |
| Vonage | C1 (`guest.resolve` real), C2 (step-up UI for the key box), one recorded live send |
| Gradium | C6 |
| Gemini | C3 |
| ClickHouse | C7 |
| Tavily | Keep it cut. Wire it only as a `lookup: web` step after C3 (1 h) |
| UI / visual | C2 with a small token set in `styles.ts`, C4 |
| Accessibility | Run the axe check on the board and guest pages in C2. Add keyboard-only operation of approve-widen (0.5 h) |
| Performance | Budget the board route. Lazy-load the GLB (C4). Run `measure` on the board |
| Security | C5, C1 (zod at every new boundary, a test for token replay against the guest link) |
| Logging | C1: add `case_id`, `ticket_id`, `playbook_step` and `playbook_version` to the wide event |
| Code quality | C8, e2e for the round trip (C2) |
| Scope discipline | Freeze new clients until C1+C2 are green. Close or defer Tavily |

## Five highest-leverage changes, next 6 hours

The ranking counts how many rows each change lifts per hour. C1 and C2 can run in parallel once the API contract (route + zod schemas) is agreed in the first 30 minutes.

1. **C1, domain model + case API on seed data (4 h).** It lifts technical complexity, Monday, Vonage, security, logging and scope, and it unblocks every other change.
2. **C2, board + guest page + SSE + round-trip e2e (4 h, parallel lane).** It is the first flat round trip and a #10 re-score trigger. It lifts UX, UI, creativity, accessibility and code quality.
3. **C3, Gemini chooses the step (1.5 h).** It moves a side challenge from 1.5 to about 6, and it shows the "model chooses, engine acts" story.
4. **C4, cutaway stills with scope glow (1 h).** This is the demo wow beat (65–95 s in #6), built from assets that already exist.
5. **C5 + C8, STRIDE, Aikido scan, test DX (2 h).** This is the cheapest path for the Aikido row and fixes the one red local gate. C9 (local demo + recorded fallback) comes next, before the dry run.

Likely after these five: Arbio rows about 5–6, Gemini about 6, Aikido about 6, overall about 4.5–5.

## Not verified

- Live calls to Vonage, Vertex, Gradium, ClickHouse and Tavily. All tests use fakes or a local timeout.
- Aikido: no scan exists.
- Real-device vitals: `measure` ran in local headless Chromium only.
- GCP deploy.
