import { expect, test } from "bun:test";
import { layout } from "../landing-prompt-neon/building/building-layout";
import {
  MAX_MARKS,
  partLabel,
  partsOfUnit,
  toggleMark,
  UNIT_IDS,
  unitAbove,
  unitBelow,
  unitList,
} from "./parts";
import { examplesFor, planReply } from "./reply";

test("unit lists read as plain English", () => {
  expect(unitList(["4"])).toBe("Unit 4");
  expect(unitList(["7", "4"])).toBe("Units 4 and 7");
  expect(unitList(["7", "1", "4"])).toBe("Units 1, 4 and 7");
});

test("only units on the shared riser offer a riser to mark", () => {
  expect(partsOfUnit("4").map(partLabel)).toContain("Riser in Unit 4");
  expect(partsOfUnit("5").map((part) => part.kind)).not.toContain("riser");
});

test("marking a marked part again removes it", () => {
  const riser = { kind: "riser", unitId: "4" } as const;
  const marked = toggleMark([], riser, "broken");
  expect(marked).toEqual([{ part: riser, status: "broken" }]);
  expect(toggleMark(marked, riser, "attention")).toEqual([]);
});

test("a riser marked in Unit 4 joins the open report from Unit 7 on one ticket", () => {
  const reply = planReply({
    text: "The shower is cold",
    marks: [{ part: { kind: "riser", unitId: "4" }, status: "broken" }],
  });
  expect(reply.tickets).toHaveLength(1);
  expect(reply.tickets[0]?.title).toBe("One ticket for Units 4 and 7");
  expect(reply.tickets[0]?.summary).toContain("Riser in Unit 4");
  expect(reply.tickets[0]?.urgency).toBe("Immediate");
  expect(reply.litUnitIds).toEqual(["4", "7"]);
  expect(reply.riserLit).toBe(true);
});

test("risers marked in Units 4 and 7 share one ticket", () => {
  const reply = planReply({
    text: "",
    marks: [
      { part: { kind: "riser", unitId: "7" }, status: "attention" },
      { part: { kind: "riser", unitId: "4" }, status: "attention" },
    ],
  });
  expect(reply.tickets.map((ticket) => ticket.title)).toEqual(["One ticket for Units 4 and 7"]);
  expect(reply.tickets[0]?.urgency).toBe("Same-day");
});

test("a key box and a riser in different units become two tickets", () => {
  const reply = planReply({
    text: "Cold shower and the key box is stuck",
    marks: [
      { part: { kind: "keyBox", unitId: "2" }, status: "broken" },
      { part: { kind: "riser", unitId: "4" }, status: "broken" },
    ],
  });
  expect(reply.tickets.map((ticket) => ticket.title)).toEqual([
    "One ticket for Units 4 and 7",
    "Getting into Unit 2",
  ]);
  expect(reply.litUnitIds).toEqual(["2", "4", "7"]);
});

test("a whole unit marked with a Wi-Fi message gets the connectivity playbook", () => {
  const reply = planReply({
    text: "The Wi-Fi keeps dropping",
    marks: [{ part: { kind: "unit", unitId: "5" }, status: "attention" }],
  });
  expect(reply.tickets[0]?.title).toBe("Wi-Fi in Unit 5");
  expect(reply.riserLit).toBe(false);
});

test("a message without marks is triaged from its words and invites marking", () => {
  const reply = planReply({ text: "No hot water in the shower", marks: [] });
  expect(reply.intro).toBe(
    "From your message this sounds like Riser in Unit 4. I opened one ticket for Units 4 and 7.",
  );
  expect(reply.tickets[0]?.title).toBe("One ticket for Units 4 and 7");
  expect(reply.litUnitIds).toEqual(["4", "7"]);
  expect(reply.invite).toContain("mark the part in the building");
  expect(planReply({ text: "The key box won't open", marks: [] }).tickets[0]?.title).toBe(
    "Getting into Unit 2",
  );
  expect(planReply({ text: "Wi-Fi is down", marks: [] }).tickets[0]?.title).toBe("Wi-Fi in Unit 5");
  expect(planReply({ text: "The sink is leaking", marks: [] }).tickets[0]?.title).toBe(
    "Plumbing in Unit 6",
  );
});

test("a message the playbooks do not match still gets the host on duty", () => {
  const reply = planReply({ text: "Something smells odd", marks: [] });
  expect(reply.tickets.map((ticket) => ticket.title)).toEqual(["A host checks in"]);
  expect(reply.litUnitIds).toEqual([]);
});

test("marked parts get no invitation to mark", () => {
  const reply = planReply({
    text: "",
    marks: [{ part: { kind: "keyBox", unitId: "3" }, status: "broken" }],
  });
  expect(reply.invite).toBeNull();
});

test("marks for units outside the building are rejected at the boundary", () => {
  expect(() =>
    planReply({ text: "", marks: [{ part: { kind: "unit", unitId: "12" }, status: "broken" }] }),
  ).toThrow();
});

