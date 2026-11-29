import { randomUUID } from "node:crypto";
import { and, inArray, isNull, lte, or, schema, type Database } from "@spare-key/db";
import type { CaseEventWriter } from "@spare-key/integrations";
import { evaluate } from "@spare-key/playbook";
import { append, applyTurn, deliver, startChange, type CaseChanges } from "./case-actions";
import { linkedCases, loadState, lockTicket, reservationSite } from "./case-state";
import { demoPlaybook } from "./demo-playbook";

const { tickets } = schema;

export async function runCaseTimers(db: Database, at: Date, writer?: CaseEventWriter) {
  const candidates = await db
    .select({ id: tickets.id })
    .from(tickets)
    .where(
      and(
        inArray(tickets.status, ["open", "assigned", "blocked"]),
        or(and(isNull(tickets.acknowledgedAt), lte(tickets.ackDueAt, at)), lte(tickets.dueAt, at)),
      ),
    );
  for (const { id } of candidates) {
    try {
      const output: CaseChanges = [];
      await db.transaction(async (tx) => {
        const ticket = await lockTicket(tx, id);
        const active = (await linkedCases(tx, id)).find(({ row }) => row.status === "open");
        if (!active) return;
        const { row } = active;
        const playbook = demoPlaybook(row.caseType, row.playbookVersion);
        if (!playbook?.escalate.length) return;
        const site = await reservationSite(tx, row.reservationId);
        const state = await loadState(tx, row, site, playbook, ticket);
        const event = { id: randomUUID(), kind: "timer", at: at.getTime() } as const;
        if (evaluate({ playbook, state, event }).effects.length === 0) return;
        const change = startChange(tx, site, row, null, at, output);
        await append(change, "timer_elapsed", "A work deadline triggered a playbook rule.", {
          id: event.id,
          ticket,
        });
        await applyTurn(change, event, ticket);
      });
      deliver(output, writer);
    } catch {
      console.info(JSON.stringify({ event: "case.timer", ticket_id: id, status: "error" }));
    }
  }
}

export function startCaseTimers(db: Database, writer?: CaseEventWriter) {
  const interval = setTimeout(tick, 30_000);
  interval.unref();

  async function tick() {
    try {
      await runCaseTimers(db, new Date(), writer);
    } catch {
      console.info(JSON.stringify({ event: "case.timer", status: "error" }));
    } finally {
      setTimeout(tick, 30_000).unref();
    }
  }
}
