# 002 Council Report (`neon`) — Arbio "From Guest Problem to Fixed"

## 1. Layer Choice & 3-Minute Demo

**Bet: Layer 1 (Voice/Chat) + Layer 3 (Living Ticketing & Playbooks) as the spine, with Layer 2 (Live Copilot Drawer) embedded inside Layer 3.**

Why: Layer 1 alone is another chatbot (fails "use it on Monday" for physical apartment issues). Three standalone apps ruin UX polish in ~48h. Modeling all three as **views over one Playbook-Driven State Machine** delivers the full Arbio arc with zero duplicated logic.

| Demo Beat | Surface | What Judges See | Sponsors in Core Path |
|---|---|---|---|
| **0:00–0:45** | Layer 1 (Guest Mobile) | Guest calls via live voice: locked out of Apt 4B & needs Wi-Fi. AI verifies via OTP to reservation phone, issues backup PIN + Wi-Fi, closes autonomously. | **Gradium**, **Vonage** (guest step-up), **Gemini** |
| **0:45–1:40** | Layer 1 → Layer 3 + 2 | Guest adds *"Bosch boiler shows F22 and leaks."* Playbook looks up F22, asks 1 diagnostic Q, detects leak → escalates. Creates **Unit** Maintenance ticket + **Reservation** Care link. Ops Console lights up with Layer 2 Copilot: 3-bullet brief, cited fix, drafted guest reply (internal notes hidden), 1-click approve dispatch. | **Tavily** (boiler F22), **Gemini** |
| **1:40–2:25** | Layer 3 (Living Tickets) | Live events fire: (1) Apt 4A texts *"no hot water"* → auto-merges into **Building Incident** (1 plumber dispatch, privacy-safe dual-guest ETA); (2) 17:00 check-in arrives → auto-bumps to `P1` + chains blocked **Cleaning** subtask. | **Neon Postgres**, **SSE** |
| **2:25–3:00** | Playbook Studio + Pulse | Speak/type a mentor rule in plain English → compiles to Playbook DSL diff + dry-run tests. Flash live deflection/fault strip + green security gate. | **Gemini**, **ClickHouse**, **Aikido** |

---

## 2. Core Concept

**In 3 sentences:**
**Arbio Resolve** turns unstructured guest voice and chat reports into deterministic, playbook-governed resolutions that either fix simple problems autonomously or orchestrate living, self-updating tickets across cleaning, maintenance, and local teams. Operational knowledge trapped in staff heads becomes versioned, testable playbooks that ops leads author in plain English and dry-run against real cases before publishing. Every ticket enforces explicit scope (reservation, unit, or building), unambiguous ownership, and curated guest updates so guests stay informed without seeing internal chaos.

**The one "wow" moment:**
While an operator views Apt 4B's leaking boiler, Apt 4A texts *"no hot water"*—live on screen, both tickets fold into one **Building Parent Incident**, vendor dispatch deduplicates, an incoming 17:00 check-in spawns a dependent cleaning task, and both guests get calm, privacy-safe ETAs without leaking each other's stay.

---

## 3. Playbook / Ontology (Anti-Hallucination)

Never feed prose SOPs to an LLM and pray. Store playbooks as **versioned, Zod-validated decision graphs** in Postgres run by a deterministic engine. Gemini only: (a) classifies `case_type` + extracts typed slots, (b) phrases guest text under a strict comm policy, and (c) proposes ticket mutations validated by code.

| Primitive | Key Fields | Purpose |
|---|---|---|
| `Playbook` | `id, version, status (draft\|active), case_type, default_scope, default_team, sla_mins` | Versioned rule per class (`lockout`, `wifi`, `heating_hot_water`, `cleanliness`, `appliance`, `noise`). |
| `Triggers` | `categories[], unit_predicates (has_boiler), checkin_window_hrs` | Deterministic match against unit/reservation data. |
| `RequiredFacts` | `[{ key, type, prompt_hint, max_asks }]` | Typed slots gathered before routing (max 2 Qs/turn). |
| `Steps[]` | `id, kind (lookup_db\|verify_guest\|web_lookup\|auto_action\|ticket_op\|escalate), autonomy (auto\|human_approve), condition` | Ordered graph; `verify_guest` requires Vonage OTP before PIN disclosure. |
| `Escalation` | `conditions (safety, water_leak, refund>0, angry, turns>=4), target_team, priority` | Code-enforced handoff; overrides AI optimism. |
| `GuestCommPolicy` | `notify_milestones[], tone, forbidden_topics[] (other_guests, vendor_cost, unapproved_refunds)` | Throttles noise; blocks internal leakage. |
| `TestCases[]` | `[{ mock_input, expected_scope, expected_team, expected_autonomy }]` | Regression suite run before publish. |

