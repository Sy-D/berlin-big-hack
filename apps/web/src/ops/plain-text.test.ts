import { expect, test } from "bun:test";
import { approvalTitle, plainReason, scopeText } from "./plain-text";

const report = (unitLabel: string) => ({
  caseId: unitLabel,
  unitId: unitLabel,
  unitLabel,
  message: "",
  status: "open",
});

test("the scope chip names the affected units instead of the scope enum", () => {
  expect(scopeText({ scope: "unit", cases: [report("4")] })).toBe("Unit 4");
  expect(scopeText({ scope: "multi_unit", cases: [report("7"), report("4")] })).toBe(
    "Units 4 and 7",
  );
  expect(scopeText({ scope: "multi_unit", cases: [] })).toBe("Several units");
  expect(scopeText({ scope: "reservation", cases: [report("4")] })).toBe("This stay only");
});

test("reasons and approval titles hide playbook step IDs", () => {
  expect(plainReason("Playbook step hw.ticket was selected.")).toBe(
    "The playbook chose to open a maintenance ticket.",
  );
  expect(plainReason("Playbook step new.step was selected.")).toBe(
    "The playbook chose its next step.",
  );
  expect(plainReason("A new case was reported.")).toBe("A new case was reported.");
  expect(approvalTitle({ kind: "action", stepId: "heater.offer", unitIds: null })).toBe(
    "Offer the guest a temporary heater",
  );
  expect(approvalTitle({ kind: "action", stepId: "new.step", unitIds: null })).toBe(
    "Approve the playbook's next step",
  );
  expect(approvalTitle({ kind: "scope", stepId: null, unitIds: ["a", "b"] })).toBe(
    "Treat this as one problem in 2 units",
  );
});
