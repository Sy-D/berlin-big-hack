# 002 Council — opus-5.5 — Arbio track "From Guest Problem to Fixed"

## 1. Layer choice

**Spine = Layer 3 (playbook + self-updating tickets). Layers 1 and 2 are thin front-ends on the same engine.**
L1 or L2 alone is the chatbot demo every team will show. The track's hard part (knowledge in heads, tickets that
change) is L3. "Monday" judges want a tool they can run.

**3-minute demo**

| t | Beat |
|---|---|
| 0:00 | Guest A (unit 4, voice): "No hot water." Agent asks one question, gives reset steps, reset fails → maintenance ticket, one sentence with ETA to the guest. |
| 0:40 | Ops board: ticket appears live with owner, scope `unit`, SLA, "because" citing the rule. |
| 1:00 | Guest B (unit 7, same building, chat): same symptom. **Wow** (§2). |
| 1:40 | Cleaner reports a ceiling stain under unit 7 → linked leak ticket, incident priority rises. |
| 2:00 | Guest A checks out early → A's child ticket closes; unit work stays open, deadline = next check-in. |
| 2:20 | Human takes over guest B: copilot checklist + drafted reply; compensation needs Vonage step-up. |
| 2:45 | Replay suite: playbook v3 vs v2 over all example cases, with the outcome diff. |

## 2. Core concept

A guest reports a problem by voice or chat. An agent resolves it from an explicit, versioned playbook, or turns it
into tickets with one owner that rewrite themselves as events arrive, each change with a plain "because". Ops staff
teach the playbook in their own words, and each change is replayed against real cases before it goes live.

**The one wow:** guest B's message does not create a second ticket. The board animates guest A's unit ticket into a
building incident with two child tickets, one per reservation, and re-prioritises it. Each guest gets one short
update ("Our technician is checking the building's hot water. Next update by 15:30."). The "because" line reads:
`2 hot-water cases, same building, 40 min → rule hw.shared_supply`.
If the mock data has no building link, the fallback is the same address string, or a unit group that ops creates
with one click. Then the wow becomes "suggested merge, one-click accept".

## 3. Playbook / ontology

**Principle: the LLM selects and fills. It never invents.** Postgres stores the playbook as versioned rows
(editable JSON with zod validation).

| Entity | Fields (sketch) |
|---|---|
| `case_type` | `id` (`hot_water`, `lockout`, `wifi`, `dirty_on_arrival`, `noise`, `leak`, `unknown`), `signals` (example phrases), `required_slots` (`since_when`, `whole_unit?`, `photo?`), `severity_rules`, `default_scope` |
| `step` | `id`, `kind` ∈ closed registry {`ask_guest`, `send_instructions`, `lookup_unit_fact`, `web_lookup`, `create_ticket`, `update_ticket`, `wait_for`, `notify_team`, `handoff_human`, `close`}, `params`, `next` (guarded edges: `on_success`, `on_fail`, `on_timeout`) |
| `team` | `cleaning`, `maintenance`, `local_team`, `guest_ops`; queue, hours, region |
| `escalation` | predicates: `safety_keyword` (gas, smoke, flood) → immediate human + emergency script; `elapsed > X`; `repeat_case_same_unit`; `cost_needed`; `guest_vulnerable`; `confidence < 0.7` |
| `guest_message` | template id, tone, `disclosure` (`status_only` / `eta` / `action_needed`), languages. The LLM may only paraphrase slot values. |
| `scope_rule` | `reservation` (dirty on arrival), `unit` (broken appliance), `group` (shared supply, building access); grouping key = building id / address / manual group |

**Agent loop per turn:** Gemini returns zod `{case_type | "unknown", confidence, slots, next_step_id}`.
`next_step_id` is an enum built from the current node's allowed edges, so an invented step fails validation. A
deterministic engine executes it. `unknown` or low confidence → `handoff_human`. All rules above are seeds; mentors
overwrite them on day one.

**Testable:** each example case becomes a fixture: transcript → expected `{case_type, tickets[{team, scope}],
escalated?, guest_disclosure}`. `bun test` replays all fixtures per playbook version. The editor shows the
outcome diff ("v3 changes 3 of 24 cases").

**Mentor knowledge in fast:** 30-minute "teach mode" per mentor. They talk through a case (Gradium or typing),
Gemini drafts a playbook diff as a rule card, the replay runs, the mentor approves. Target: 10 case types on day one.

## 4. Ticket model

- **Scope:** `{kind: reservation | unit | group, refs[]}`. A `group` ticket is the parent incident. Each affected
  reservation gets a guest-facing child. The work lives on the parent, the guest messages on the children.
- **Ownership:** exactly one `owner` (person or team queue) at all times; handoff is an explicit event.
- **State machine:** `new → assigned → accepted → in_progress → blocked(guest | access | parts) → resolved →
  confirmed → closed`; `reopened → assigned`. `resolved` only on a team report; `confirmed` = guest's yes or 24 h.
- **Event-sourced:** append-only `ticket_events` holds every change. Reactors run on each event:

