# 002 Arbio track — council synthesis

Members (all high): fable-5.2, opus-5.5, gpt-6.2-astra, gemini-4-neon. Reports: `002_council_{fable,opus,astra,neon}.md`.
Synthesis: opus-5.5 main thread, 2026-11-28. Mock data and example cases not seen yet.

## Consensus (4/4)

| Topic | Agreed position |
|---|---|
| Spine | Layer 3 (tickets) is the engine. Layer 1 (guest voice/chat) is the front door on the same engine. |
| Anti-hallucination | Engine runs steps; Gemini only **chooses** from allowed step ids / observations, schema-validated. Facts (ETA, codes, credit) come only from DB fields. |
| Playbook | Versioned, zod-validated document per case type in Postgres; closed list of named predicates; ops edit thresholds and text, never code. |
| Testable playbook | Every example case is a test; a playbook version cannot go live while a test is red; replay shows changed outcomes. |
| Wow moment | Second guest, same building/uplink, same problem → existing ticket **widens scope** (unit → building) with one owner, not a second ticket; each guest gets a private update. |
| Ticket scopes | `reservation` / `unit` / `multi_unit`; owner never empty; every automatic change stores the event that caused it + a one-line "because". |
| Merge safety | Same unit: auto-link. Cross-unit: human approves (one click). Merge is a link → undoable. |
| Realtime | SSE from API to ops board (001 had none). |
| Gemini, Gradium | Strong fit, core path. |
| Tavily | Weakest; first to cut. Use only as a `lookup: web` step (provider outage, appliance error code). |

## Majority (3/4)

- **Vonage guest step-up before door code** (fable, opus, neon): lockout is the top social-engineering case. Staff
  2FA stays too (astra's choice). → Use both.
- **Guests get a signed, reservation-scoped link, no password** (fable, neon, astra). Staff are seeded.
- **Layer 2 as a thin handover / copilot panel inside the ticket view** (fable, opus, neon); astra cuts it.
- **Redact time-boxed to 1 h, then React DOM** (fable, neon; opus: React DOM default).
- **ClickHouse = product event stream** (`case_events`, metadata only) for live metrics + recurrence / shared-fault
  detection; Postgres stays source of truth.

## Disagreements and my call

| Point | Positions | Recommendation |
|---|---|---|
| Layer 2 | astra cut; others thin panel | Thin panel: 3-line summary, steps tried, suggested reply. Cheap once case state exists. |
| Demo case | astra: internet outage; fable: heating | Decide after reading the example cases + first mentor talk. Pick a case with a shared asset (building/uplink) so the wow moment works. |
| Case vs ticket | fable: separate many-to-many; others implicit | Adopt fable's split: case = guest experience, ticket = team work. Solves scope, dedup and "tell the guest only what they need". |
| Mentor knowledge | neon: "brain-dump" → Gemini drafts playbook; astra: reconstruct 3 traces + second-operator prediction | Both: record mentor (Gradium STT) → Gemini drafts → mentor corrects → example cases become tests. |
| Gradium socket | fable: proxy through API; neon: browser + worklet from self | Proxy through API (server needs transcript; CSP stays `connect-src 'self'`). Confirm in R1. |

## Changes to plan 001 (to apply after user approval)

- Drop: public signup, HIBP, recovery codes, phone replacement flow, password change (staff seeded).
- Keep: staff password + Vonage 2FA; challenge binding/atomic consume; SMS quotas + global cap; CI gates.
- Add: `guest_step_up` challenge purpose; signed reservation-scoped guest links; SSE `/api/ops/stream`; 30 s timer
  loop over `due_at`; Gradium WS proxy; `case_events` in ClickHouse (no transcripts); transcripts in Postgres with
  TTL, never in logs; guest text and team notes treated as untrusted LLM input; Redact 1 h time box.
- Arbio domain tables (units, reservations, cases, tickets, events, playbooks) move into W3a.

## Screens

1. Guest page (phone, no login): talk button + chat fallback → parcel-style tracker ("We know → Assigned →
   Arriving 14:00 → Fixed?"), one "works again" button, no ticket numbers.
2. Ops board: grouped by who holds the ball, scope chip, guests affected, countdown; "needs you" approval cards;
   auto changes animate in with their "because"; handover panel (layer 2).
3. Playbook: case cards + example cases pass/fail, edit a threshold, rerun.

## Mentor questions (merged, day one)

1. Which 5 cases are most frequent, and which can a guest confirm fixed within a minute?
2. What first question changes who gets sent?
3. What must a guest never be asked to try, and never be told?
4. What proves two apartments share one fault, and is it in the data (building, uplink)?
5. Who owns the next guest update while a team waits on a vendor?
6. What happens to a unit ticket when the guest checks out / a new guest checks in?
7. When does a case need money (credit, relocation) and who approves it?
8. How do you verify a locked-out guest before giving a door code today?