**Fast on-site mentor capture (30 min → 12 real playbooks):**
A **"Mentor Brain-Dump"** drawer lets mentors speak (Gradium) or paste a case + *"what I do on Monday."* Gemini compiles a draft Playbook + 3 edge-case tests; mentors edit visual step cards (no raw JSON), verify green dry-runs, and click **Publish**.

---

## 4. Living Ticket Model

| Scope | Anchored To | Examples | Dedup / Merge Rule |
|---|---|---|---|
| `reservation` | `reservation_id` | Late check-in, crib, noise, refund | 1 open ticket per `(reservation_id, case_type)`; new messages append. |
| `unit` | `unit_id` | Broken radiator, dirty bath, lock battery | Match open `(unit_id, case_type)` <72h → **attach** new guest thread; isolate per-guest visibility. |
| `multi_unit` | `building_id` | Hot-water/Wi-Fi/main-door outage | `>=2` units in same `building_id` open infra tickets <2h → auto-link `multi_unit` parent, 1 vendor job, sanitized fan-out ETAs. |

- **Zero-Orphan Ownership:** Every open ticket requires `owner_team` (`ops_desk | cleaning | maintenance | local_field`), optional `owner_user_id`, and `handoff_status` (`queued | claimed | waiting_guest | waiting_vendor`). Dependencies use `blocks_ticket_id` (`Maintenance` → blocks `Cleaning` → blocks `Check-in`).
- **State Machine:** `triage → auto_resolving → resolved` (Layer 1) **or** `triage/auto_resolving → open → in_progress ↔ (waiting_guest | waiting_team) → verified → resolved → closed` (reopenable <24h), plus terminal `merged`.
- **Self-Updating (`TicketReconciler`):** Every event (`guest_message`, `voice_turn`, `team_update`, `reservation_changed`, `sibling_unit_opened`) appends to `ticket_events` (Postgres + ClickHouse). Deterministic rules run first, then a Zod-validated Gemini `TicketMutationPlan`:
  - *New symptom* (*"leaking on floor"*): bumps `P2 → P1`, shifts owner to `local_field`, no duplicate.
  - *Team update* (*"needs specialist"*): hands off `cleaning → maintenance`; holds guest ping until ETA exists.
  - *Reservation change* (17:00 check-in): tightens `due_at`, bumps priority if `due_at > next_checkin_at`, spawns cleaning verification subtask.

---

## 5. Architecture on the 001 Foundation

| Tech | Core Path Role | Honest Caveat |
|---|---|---|
| **Gemini** | Slot extraction, Playbook-bounded agent, Copilot drafts, `TicketMutationPlan`, Mentor→Playbook compiler. | Never invents SOP steps or runs unguarded writes. |
| **Gradium** | Live voice front door (Layer 1) + Mentor Brain-Dump dictation. | Proxy WS via Hono if Gradium lacks ephemeral tokens (R1). |
| **Vonage Verify** | (1) Ops 2FA (001); (2) **Guest step-up OTP** to reservation phone before door-code disclosure. | Stops lockout social engineering; needs compact OTP UI. |
| **Tavily** | Conditional *only* for appliance error manuals (`Bosch F22`) and local 24h emergency vendor/outage checks. | **Never run on every ticket.** Fence in `<untrusted_search_result>` (001). |
| **ClickHouse** | Real-time **Ops Pulse & Audit** (`ticket_events`, `ai_decisions`, `security_events`): deflection %, SLA heat, recurring faults. | Ticket state & dedup stay in **Neon Postgres**. ClickHouse is fail-open analytics/audit only. |
| **Aikido / 001** | CI gates, DAST, CSP, guest/ops auth isolation, prompt-injection fences. | Directly backs PII + door-code trust. |

