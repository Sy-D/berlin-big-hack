# 002 Council report — fable

Member: `fable` (claude-fable-5-2). Mock data and example cases not seen yet; data-shape claims are assumptions.

## 1. Layer choice

**Layer 3 is the spine, layer 1 the front door, layer 2 a side panel.** The three layers are one playbook run by
three actors: the AI runs it (L1), a human sees its next step (L2), teams work its tickets (L3). One engine gives
three surfaces for the cost of about 1.5.

| Layer | Depth | Why |
|---|---|---|
| 3 Tickets | Deep | Holds the track's hard parts (scope, change while open, ownership). Decides "use it on Monday". |
| 1 Guest voice + chat | Narrow: 5 case types | The demo's emotion and the Gradium challenge. A voice bot alone is what every team builds. |
| 2 Copilot | Thin: handover panel | Free once case state exists. Live listening to human calls is cut. |

**The 3 minutes** (guest phone and ops board side by side):

| Time | Shown |
|---|---|
| 0:00 | Guest A scans a QR code in the flat: "the heating is dead". The agent knows the booking, tries one unit-specific self-help step, it fails. A maintenance ticket appears with owner and timer. The guest sees a tracker, not a ticket. |
| 1:00 | Guest B, same building, calls. See wow moment. |
| 1:40 | Technician taps "part missing, tomorrow 10:00". Ticket goes `blocked`, the overnight rule fires, a human gets one approval card ("send heaters + credit?"). Both guests are told, each in their language. |
| 2:20 | Playbook screen: change "escalate after 4 h" to 2 h, rerun the example cases, all green. |
| 2:45 | Live numbers: solved without a person, time to first answer, open work per team. |

## 2. Core concept

A guest speaks or types once; a playbook engine decides what is fixed now and what becomes work for a team.
Work lives in tickets that own their scope, owner and deadline, and that rewrite themselves when anything new
happens. The guest sees one honest status line; the ops person sees who holds the ball.

**Wow moment:** guest B has barely described the problem and the agent says "we already know about the heating
in your building, a technician arrives at 14:00". No second ticket appears. The existing one widens from
*Unit 4B* to *Building · 2 units*, with the line "scope widened: a second flat reported it at 14:02".

## 3. Playbook / ontology

No graph database, no general rule engine. The ontology is four small enums (case type as `category.subtype`,
team, scope, autonomy) plus one versioned, zod-validated playbook document per case type in Postgres.

**The rule against hallucination: the engine runs steps, the model only chooses.** Each turn the engine gives
Gemini the allowed next step ids; Gemini returns `{stepId ∈ allowed, slotUpdates, say}`; anything else is
rejected. Facts in guest messages (ETA, credit, code) come only from ticket or reservation fields.

```ts
CaseType {
  id: 'heating.no_heat'; version; status: 'draft' | 'live'
  match:    { examples: string[]; notWhen: string[] }       // no match → human
  slots:    [{ key: 'room', ask: 'Which room is cold?' }]
  severity: { base: 'P2', raise: [{ when: pred('outside_temp_below', 5), to: 'P1' }] }
  scope:    { default: 'unit', promote: [{ to: 'building', when: pred('reports_in_building', { window: '2h', min: 2 }) }] }
  steps:    Step[]                                          // each with next: { ok, fail }
  escalate: [{ when: pred('no_ack', '30m'), to: 'ops_lead' },
             { when: pred('unresolved', '4h'), do: 'offer_heater', autonomy: 'approve' }]
  guest:    { ack, progress, resolved, neverSay: ['cost', 'vendor', 'other guests'] }
  tests:    [{ conversation, expect: { caseType, tickets, escalated, forbiddenPhrases } }]
}
Step = { kind: 'ask', slot } | { kind: 'self_help', text, confirm, risk: 'none' }
     | { kind: 'lookup', source: 'unit' | 'reservation' | 'web', query }
     | { kind: 'action', tool, autonomy: 'auto' | 'approve', requires?: ['verified_identity'] }
     | { kind: 'ticket', team, template, scope, sla: { ack, resolve } } | { kind: 'handover', reason }
```

`pred(...)` is a closed list of named predicates in TypeScript; the editor shows them as dropdowns. Ops people
edit sentences and thresholds, never code.

**Testable:** the engine is tested without a model (facts in, steps out). The classifier is scored against each
case type's `tests`; a playbook cannot go `live` while one is red. Break one on purpose first.

**Mentor knowledge in fast:**
1. One paper page per case with the schema's fields: trigger, ask first, guest can try, who gets work, scope,
   when to escalate, say / never say.
2. Record the mentor answering it (Gradium STT); Gemini drafts the `CaseType`; the mentor corrects the cards.
3. Replay the provided example cases. Every "no, we would not do that" becomes a rule change plus a test.

## 4. Ticket model

**Split case from ticket.** A *case* is what one guest experiences. A *ticket* is one piece of work for one
team. The link is many-to-many: one case can need cleaning and maintenance; one ticket can serve five guests.
Guest status is a projection of the case, mapped from ticket states by the playbook. This split solves scope,
dedup and "do not tell the guest too much" at once.

| Field | Rule |
|---|---|
| `scope` | `reservation` (ends with the stay) · `unit` (survives checkout, attaches to the next reservation) · `multi_unit` |
| `owner_team`, `waiting_on` | Never empty. `waiting_on ∈ guest, team, vendor, ops`. The board sorts by it. |
| `due_at` | min(SLA, next check-in in scope). Recomputed on every reservation change. |
| state | `open → assigned → acknowledged → in_progress ⇄ blocked(reason) → done → confirmed`, plus `merged`, `cancelled`. `confirmed` = the guest said it works, or timeout. |