| Event | Reaction |
|---|---|
| New guest message | Classify. Attach to the open ticket of the same unit and case family, else create one. |
| Field report (cleaner / local team) | Update the state, or spawn a linked ticket. Raise priority if severity rises. |
| Reservation change | Recompute the SLA (next check-in), close or move guest-facing children, re-target messages. |
| Similar case in group | Run the detector (§5). Auto-merge if same unit + same case type. Suggest a cross-unit promotion, or auto-promote under an explicit rule. |

- **Dedup:** deterministic key (`unit | group`, case family, window) finds candidates; Gemini confirms. Never
  merges across case families alone.

## 5. Architecture on 001

```
Guest voice/chat ─► Gradium (STT/TTS) ─► API turn handler ─► Gemini (zod) ─► Playbook engine ─► Postgres (tickets, events)
                                                                │                                  │
                                                     Tavily (untrusted)            ClickHouse (event stream, detector, board stats)
Ops SPA ◄── SSE ── API          Vonage Verify: guest identity before door codes; staff step-up
```

| Sponsor | Fit | Core-path role |
|---|---|---|
| Gemini | strong | Classification, slots, step choice, paraphrase, leak-photo severity. |
| Gradium | strong | Guest phone line (L1) and live transcript for the copilot (L2). Ephemeral tokens = R1 check. Chat is the fallback for the same engine. |
| Vonage | strong | **Lockout case:** verify the reservation's phone before releasing the door code; staff step-up for compensation. 2FA becomes product. |
| ClickHouse | medium | All events stream in. Incident detector = windowed query ("≥2 same family, same group, 60 min") + board stats. Honest: at 24 cases Postgres would do; it earns its place only with a seeded year of synthetic events over all units and a "past cases at this unit" panel. |
| Tavily | medium | Utility-outage lookup for the address (outage → no technician, different guest message); appliance manuals for the copilot. Untrusted, cited. First to drop. |

**What the AI may do alone, and what needs a human**

| AI alone | Human (or Vonage-verified) |
|---|---|
| Answer from unit data (Wi-Fi, check-out, appliances) | Compensation, refund, relocation |
| Playbook troubleshooting steps | Door code release (guest Vonage verify) |
| Create, update, assign tickets per rule | Cross-family merges, group promotion without a rule |
| Templated status to the guest | Any free-text promise outside a template |
| Exact-duplicate merge | Safety cases: AI gives the emergency script, then pages a human at once |

**Disagreements with 001**

| 001 item | Change | Why |
|---|---|---|
| B5 phone replacement, B7 recovery, B8 password change, HIBP | Cut to "known gaps" | A day of work no judge sees. Keep B1–B4, B6, B9. |
| No guest identity | Add guest Verify (no account) | It puts Vonage in the core path. |
| No realtime push | Add SSE `/api/stream` (same origin, `connect-src 'self'`) | The board must move live. Without push, no wow. |
| ClickHouse = `security_events` only | Product event stream first, security events second | That is the sponsor's judging lens. |
| Redact default + dual-renderer Playwright | React DOM default, Redact non-blocking | Renderer risk in a UX-judged demo; budgets as warnings. |
| W4 "setup only" | Gemini + engine are the core work | Build the replay suite before any UI polish. |

## 6. UX

1. **Guest view** (mobile, voice-first): mic button, transcript, pinned status card with three states ("We're on
   it · Technician by 15:30 · Fixed?"). No team names, no ticket ids.
2. **Ops board:** columns by owner; cards show scope chip, SLA ring, owner avatar. A changed card pulses and its
   "because" line updates. Group incidents nest children. Keys `j/k`, `a`, `m`. Timeline drawer per ticket.
3. **Takeover / copilot:** live transcript left; right: case type, ticked playbook checklist, drafted reply (Enter
   sends, Tab edits), sourced lookups. Teach mode reuses this layout.

What makes it great: every automated change explains itself in one line, no ticket is ever ownerless, and the guest
hears less, not more.

## 7. Risks and cuts

| Risk | Mitigation |
|---|---|
| Unseen cases break the seed ontology | Hour 1: map cases to the schema with mentors; `unknown` → human always works. |
| Voice fails on venue Wi-Fi | Chat runs on the same engine. Record a backup video. |
| LLM nondeterminism live | Demo driver script, temperature 0, replay suite green before the demo. |
| Foundation eats the track | Time-box the 001 trimmed scope to day one. |

**Real:** playbook engine, Gemini loop, ticket events + reactors, merge/promotion, SSE board, replay suite, guest
Verify, ClickHouse detector. **Fake:** cleaner app (one form), reservation changes (admin button emits the event),
team dispatch (team inbox screen). **Cut:** languages beyond EN/DE, analytics pages, graph editor for playbooks.

## 8. Questions for the mentors (day one)

1. What are the top 10 case types by volume, and which do you already solve without a person?
2. For each team: how does work reach them today, and what must a ticket contain so they never call back?
3. What are your hard escalation rules (safety, night, cost, guest type), and who approves compensation?
4. How do you decide that a problem is the unit, the building, or several units? Which field in the data links
   units (building id, address, shared assets)?
5. What most often changes while a ticket is open (check-out, next arrival, more damage found), and what should
   happen to the ticket then?
6. What does "done" mean: who confirms, and does the guest need to?
7. What must a guest never be told? How do you verify a guest before you give out a door code?
8. Where do ops and field teams live today (chat tools, phone, languages), so that "Monday" fits into it?
