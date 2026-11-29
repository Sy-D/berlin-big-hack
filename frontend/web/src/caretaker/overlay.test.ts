import { describe, expect, test } from "bun:test";
import type { Ticket } from "./api";
import { buildings } from "./buildings-layout";
import { countsByUnit, lightingFor } from "./overlay";

function required<Value>(value: Value | undefined, what: string): Value {
  if (value === undefined) throw new Error(`The generated layouts have no ${what}`);
  return value;
}
const front = required(
  buildings.find((b) => b.name === "Lindenhof Vorderhaus"),
  "Lindenhof Vorderhaus",
);
const studio = required(front.units[0], "first flat");
const balcony = required(front.units[1], "second flat");

function ticket(overrides: Partial<Ticket>): Ticket {
  return {
    id: "hmt-0000000001",
    title: "Heating",
    building_id: front.id,
    hausmeister_id: "hm-lindenhof",
    status: "open",
    category: "heating_hot_water",
    priority: "P2",
    unit_id: studio.id,
    case_id: null,
    source: "brain",
    note: "",
    jobs: [],
    alternatives: null,
    removed: false,
    archived: false,
    updated_at: "2026-11-29T12:00:00",
    ...overrides,
  };
}

describe("tickets light the building", () => {
  test("an open ticket glows amber, a blocked one red, and heating lights the shared riser", () => {
    const lit = lightingFor(front, [
      ticket({}),
      ticket({ id: "b", unit_id: balcony.id, status: "blocked" }),
    ]);
    expect(lit.marks).toEqual([
      { part: { kind: "unit", unitId: studio.id }, status: "attention" },
      { part: { kind: "unit", unitId: balcony.id }, status: "broken" },
    ]);
    expect(lit.riserLit).toBe(true);
    expect(lit.litUnits.map((u) => u.role)).toEqual(["affected", "affected"]);
  });

  test("done glows green; cancelled, removed and other buildings' tickets leave it dark", () => {
    const doneLit = lightingFor(front, [ticket({ status: "done" })]);
    expect(doneLit.marks).toEqual([{ part: { kind: "unit", unitId: studio.id }, status: "done" }]);
    const dark = lightingFor(front, [
      ticket({ status: "cancelled" }),
      ticket({ removed: true }),
      ticket({ building_id: "bld-elsewhere" }),
    ]);
    expect(dark).toEqual({ marks: [], litUnits: [], riserLit: false });
  });

  test("a building-wide ticket lights every flat softly; an open P1 counts as red", () => {
    const lit = lightingFor(front, [
      ticket({ unit_id: null, category: "safety" }),
      ticket({ priority: "P1" }),
    ]);
    expect(lit.marks).toEqual([{ part: { kind: "unit", unitId: studio.id }, status: "broken" }]);
    expect(lit.litUnits).toEqual([
      { unitId: studio.id, role: "affected" },
      { unitId: balcony.id, role: "check" },
    ]);
    expect(
      countsByUnit([ticket({}), ticket({ id: "2" }), ticket({ status: "done" })]).get(studio.id),
    ).toBe(2);
  });
});

test("every data-pack building is laid out with its flats", () => {
  expect(buildings.map((b) => b.name)).toContain("Lindenhof Hinterhaus");
  for (const building of buildings) {
    expect(building.layout.units.map((u) => u.unitId).toSorted()).toEqual(
      building.units.map((u) => u.id).toSorted(),
    );
  }
});
