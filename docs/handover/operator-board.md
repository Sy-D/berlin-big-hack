# Operator board handover (feat/operator-board)

Work in progress. No UI code yet; this file records the verified plan. Delete it when the board PR lands.

## Facts checked against origin/main (aac5eca)

- `GET /api/ops/board` returns `{ groups: { operations, technician, guest, closed }, approvals }`. Cards are ticket rows
  (`scope`, `ownerTeam`, `assigneeId`, `waitingOn`, `status`, `priority` normal/urgent/emergency, `ackDueAt`,
  `acknowledgedAt`, `resolveDueAt`, `dueAt`, `seed`, ISO dates) plus `cases[] { caseId, ticketId, unitId, unitLabel,
  message, status }` and optional `because`. Approvals: `{ id, caseId, ticketId, kind: scope|action, unitIds, stepId,
  status, because, message }`. Parse with non-strict `z.object`; `because` optional; `message` is untrusted text.
- Guest B's report does NOT widen the ticket. It creates a pending `scope` approval ("Two units in the same building
  reported the same category within 1 minute."). The chip becomes `multi_unit` only after
  `POST /api/ops/approvals/:id/decision { decision: "approve" | "decline" }`.
- `GET /api/ops/stream`: SSE, first frame `event: board` (full snapshot), then one frame per case event named by its
  kind (`scope_widened`, `ticket_linked`, ...). Server closes after 60 s. Use `fetch` + frame parser (see
  `streamFrames` in `apps/api/src/cases.test.ts`), not EventSource: put `board` frames in the query cache, invalidate
  on any other frame, reconnect with backoff, redirect to `/sign-in` on 401/403.
- Session: `GET /auth/protected` gives `{ userId }` for a full session, 401 without session, 403 when MFA pending.
  Redirect both to `/sign-in` with `redirect({ href: "/sign-in" })` (route owned by another agent).
- Assignment: `POST /api/ops/tickets/:id/assignment { assigneeId }`; assignee must be a staff user with 2FA. No staff
  directory endpoint exists, so build "Assign to me" (userId from `/auth/protected`) + labelled TODO.
- Credit beat (demo #6, 120–140 s): no credit tool and no fresh-TOTP check on decisions. Render `kind: "action"`
  approvals generically (heater offer uses that path) and leave a labelled TODO.
- Next update time: `ackDueAt` until `acknowledgedAt` is set, then `resolveDueAt`.

## Plan

1. Spike first: Bun server on port 4191 serving `dist` with `csp` from `scripts/serve.ts` and forwarding `/api/*`,
   `/auth/*` to an in-process `createApp` (config shape as in `cases.test.ts`: fake provider, `screen: async () =>
   false`, origin = `http://localhost:4191`). Check that the Secure `__Host-sparekey` cookie round-trips in Chromium
   over http://localhost; if not, use Bun `tls` with a self-signed cert and `ignoreHTTPSErrors`.
2. Route `apps/web/src/routes/ops.tsx` (desktop board): columns by `waitingOn`, card with owner, scope chip, `because:`
   line, status, next update, priority; approvals panel (approve/decline); "Assign to me".
3. Cutaway: SVG front elevation (no WebGL, budgets) from `buildBuildingScene` with an explicit illustrative demo layout
   (3×3 floor-major, riser serves 1/4/7). Highlight linked units; show riser when scope is `multi_unit`. Only for
   `seed === "demo"`, labelled "Illustrative". Add `@spare-key/building` to web deps.
4. Shared edits (mention in PR): `scripts/budget.ts` route entry, `routeTree.gen.ts`, `__root.tsx` width opt-out for
   `/ops` + nav link.
5. E2E: separate `playwright.ops.config.ts` + server script (needs Postgres; plain `bun run test` has none). Server
   migrates (`migrateAuth`), seeds staff (`staffAuth(...).seed`) and demo (`seedDemo`), writes tokens + TOTP secret
   to an untracked 0600 file. Test: sign in via page fetch (login + TOTP) → A reports → card with chip `unit` →
   B reports → approval with because line → approve → chip `multi_unit`, approval gone → reload → same. Locate cards
   by ticket id. Stub `Math.random` (vitals route enum lacks `/ops` → 422; follow-up outside this area). Run per
   renderer; axe 0; CSP violations 0.
6. Local Postgres for e2e: `docker run -d --name spare-key-ops-e2e-pg -e POSTGRES_PASSWORD=ops-e2e
   -e POSTGRES_DB=spare_key_ops_test -p 127.0.0.1:15491:5432 postgres:17.12-alpine3.24`.