test("every markable part marked at once still gets a reply", () => {
  const marks = UNIT_IDS.flatMap((unitId) =>
    partsOfUnit(unitId).map((part) => ({ part, status: "broken" as const })),
  );
  expect(marks).toHaveLength(MAX_MARKS);
  const reply = planReply({ text: "", marks });
  expect(reply.litUnitIds).toEqual(UNIT_IDS);
});

test("leaks and cold radiators are not read as a hot-water fault", () => {
  expect(planReply({ text: "The shower is leaking", marks: [] }).tickets[0]?.title).toBe(
    "Plumbing in Unit 6",
  );
  expect(planReply({ text: "The radiator is cold", marks: [] }).tickets[0]?.title).toBe(
    "Heating in Unit 8",
  );
});

test("one riser mark in Unit 7 reads as one part", () => {
  const reply = planReply({
    text: "",
    marks: [{ part: { kind: "riser", unitId: "7" }, status: "broken" }],
  });
  expect(reply.tickets[0]?.summary).toBe(
    "Riser in Unit 7 sits on one hot-water line, so the reports share one ticket.",
  );
});

test("the stacking map matches the building layout: the unit above sits one floor up in the same position", () => {
  for (const unit of layout.units) {
    const above = layout.units.find(
      (other) => other.floor === unit.floor + 1 && other.position === unit.position,
    );
    expect(unitAbove(unit.unitId)).toBe(above?.unitId);
  }
  expect(unitBelow("7")).toBe("4");
  expect(unitBelow("1")).toBeUndefined();
});

test("a ceiling stain in Unit 4 puts Units 4 and 7 on one ticket, with Unit 7 as the likely source", () => {
  const reply = planReply({
    text: "There is a water stain on the ceiling",
    marks: [{ part: { kind: "unit", unitId: "4" }, status: "broken" }],
  });
  expect(reply.tickets.map((ticket) => ticket.title)).toEqual(["Wet ceiling in Unit 4"]);
  expect(reply.tickets[0]?.summary).toContain("Unit 7 sits directly above Unit 4");
  expect(reply.litUnits).toEqual([
    { unitId: "4", role: "affected" },
    { unitId: "7", role: "source" },
  ]);
  // The same from the words alone.
  expect(planReply({ text: "Water stain on the ceiling of Unit 4", marks: [] }).litUnits).toEqual(
    reply.litUnits,
  );
});

test("a leak in Unit 7 flags the ceiling of Unit 4 below", () => {
  const reply = planReply({
    text: "Water is leaking under the sink",
    marks: [{ part: { kind: "unit", unitId: "7" }, status: "broken" }],
  });
  expect(reply.tickets.map((ticket) => ticket.title)).toEqual(["Plumbing in Unit 7"]);
  expect(reply.tickets[0]?.summary).toContain("Unit 4 sits directly below");
  expect(reply.litUnits).toEqual([
    { unitId: "4", role: "check" },
    { unitId: "7", role: "affected" },
  ]);
});

test("with nothing selected, no hot water anywhere opens one ticket for the whole building", () => {
  const reply = planReply({ text: "No hot water anywhere in the building", marks: [] });
  expect(reply.intro).toBe("I opened one ticket for the whole building.");
  expect(reply.tickets.map((ticket) => ticket.title)).toEqual(["Hot water for the whole building"]);
  expect(reply.litUnitIds).toEqual(UNIT_IDS);
  expect(reply.riserLit).toBe(true);
  expect(planReply({ text: "Heating is off on several floors", marks: [] }).tickets[0]?.title).toBe(
    "Heating on several floors",
  );
  expect(planReply({ text: "The entrance door doesn't lock", marks: [] }).tickets[0]?.title).toBe(
    "The entrance door",
  );
  expect(planReply({ text: "Water is coming through a ceiling", marks: [] }).invite).toContain(
    "Tap the apartment with the wet ceiling",
  );
});

test("examples follow the selection: the building, one unit, one part", () => {
  expect(examplesFor({ focusUnitId: null, marks: [] })).toContain(
    "No hot water anywhere in the building",
  );
  expect(examplesFor({ focusUnitId: "4", marks: [] })).toContain("No hot water in Unit 4");
  expect(
    examplesFor({
      focusUnitId: null,
      marks: [{ part: { kind: "keyBox", unitId: "2" }, status: "broken" }],
    }),
  ).toContain("Key box for Unit 2 won't open");
  for (const focusUnitId of [null, ...UNIT_IDS]) {
    for (const example of examplesFor({ focusUnitId, marks: [] })) {
      expect(planReply({ text: example, marks: [] }).tickets.length).toBeGreaterThan(0);
    }
  }
});

test("an example names its unit, so the reply follows the unit in the text", () => {
  expect(planReply({ text: "Key box for Unit 4 won't open", marks: [] }).tickets[0]?.title).toBe(
    "Getting into Unit 4",
  );
  expect(planReply({ text: "Wi-Fi is down in Unit 9", marks: [] }).tickets[0]?.title).toBe(
    "Wi-Fi in Unit 9",
  );
});