**Self-update:** every input is an append-only `event` (guest message, team report, reservation change, timer).
A reconciler runs per affected ticket and emits a `TicketPatch` limited to allowed fields. Deterministic rules go
first (deadline, timers, scope count); Gemini only reads free text ("fixed the heater but the window handle is
broken") and proposes a patch. Each patch stores `caused_by_event_id` and a one-line *because*.

**Dedup:** new case → find open tickets of the same category in the same unit, then the same building.
Same unit: link silently. Second unit: widen the scope. Unsure: ask a human. A merge is a link, so it can be
undone. Never merge across categories.

## 5. Architecture on 001

| Sponsor | Core-path job | Fit |
|---|---|---|
| Gemini | Classify, choose the step, phrase in the guest's language, read a photo of an error display, reconcile free text, draft playbooks | Strong |
| Gradium | Ears and mouth: streaming STT with turn detection, streaming TTS. Gemini is the brain between. | Strong |
| Vonage | Staff 2FA, and **guest step-up before a door code is given**: code to the phone on the booking. Lockout is the top social-engineering case. | Strong |
| ClickHouse | Mirror of all case events: live metrics, recurrence ("4th heating ticket in 60 days"). Not the source of truth; dedup stays in Postgres because 001 makes ClickHouse fail-open. | Medium |
| Tavily | A `lookup: web` step: appliance error codes, local outage notices (outage found → no technician sent). | Weakest. Drop first. |

**Guardrails.** Tools take no ids from the model. Reservation and unit come from the session, so prompt
injection cannot reach another guest's data. Two failed self-help steps → ticket; the agent never loops.

| AI alone | Needs a human |
|---|---|
| Answers from unit and reservation data, `risk: none` self-help, playbook tickets, same-unit links, status messages, reminders, door code after Vonage step-up | Money, relocation, cross-unit merges, cancelling work, unknown case type, low confidence, guest asks twice for a person. Safety words (gas, water, fire): fixed text and an immediate page, no model. |

**Where I disagree with 001:**

| 001 | Change |
|---|---|
| Password accounts for all | Guests get a signed, reservation-scoped link, no password. Add purpose `guest_step_up` to `mfa_challenges`. Staff are seeded: **drop public signup**, HIBP, recovery codes, phone replacement, password change. Less attack surface, a day saved. |
| No realtime | Add SSE `/api/stream` and a 30 s timer loop over `due_at`. One instance → in-process pub/sub. |
| Gradium socket from the browser | Proxy through the API; the server needs the transcript anyway. CSP stays `connect-src 'self'`. |
| ClickHouse = `security_events` | Add `case_events`, metadata only. Transcripts are personal data: Postgres with a TTL, never logs or ClickHouse. No audio stored. |
| Redact + two-renderer tests | No judging value here. Give Redact one hour, then React DOM. |
| LLM safety covers Tavily only | Guest text and team notes are untrusted too. Gemini gets a first name and unit facts, no phone or email. |

## 6. UX

1. **Guest page** (phone, no login, no app): one talk button, chat and photo as fallback, first answer within two
   seconds. Then it becomes a parcel-style tracker: *We know → Assigned → Arriving 14:00 → Fixed?* with one
   "it works again" button. No ticket numbers, no team names.
2. **Ops board:** grouped by who holds the ball, not by status columns. Each row: scope chip, guests affected,
   countdown to the next check-in. "Needs you" approval cards on top, each with the rule that raised it.
   Automatic changes animate in with their *because* line. A case opens the handover panel: three-line summary,
   steps tried, suggested reply in the guest's language with a translation under it.
3. **Playbook:** case types as readable cards, example cases pass/fail beside them.

## 7. Risks and cuts

| Risk | Answer |
|---|---|
| Foundation eats the build time | Timebox 001 with the cuts above. |
| Voice fails in a loud hall | Push-to-talk, headset, chat always works, backup video. |
| Three layers, few days | Cut order: Tavily → playbook editing (keep cards + tests) → handover panel → voice. Never cut scope widening. |
| Model varies on stage | Seeded demo script, reset button, low temperature. |
| Unknown data shape | No unit or reservation schema before the mock data is read. |

**Real:** engine, playbooks, case/ticket model, reconciler, dedup, voice loop, Vonage step-up, SSE, metrics.
**Faked, and said so:** team side (signed web link instead of their tools), door-lock action, guest notifications
(in-app only), ClickHouse history (synthetic volume), phone line (browser voice).

## 8. Questions for the mentors

1. Which five case types make most of the volume, and which already end without a ticket?
2. Per type: who gets the work, and what makes you escalate (time, weather, guest, a check-in coming)?
3. How do teams receive work and report back today?
4. When does a guest problem become a unit or building problem? One real case with two guests.
5. What may an AI never do or say without a person? Where is the line for credits and relocation?
6. How do you check that a caller is the guest, mainly for lockouts? Which channel do guests really use?
7. What changes most often while a ticket is open, and what breaks then?
8. What would make you open this on Monday, and what would make you distrust it?

Sources: [Gradium docs](https://docs.gradium.ai/llms.txt) ·
[Vonage Verify v2](https://developer.vonage.com/en/api/verify.v2)
