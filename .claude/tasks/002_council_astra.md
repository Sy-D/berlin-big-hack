# Astra council report · From Guest Problem to Fixed

## Product choice

Build layers **1 and 3** around one problem family, apartment internet outages. A guest talks to the apartment support line, which can walk them through a mentor-approved check and ask whether service came back. When that fails, the person responsible inherits the checks already tried and a ticket that can change scope as evidence arrives. Give that person one evidence-backed decision to make on the ticket itself, and cut the separate layer 2 listening widget.

**The wow moment** comes when the second apartment calls. On the operator’s screen, two apparent repair visits become one shared incident with one owner. On each guest’s phone, a private update gives the next check-in time. Neither guest has to repeat the story.

| Demo time | What the judges see |
|---|---|
| 0:00–0:40 | A guest says “My phone won’t connect.” The voice agent asks the approved diagnostic question. The guest uses the network name on the apartment card and confirms it works. The case closes without dispatch. |
| 0:40–1:25 | A different guest reports that every device has lost service. The safe check fails. An operator gets an assigned unit ticket showing the failed check and the time the guest expects news. Start a real Vonage step-up in the background of the operator’s work. |
| 1:25–2:20 | A labeled replay supplies another unit’s report. The operator sees that the units share an uplink, plus a dated provider notice if one exists. After step-up, they approve one maintenance incident covering both apartments. The two private guest updates appear side by side for the judges only. |
| 2:20–3:00 | A technician’s simulated restoration report asks both guests to retest. One says “working,” the other “still down.” One case closes, the remaining unit gets an owned follow-up, and the original technician’s evidence stays attached. |

## Putting a mentor’s judgment into the product

Use a versioned decision table. An ops lead edits rows through selects and plain-text fields, replays example conversations, inspects the resulting actions and guest copy, then publishes. Open cases keep their version. Gemini can select an allowed observation with a supporting transcript span. The server alone matches rows, orders steps and renders published instructions.

| Playbook field | Example value |
|---|---|
| Case type, context | Internet unavailable, occupied stay, unit’s known network and shared uplink ID |
| Trigger and required evidence | Guest reports “all devices”, correct network confirmed, connection still fails |
| Step and allowed answers | Ask which devices fail. Outcomes include one, several, unknown. Unknown routes to a person after one clarification. |
| Team, owner, scope | Maintenance duty owner, unit scope. A verified common uplink and overlapping symptoms permit a multi-unit proposal. |
| Escalation, timers | Failed approved check opens a ticket. Missed promised update alerts the duty owner. Mentor sets the actual deadline. |
| Guest message and completion | Approved template with next check-in time. Require explicit guest confirmation or an authorized closure reason. |

Spend the first mentor session reconstructing one easy case, one escalation and one deceptively similar case that needed a different response. Ask the mentor to dictate their actual first question. Encode the three traces immediately, then ask a second operator to predict the next action at each fork. Publish disagreements as “ask operator” until resolved. Replace the internet scenario if the supplied cases and mentors point elsewhere.

## Ticket behavior

Keep each reservation’s private conversation and promised update separate from the work order. A reservation ticket covers one stay-specific task. A unit ticket follows a physical fault across stays. A multi-unit incident links affected units through a confirmed shared asset. Each active ticket has one accountable duty owner, a team, next action, due time and revision. Handoffs retain the old owner until acceptance.

Work moves from **assigned → in progress → awaiting verification → resolved**. Failed verification reopens work with an owner. A guest message appends evidence and reevaluates the pinned rules. A cleaner’s “router has power” can satisfy an observation, while “fixed” triggers verification. Checkout stops private reminders to the departing guest. The unit repair survives, and a new reservation gets a fresh private case only if affected.

Within a Postgres transaction, deduplicate inbound event IDs and enforce one active work order per confirmed fault key (asset, symptom family, episode). Ambiguous matches queue for review. A cross-unit merge preserves child IDs and history, transfers outstanding tasks and cancels duplicate dispatch intents before delivery. Already dispatched visits require human cancellation. A split restores the affected unit’s work with a new owner or its duty fallback. An outbox keys each guest update by case and transition so replay cannot produce duplicate intents.

## Architecture and permissions

| Component | Job in the live path |
|---|---|
| Gradium + Gemini | A reservation-bound guest session streams speech via the Hono gateway. Gradium handles listening and speaking. Gemini extracts typed observations from final turns. The server verifies allowed answers, evidence, scope and current revision, commits once, then returns the approved next line. Text uses the same path. |
| Tavily | When external outage is plausible, search the provider’s official status domain using provider and region only. Show source, publication time and geographic match. A missing, stale or incompatible result leaves the cause unconfirmed. Web text cannot authorize a transition. |
| ClickHouse | Stream pseudonymous operational events from the outbox. The incident view queries distinct affected units by uplink and time window to surface potential shared faults. Confirm candidates against current Neon records and asset mappings before merge. On lag, display the data timestamp and keep unit work active. |
| Vonage | Staff use password plus Verify at login. Require recent factor verification and property-level authorization to merge across reservations or approve dispatch. Guest access uses an expiring, single-reservation invitation exchanged server-side. Extend 001’s staff-only voice gate with this narrowly scoped guest role. |
| Foundation | Keep Vite/React, TanStack, Bun/Hono, Neon and a single Fly origin. Add a restricted ClickHouse query credential alongside the writer. Prioritize this vertical slice after basic auth and scanner gates. Use synthetic public fixtures, keep audio out of logs, review PRs with CodeRabbit and record Aikido findings against the deployed build. |

## Two screens and a small editor

**Guest.** One prominent speak control, a visible microphone state, live captions and a persistent text alternative. After handoff, replace the question with “Maintenance is checking. Next update by 14:20.” Keep the conversation on the same screen.

**Duty desk.** Sort work by the next promise due. Opening a row reveals owner, tried steps and the guest’s last unanswered question. The merge preview names the visits affected and shows exactly what each guest would receive before approval.

**Playbook editor.** A compact decision table with an adjacent replay pane highlights the changed outcome before publishing.

## Delivery risks and cuts

Shared infrastructure may be absent from the supplied data. Label a mentor-validated demo asset mapping as seeded. Without that mapping in production, require manual confirmation. Seed reservations, technician actions and a second call with visible replay controls. Build speech, extraction, rules, persisted transitions, authorization and guest updates for real. Show external dispatch as simulated. If live status search yields nothing, show that outcome. Cut additional trades, map views, dashboard charts and multilingual speech before cutting the failed-verification ending.

## Day-one mentor questions

1. Which common issue can a guest reliably confirm as fixed within a minute?
2. What exact first question changes who gets sent?
3. What should a guest never be asked to try?
4. What proves two apartments share the same fault, and where is that recorded?
5. Who owns the next update while maintenance is waiting on a provider?
6. What should happen when a guest checks out before verification?
7. Which dispatches can still be cancelled after a merge, and by whom?
8. What wording would you actually send when the cause and repair time are unknown?