### Amendments to `001_SECURE_FOUNDATION.md`
1. **Split Auth Realms (Disagree with 001 `C3`):** Guests won't create 15-char passwords + ops 2FA to report a broken heater. Keep 001 auth for `/api/ops/*`. Add `/api/guest/*` with signed reservation capability tokens (magic link/QR, 30m TTL, max 1 Gradium WS) + **Vonage OTP step-up** for door codes.
2. **Add SSE Stream (`GET /api/ops/stream`):** Layer 2/3 must update live. Same-origin Hono SSE reuses `__Host-sid` with zero extra infra or CSP changes.
3. **Audio CSP:** Serve Gradium `AudioWorklet` from `'self'` (no `blob:` script); add `media-src 'self' blob:` if playback requires it.
4. **Tighten Redact Kill-Switch:** UX is 50% of judging. If Redact 0.3.1 or StyleX stalls audio, animations, or Playbook UI >1h (vs 001's 2h), default to `react-dom` immediately.
5. **Pull Schema & 2FA UI Forward:** Ship Arbio domain tables in `W3a` (one migration) and minimal Vonage OTP UI in `W2`.
6. **ClickHouse Read User:** Add a scoped read-only user for `/api/ops/pulse` (still fail-open).

### Agent Loop & Guardrails
`Event → Load Unit/Reservation/Tickets → Match Playbook → Deterministic Rules → Gemini Proposal (Zod) → Policy Gate → Commit Postgres + Emit SSE + Sink ClickHouse.`

| Action | AI Alone | Needs Human Approval |
|---|---|---|
| Wi-Fi, check-in info, appliance tips, diagnostic Qs | Yes | — |
| Backup door PIN / lock reset | After **Vonage OTP** | OTP failure / mismatch |
| Create/update/merge ticket, bump priority, assign team | Yes (per Playbook) | Reopen closed / delete |
| Guest milestone update (`dispatched`, `ETA`, `resolved`) | From Playbook template | Free-form / sensitive apology |
| Refunds, relocation, vendor spend (`>€0`) | **Never** | Always (1-click in Copilot) |

---

## 6. UX — The 3 Screens That Matter

1. **Guest Front Door (Mobile-first):** Calm hospitality palette. Unit header (*Berlin Mitte · Apt 4B*), tactile **Voice Orb** (Gradium audio + transcript) + quick issue chips, slide-up **Vonage OTP sheet** for access codes, and a quiet **Status Card** updating only on real milestones.
2. **Ops Command Center (3-Pane Living Desk — Layer 3 + 2):**
   - *Left Queue:* Urgency-sorted; bold **Scope pills** (`BUILDING`/`UNIT`/`STAY`), **Owner Team**, SLA timer, red **Check-in Collision** pill (*"Check-in 2h"*).
   - *Center Spine:* Guest turns, muted internal notes, highlighted **Auto-Mutation cards** (*"Merged Apt 4A+4B"*), and visual **Handoff Chain** (`Maintenance [Active] → Cleaning [Blocked]`).
   - *Right Copilot Drawer:* Live transcript, 1-click drafted guest reply with **"Internal details hidden"** badge, unit + cited Tavily cards, guardrailed **Approve** buttons.
3. **Playbook Studio & Ops Pulse:** Visual card flow (`Trigger → Facts → Steps → Escalation → Guest Comms`), **"Record Mentor Rule"** + **Replay Test Table**, topped by a compact ClickHouse 3-metric pulse strip.

---

## 7. Risks, Cuts & Real vs. Faked

| Risk | Mitigation |
|---|---|
| **001 ceremony eats Day 1–2** | Fold Arbio schema into `W3a`; cut Redact fast; stay on 1 Fly container. |
| **Gradium Wi-Fi flakiness** | Instant fallback to text chat + Push-to-Talk on the same Playbook loop. |
| **LLM hallucinates / leaks notes** | Deterministic Playbook runner + Zod outputs + hard `internal_note` vs `guest_message` split. |

- **Build Real:** Playbook DSL & runner, Living Ticket state machine + multi-unit merge, Gradium voice/chat, Vonage Verify (ops + guest OTP), Tavily appliance lookup, ClickHouse pulse + audit, SSE live console, Mentor→Playbook compiler.
- **Simulate Cleanly:** Smart-lock/PMS writes (over Arbio mock data), cleaner/tech replies (clean **Team Simulator** panel for demo), refund payouts (logged approval).
- **Cut:** Native apps, translation UI (Gemini replies in guest language), complex RBAC, WhatsApp/email connectors, heavy BI dashboards.

---

## 8. Day-One Questions for Arbio Mentors (Max 8)

1. Which **top 5 issues** should be 100% self-served, and which **top 5** *always* need human/team action?
2. What exact **teams and handoff chains** exist (Ops → Maintenance → Cleaning → Local Field), and where do tickets stall?
3. What **hard guardrails** must AI never cross alone (refunds, relocations, door-code resets, late checkouts, vendor spend)?
4. Which **signals** separate a shared unit/building root cause from unrelated guest reports?
5. What **internal details must never reach guests**, and which milestones warrant proactive updates?
6. How do **same-day check-in/out changes** shift priority or team sequencing?
7. What **unit/appliance fields** exist in the mock data (locks, boilers, building IDs, Wi-Fi)?
8. Can a mentor walk through **2 messy real cases** so we compile our first Playbooks live?
