import { expect, test } from "bun:test";
import { partLabel, partsOfUnit, toggleMark, unitList } from "./parts";
import { planReply } from "./reply";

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

test("a message without marks asks the guest to point at the part", () => {
  const reply = planReply({ text: "Something is broken", marks: [] });
  expect(reply.tickets).toEqual([]);
  expect(reply.intro).toContain("Tap the part");
});

test("marks for units outside the building are rejected at the boundary", () => {
  expect(() =>
    planReply({ text: "", marks: [{ part: { kind: "unit", unitId: "12" }, status: "broken" }] }),
  ).toThrow();
});
