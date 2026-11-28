# Playbook engine

The package evaluates a case against a versioned playbook and returns data for the caller to apply. It runs without a model, a database, a network connection, or a system clock. Event times use Unix milliseconds. Playbook thresholds and SLAs use minutes.

At the API boundary, parse the playbook, case state, and event with `playbookSchema`, `caseStateSchema`, and `caseEventSchema`. Validate effects with `effectSchema` before applying them. In production, pin each case to its published version. The model receives the allowed step IDs and may return a `stepChoiceSchema` value containing a single `stepId`.

- `evaluate(turn)` returns allowed step IDs and mandatory effects. Apply its effects directly on turns without a model choice, including safety pages, timers, and scope decisions.
- `executeStep(turn, choice)` checks the choice against that same turn. On success it returns the mandatory effects and the selected step effects together. Apply this batch once. A rejected choice has no effects. The caller can still apply the mandatory effects from `evaluate`.
- `publish(document)` compares every embedded test's expected outcome with the engine result and returns a live document only when they all match. Persist the returned document from the publication path.
- `replay({ baseline, candidate })` runs the baseline examples against both versions, returning each changed decision and effect batch. The provisional hot-water and heating fixtures are in `src/examples.ts`.

## Applying effects

Persist the input event and apply its effects in one transaction, using the case and event IDs to prevent retries from applying a batch twice. Run external work through the application's delivery or job mechanism. The API owns authorization, reservation and ticket access, and identity verification. Populate the case snapshot from those trusted records. In particular, only the API can report approval, set `verifiedIdentity`, or supply a tool result. Run the raw guest message through the engine's safety check before mapping it to a step result or guest confirmation.

Record interactive steps as pending results, and action approval requests as pending approvals. Advance only on the matching result or operator decision. Use `action_decision` with `approve` or `decline` and the pending step ID. A decline follows the action's failure branch. Store escalation IDs after emission so later timer events skip those rules. The `nextCheckInAt` snapshot value is the earliest check-in relevant to the ticket's scope.

Record a scope proposal's ticket ID as `pendingScopeTicketId`. Approval rechecks the candidate against active reports. Include the ticket's current effective `dueAt` in related-report snapshots when available. Link and widen patches carry the earlier of the case's check-in and the ticket's deadline, capped at the resolution SLA. When applying either patch, take the minimum of the patch deadline and the current stored deadline in the same transaction as the attachment. For a widen patch, also take the union of the current and proposed unit IDs. A link is a separate record the operator can undo. Keep the ticket's team and existing evidence when its status changes.

Guest effects belong to their `caseId`. Evaluate `ticket_progress` for other linked cases using each case's own snapshot if they need an update. Template placeholders accept only the case's trusted `appointmentTime` and `nextUpdateTime` display values. A template with missing or forbidden output is skipped. The safety message and page use fixed text.

Hazard detection covers English phrases. Route reports in other languages to operations for human review if the intake channel accepts them.
