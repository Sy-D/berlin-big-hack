import { expect, test } from "bun:test";
import {
  createIndex,
  facetOptions,
  filterChips,
  type Filters,
  highlight,
  NO_FILTERS,
  removeChip,
  search,
  setFacet,
} from "@/components/search/engine";
import type { Ticket } from "./api";
import { buildings } from "./buildings-layout";
import { caretakerPortfolio } from "./search";

// Klaus Becker's two Lindenhof buildings from the generated layout, with tickets as the case brain returns them.
function required<Value>(value: Value | undefined, what: string): Value {
  if (value === undefined) throw new Error(`The generated layouts have no ${what}`);
  return value;
}
const front = required(
  buildings.find((b) => b.name === "Lindenhof Vorderhaus"),
  "Vorderhaus",
);
const back = required(
  buildings.find((b) => b.name === "Lindenhof Hinterhaus"),
  "Hinterhaus",
);
const unit = (label: string) =>
  required(
    [...front.units, ...back.units].find((candidate) => candidate.label === label),
    label,
  ).id;

function ticket(id: string, overrides: Partial<Ticket>): Ticket {
  return {
    id,
    title: "Heating",
    building_id: front.id,
    hausmeister_id: "hm-lindenhof",
    status: "open",
    category: "heating_hot_water",
    priority: "P3",
    unit_id: null,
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

const tickets = [
  ticket("hmt-done", {
    title: "Key box code did not work",
    category: "access",
    status: "done",
    unit_id: unit("Studio 11"),
  }),
  ticket("hmt-hot", {
    title: "No hot water in the shower",
    priority: "P1",
    unit_id: unit("Studio 11"),
  }),
  ticket("hmt-cold", {
    title: "Radiator stays cold",
    priority: "P2",
    status: "blocked",
    unit_id: unit("Balcony 21"),
  }),
  ticket("hmt-wifi", {
    title: "Wi-Fi drops every few minutes",
    category: "wifi",
    status: "waiting",
    building_id: back.id,
    unit_id: unit("Loft 31"),
  }),
  ticket("hmt-stairs", {
    title: "Stairwell light is out",
    category: "broken_item",
    priority: "P4",
    building_id: back.id,
  }),
  ticket("hmt-gone", {
    title: "Mice in the cellar",
    category: "pests",
    building_id: back.id,
    unit_id: unit("Loft 31"),
    removed: true,
  }),
];
const index = createIndex(caretakerPortfolio([front, back], tickets));

function ids(query: string, filters: Filters = NO_FILTERS) {
  return Object.fromEntries(
    search(index, query, filters).map((group) => [group.kind, group.hits.map((hit) => hit.id)]),
  );
}

test("a unit name finds the unit and its tickets, open and urgent first", () => {
  expect(ids("studio")).toEqual({ unit: [unit("Studio 11")], ticket: ["hmt-hot", "hmt-done"] });
});

test("status Open narrows tickets and keeps only the places with an open ticket", () => {
  const open = setFacet(index, NO_FILTERS, "status", ["open"]);
  expect(ids("studio", open)).toEqual({ unit: [unit("Studio 11")], ticket: ["hmt-hot"] });
  // Loft 31's only ticket waits on someone, so the loft drops out.
  expect(ids("loft", open)).toEqual({});
});

test("the building filter narrows every kind", () => {
  expect(ids("", setFacet(index, NO_FILTERS, "building", [back.id]))).toEqual({
    building: [back.id],
    unit: [unit("Garden Flat 02"), unit("Loft 31")],
    ticket: ["hmt-wifi", "hmt-stairs"],
  });
});

test("removed tickets are left out, and their problem does not become a filter", () => {
  expect(ids("mice")).toEqual({});
  expect(facetOptions(index, "", NO_FILTERS, "problem")).toEqual([
    { value: "access", label: "Access", count: 1 },
    { value: "broken_item", label: "Broken item", count: 1 },
    { value: "heating_hot_water", label: "Heating or hot water", count: 2 },
    { value: "wifi", label: "Wi-Fi", count: 1 },
  ]);
});

test("each option counts the tickets it would leave with the other filters applied", () => {
  const open = setFacet(index, NO_FILTERS, "status", ["open"]);
  expect(
    facetOptions(index, "", open, "urgency").map((option) => [option.value, option.count]),
  ).toEqual([
    ["P1", 1],
    ["P2", 0],
    ["P3", 0],
    ["P4", 1],
  ]);
});

test("badges carry the 3D glow: red for blocked or an open P1, amber otherwise", () => {
  const hits = search(index, "", NO_FILTERS).flatMap((group) => group.hits);
  const badge = (id: string) => hits.find((hit) => hit.id === id)?.badge;
  expect(badge(unit("Studio 11"))).toEqual({ label: "1 open", tone: "broken" });
  expect(badge(unit("Loft 31"))).toEqual({ label: "1 open", tone: "attention" });
  expect(badge(unit("Garden Flat 02"))).toBeNull();
  expect(badge("hmt-wifi")).toEqual({ label: "Waiting", tone: "waiting" });
  expect(badge("hmt-stairs")).toEqual({ label: "Open", tone: "attention" });
});

test("a ticket for the whole building says so", () => {
  const stairs = search(index, "stairwell", NO_FILTERS)[0]?.hits[0];
  expect(stairs?.detail).toBe("P4 · Whole building · Lindenhof Hinterhaus");
});

test("the words a chosen hit leaves in the field find that hit again", () => {
  for (const group of search(index, "", NO_FILTERS)) {
    for (const hit of group.hits) {
      const again = search(index, hit.textValue, NO_FILTERS).flatMap((found) => found.hits);
      expect(again.some((found) => found.kind === hit.kind && found.id === hit.id)).toBe(true);
    }
  }
});

test("chips name each chosen value and remove only themselves", () => {
  let filters = setFacet(index, NO_FILTERS, "status", ["blocked", "open"]);
  filters = setFacet(index, filters, "building", [front.id]);
  expect(filterChips(index, filters).map((chip) => chip.label)).toEqual([
    "Building: Lindenhof Vorderhaus",
    "Status: Open",
    "Status: Blocked",
  ]);
  filters = removeChip(index, filters, { facet: "status", value: "open" });
  expect(filters).toEqual({ ...NO_FILTERS, building: [front.id], status: ["blocked"] });
});

test("matching folds accents and ß and highlights the start of each matched word", () => {
  expect(highlight("Straße 3", "strasse")).toEqual([
    { text: "Straße", match: true },
    { text: " 3", match: false },
  ]);
  expect(highlight("Studio 11", "stu 1")).toEqual([
    { text: "Stu", match: true },
    { text: "dio ", match: false },
    { text: "1", match: true },
    { text: "1", match: false },
  ]);
});
