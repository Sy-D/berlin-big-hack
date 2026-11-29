import type { Approval, Ticket } from "./board-api";

// Operators read plain language. Playbook step IDs and scope enums stay inside the API; the board
// maps the known ones to labels and falls back to neutral wording for the rest.
const stepLabels = new Map<string, string>([
  ["hw.ask", "ask the guest about the hot water"],
  ["hw.check_heater", "ask the guest to check the water heater"],
  ["hw.ticket", "open a maintenance ticket"],
  ["hw.no_ack", "escalate a ticket nobody acknowledged"],
  ["hw.unresolved", "escalate a ticket that is still unresolved"],
  ["heat.ask", "ask the guest about the heating"],
  ["heat.urgent", "mark the heating report as urgent"],
  ["heater.offer", "offer the guest a temporary heater"],
  ["heater.support", "hand the heater request to guest support"],
  ["manual.handover", "hand the report to staff for triage"],
]);

function capitalise(text: string) {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** "4", "4 and 7", "1, 4 and 7". */
export function listLabels(values: readonly string[]) {
  if (values.length <= 1) return values.join("");
  return `${values.slice(0, -1).join(", ")} and ${values.at(-1)}`;
}

/** The scope chip: which units the ticket covers, in words. */
export function scopeText(ticket: Pick<Ticket, "scope" | "cases">) {
  const units = [...new Set(ticket.cases.map(({ unitLabel }) => unitLabel))].toSorted();
  if (ticket.scope === "reservation") return "This stay only";
  if (units.length === 0) return ticket.scope === "multi_unit" ? "Several units" : "One unit";
  return `${units.length === 1 ? "Unit" : "Units"} ${listLabels(units)}`;
}

/** Rewrites "Playbook step hw.ticket was selected." and similar server reasons as plain text. */
export function plainReason(because: string) {
  return because.replace(/Playbook step (\S+) was selected\./g, (_, stepId: string) => {
    const label = stepLabels.get(stepId);
    return label ? `The playbook chose to ${label}.` : "The playbook chose its next step.";
  });
}

export function approvalTitle(approval: Pick<Approval, "kind" | "stepId" | "unitIds">) {
  if (approval.kind === "scope") {
    const count = approval.unitIds?.length ?? 0;
    return count > 1
      ? `Treat this as one problem in ${count} units`
      : "Treat this as one problem across units";
  }
  const label = approval.stepId === null ? undefined : stepLabels.get(approval.stepId);
  return label ? capitalise(label) : "Approve the playbook's next step";
}
