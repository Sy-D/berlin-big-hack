# PR #29 copy review (`feat/case-api` @ 009fec5)

Reviewer: Fable 5.2, read-only. Sources: `packages/playbook/src/reconcile.ts`, `hazards.ts`, `examples.ts`, `apps/api/src/case-actions.ts`, `demo-playbook.ts`, issues #1, #6, #36, judge ruling `016_review29_judge.md`.

## Verdict: revise both (small changes)

Neither text is false any more. The on-call claim is gone and there is no response-time claim. Two gaps remain.

### Emergency

Current: "Move to a safe place if you can. If anyone is in immediate danger, call local emergency services. We have marked your report as an emergency for our operations team."

- "Local emergency services" gives a travelling guest no number. 112 works in every EU country.
- The third sentence is true, but a guest can read it as "someone is on it". Nobody is notified until #36 lands, so the guest must not wait for us.
- "Operations team" is an internal name. Guests do not know the org chart.

Final:

> Move to a safe place if you can. If anyone is in danger, call 112 now and do not wait for our reply. Your report is marked as an emergency for our team.

Condition: 112 holds for EU units. If Arbio has units outside the EU, keep "local emergency services" until the number is a per-country field.

### Possible hazard

Current: "We received your report and marked it for urgent review."

- This level catches "gas", "smoke", "burning", "electric shock" and "carbon monoxide" (`hazards.ts`, `hazardMention`). It is also where a missed emergency lands. The guest gets no safety line at all.
- "Urgent review" is jargon. "Marked as urgent for our team" mirrors the emergency sentence and states only what happened.

Final:

> We received your report and marked it as urgent for our team. If anyone is in danger, move to a safe place and call 112.

The conditional sentence stays harmless for false positives such as a beeping alarm.

## Other guest templates (same honesty class, not in the two texts)

| Where | Text | Problem |
|---|---|---|
| `demo-playbook.ts:19`, `:59` | "The maintenance team is looking into your report." | Sent when a report auto-links to a ticket or reopens it. No human has acted. Suggest: "Your report is with our maintenance team." |
| `case-actions.ts:168` | "The maintenance team has updated its plan and is working on your report." | Sent on scope widening. No plan exists; an operator approved a link. Suggest: "We linked your report to a known issue in your building." Check `neverSay` ("other guests") still passes. |
| `case-actions.ts:281` | "Our guest support team will follow up about a temporary heater." | A promise with an owner ticket and no time. Acceptable. |
| `examples.ts:45` | "We will update you at {{nextUpdateTime}}." | Fine. Bound to a stored fact and dropped when missing. |

These two rows can go to a follow-up issue if #29 must merge now.

## German readiness

- Both safety texts are inline English literals, copied into `examples.ts` and three tests. No locale field exists on case or reservation. Move them to one keyed message table before adding German.
- `neverSay` matches English substrings. German needs its own list.
- The proposed texts avoid idioms, dashes and semicolons, so they translate directly and read well in text-to-speech. "112" needs no translation.
- Decide "Sie" or "du" once for all templates.

## Tests to update

`cases.test.ts:378`, `:398`, `engine.test.ts:110`, `examples.ts:241`. Keep the `/on-call|alerting|paged/i` negative assertion.
