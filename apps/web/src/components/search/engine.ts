import {
  type Building,
  type City,
  type Portfolio,
  PROBLEM_LABEL,
  PROBLEMS,
  type Problem,
  STATUS_LABEL,
  type Ticket,
  TICKET_STATUSES,
  type TicketStatus,
  unitId,
  URGENCIES,
  URGENCY_LABEL,
  type Urgency,
} from "./data";

export const FACETS = ["city", "building", "status", "problem", "urgency"] as const;
export type Facet = (typeof FACETS)[number];
export const FACET_LABEL = {
  city: "City",
  building: "Building",
  status: "Status",
  problem: "Problem",
  urgency: "Urgency",
} as const satisfies Record<Facet, string>;

export interface Filters {
  readonly city: readonly string[];
  readonly building: readonly string[];
  readonly status: readonly TicketStatus[];
  readonly problem: readonly Problem[];
  readonly urgency: readonly Urgency[];
}
export const NO_FILTERS: Filters = { city: [], building: [], status: [], problem: [], urgency: [] };

export const RESULT_KINDS = ["city", "building", "unit", "ticket"] as const;
export type ResultKind = (typeof RESULT_KINDS)[number];
const KIND_LABEL = {
  city: "Cities",
  building: "Buildings",
  unit: "Units",
  ticket: "Tickets",
} as const satisfies Record<ResultKind, string>;

/** What `onSelect` hands the landing page: enough to fly the camera to a city, a building, a unit or a ticket's unit. */
export interface SearchSelection {
  readonly kind: ResultKind;
  readonly id: string;
}

export type Tone = "attention" | "progress" | "waiting" | "done";

export interface SearchHit extends SearchSelection {
  /** The words in bold; matched words are highlighted. */
  readonly title: string;
  /** What the field shows once the hit is chosen; searching for it finds the hit again. */
  readonly textValue: string;
  readonly detail: string;
  readonly badge: { readonly label: string; readonly tone: Tone } | null;
}

export interface ResultGroup {
  readonly kind: ResultKind;
  readonly label: string;
  /** All matches, of which `hits` shows the first few. */
  readonly total: number;
  readonly hits: readonly SearchHit[];
}

export interface UnitEntry {
  readonly id: string;
  readonly label: string;
  readonly building: Building;
  readonly city: City;
  readonly tickets: readonly Ticket[];
}

interface Entry<T> {
  readonly item: T;
  readonly words: readonly string[];
}

export interface SearchIndex {
  readonly cities: readonly Entry<City>[];
  readonly buildings: readonly Entry<Building>[];
  readonly units: readonly Entry<UnitEntry>[];
  readonly tickets: readonly Entry<Ticket>[];
  readonly unitById: ReadonlyMap<string, UnitEntry>;
  readonly cityById: ReadonlyMap<string, City>;
  readonly buildingById: ReadonlyMap<string, Building>;
}

/** Lower case, without accents, ß as ss: "Straße" and "strasse" find the same building. */
export function fold(text: string) {
  return text.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replaceAll("ß", "ss");
}

const WORD = /[\p{L}\p{N}]+/gu;

function words(text: string) {
  return fold(text).match(WORD) ?? [];
}

export function tokenize(query: string) {
  return words(query);
}

/** Every token starts some word. "Unit 4" finds "Unit 4" but not "Unit 14". */
function matches(entryWords: readonly string[], tokens: readonly string[]) {
  return tokens.every((token) => entryWords.some((word) => word.startsWith(token)));
}

export function createIndex(portfolio: Portfolio): SearchIndex {
  const cityById = new Map(portfolio.cities.map((city) => [city.id, city]));
  const buildingById = new Map(portfolio.buildings.map((building) => [building.id, building]));
  const units = portfolio.buildings.flatMap((building) => {
    const city = cityById.get(building.cityId);
    if (!city) return [];
    return building.units.map((number) => {
      const id = unitId(building.id, number);
      return {
        id,
        label: `Unit ${number}`,
        building,
        city,
        tickets: portfolio.tickets.filter((ticket) => ticket.unitId === id),
      };
    });
  });
  const unitById = new Map(units.map((unit) => [unit.id, unit]));
  return {
    cityById,
    buildingById,
    unitById,
    cities: portfolio.cities.map((city) => ({ item: city, words: words(city.name) })),
    buildings: portfolio.buildings.map((building) => ({
      item: building,
      words: words(`${building.name} ${cityById.get(building.cityId)?.name ?? ""}`),
    })),
    units: units.map((unit) => ({
      item: unit,
      words: words(`${unit.label} ${unit.building.name} ${unit.city.name}`),
    })),
    tickets: portfolio.tickets.map((ticket) => {
      const unit = unitById.get(ticket.unitId);
      return {
        item: ticket,
        words: words(
          `${ticket.id} ${ticket.title} ${PROBLEM_LABEL[ticket.problem]} ${STATUS_LABEL[ticket.status]} ${
            unit ? `${unit.label} ${unit.building.name} ${unit.city.name}` : ""
          }`,
        ),
      };
    }),
  };
}

export const isOpenTicket = (ticket: Ticket) => ticket.status !== "fixed";

/** A unit is ready for the next guest while no urgent problem is still open. */
export function isGuestReady(unit: UnitEntry) {
  return !unit.tickets.some((ticket) => isOpenTicket(ticket) && ticket.urgency === "high");
}

function hasTicketFacet(filters: Filters) {
  return filters.status.length > 0 || filters.problem.length > 0 || filters.urgency.length > 0;
}

function inPlace(index: SearchIndex, buildingId: string, filters: Filters) {
  const building = index.buildingById.get(buildingId);
  if (!building) return false;
  return (
    (filters.city.length === 0 || filters.city.includes(building.cityId)) &&
    (filters.building.length === 0 || filters.building.includes(building.id))
  );
}

function ticketPasses(index: SearchIndex, ticket: Ticket, filters: Filters) {
  const unit = index.unitById.get(ticket.unitId);
  return (
    unit !== undefined &&
    inPlace(index, unit.building.id, filters) &&
    (filters.status.length === 0 || filters.status.includes(ticket.status)) &&
    (filters.problem.length === 0 || filters.problem.includes(ticket.problem)) &&
    (filters.urgency.length === 0 || filters.urgency.includes(ticket.urgency))
  );
}

/**
 * City and building narrow every kind. Status, problem and urgency narrow tickets; a place is kept while one of its
 * tickets still passes, so "Unit 4" with status Open lists only the units with an open ticket.
 */
function placePasses(index: SearchIndex, tickets: readonly Ticket[], filters: Filters) {
  return !hasTicketFacet(filters) || tickets.some((ticket) => ticketPasses(index, ticket, filters));
}

const URGENCY_RANK = { high: 0, medium: 1, low: 2 } as const satisfies Record<Urgency, number>;

function byPriority(a: Ticket, b: Ticket) {
  return (
    Number(!isOpenTicket(a)) - Number(!isOpenTicket(b)) ||
    URGENCY_RANK[a.urgency] - URGENCY_RANK[b.urgency] ||
    b.openedAt.localeCompare(a.openedAt)
  );
}

const STATUS_TONE = {
  open: "attention",
  technician: "progress",
  guest: "waiting",
  fixed: "done",
} as const satisfies Record<TicketStatus, Tone>;

function openBadge(count: number): SearchHit["badge"] {
  return count > 0 ? { label: `${count} open`, tone: "attention" } : null;
}

function plural(count: number, word: string) {
  return `${count} ${word}${count === 1 ? "" : "s"}`;
}

const GROUP_SIZE = 4;

function group(kind: ResultKind, hits: readonly SearchHit[]): ResultGroup {
  return { kind, label: KIND_LABEL[kind], total: hits.length, hits: hits.slice(0, GROUP_SIZE) };
}

export function search(index: SearchIndex, query: string, filters: Filters): ResultGroup[] {
  const tokens = tokenize(query);
  const unitsOf = (test: (unit: UnitEntry) => boolean) =>
    index.units.filter((entry) => test(entry.item)).map((entry) => entry.item);

  const cities = index.cities
    .filter(({ item, words: entryWords }) => {
      if (!matches(entryWords, tokens)) return false;
      const units = unitsOf(
        (unit) => unit.city.id === item.id && inPlace(index, unit.building.id, filters),
      );
      return (
        units.length > 0 &&
        placePasses(
          index,
          units.flatMap((unit) => unit.tickets),
          filters,
        )
      );
    })
    .map(({ item }): SearchHit => {
      const units = unitsOf((unit) => unit.city.id === item.id);
      const buildings = new Set(units.map((unit) => unit.building.id)).size;
      return {
        kind: "city",
        id: item.id,
        title: item.name,
        textValue: item.name,
        detail: plural(buildings, "building"),
        badge: openBadge(units.flatMap((unit) => unit.tickets).filter(isOpenTicket).length),
      };
    });

  const buildings = index.buildings
    .filter(
      ({ item, words: entryWords }) =>
        matches(entryWords, tokens) &&
        inPlace(index, item.id, filters) &&
        placePasses(
          index,
          unitsOf((unit) => unit.building.id === item.id).flatMap((unit) => unit.tickets),
          filters,
        ),
    )
    .map(({ item }): SearchHit => {
      const units = unitsOf((unit) => unit.building.id === item.id);
      return {
        kind: "building",
        id: item.id,
        title: item.name,
        textValue: item.name,
        detail: `${index.cityById.get(item.cityId)?.name ?? ""} · ${plural(units.length, "unit")}`,
        badge: openBadge(units.flatMap((unit) => unit.tickets).filter(isOpenTicket).length),
      };
    });

  const units = index.units
    .filter(
      ({ item, words: entryWords }) =>
        matches(entryWords, tokens) &&
        inPlace(index, item.building.id, filters) &&
        placePasses(index, item.tickets, filters),
    )
    .map(({ item }): SearchHit => {
      const open = item.tickets.filter(isOpenTicket).length;
      return {
        kind: "unit",
        id: item.id,
        title: item.label,
        textValue: `${item.label}, ${item.building.name}`,
        detail: `${item.building.name} · ${item.city.name}`,
        badge: openBadge(open) ?? { label: "Guest-ready", tone: "done" },
      };
    });

  const tickets = index.tickets
    .filter(
      ({ item, words: entryWords }) =>
        matches(entryWords, tokens) && ticketPasses(index, item, filters),
    )
    .map(({ item }) => item)
    .toSorted(byPriority)
    .map((ticket): SearchHit => {
      const unit = index.unitById.get(ticket.unitId);
      return {
        kind: "ticket",
        id: ticket.id,
        title: ticket.title,
        textValue: ticket.title,
        detail: `${ticket.id} · ${unit ? `${unit.label} · ${unit.building.name}` : ""}`,
        badge: { label: STATUS_LABEL[ticket.status], tone: STATUS_TONE[ticket.status] },
      };
    });

  return [
    group("city", cities),
    group("building", buildings),
    group("unit", units),
    group("ticket", tickets),
  ].filter((result) => result.total > 0);
}

export interface FacetOption {
  readonly value: string;
  readonly label: string;
  /** Tickets that match the query and every other facet with this option chosen. */
  readonly count: number;
}

function withFacet(filters: Filters, facet: Facet, values: readonly string[]): Filters {
  switch (facet) {
    case "city":
      return { ...filters, city: values };
    case "building":
      return { ...filters, building: values };
    case "status":
      return { ...filters, status: TICKET_STATUSES.filter((status) => values.includes(status)) };
    case "problem":
      return { ...filters, problem: PROBLEMS.filter((problem) => values.includes(problem)) };
    case "urgency":
      return { ...filters, urgency: URGENCIES.filter((urgency) => values.includes(urgency)) };
  }
}

function facetChoices(index: SearchIndex, facet: Facet) {
  switch (facet) {
    case "city":
      return index.cities.map(({ item }) => ({ value: item.id, label: item.name }));
    case "building":
      return index.buildings.map(({ item }) => ({ value: item.id, label: item.name }));
    case "status":
      return TICKET_STATUSES.map((value) => ({ value, label: STATUS_LABEL[value] }));
    case "problem":
      return PROBLEMS.map((value) => ({ value, label: PROBLEM_LABEL[value] }));
    case "urgency":
      return URGENCIES.map((value) => ({ value, label: URGENCY_LABEL[value] }));
  }
}

export function facetOptions(
  index: SearchIndex,
  query: string,
  filters: Filters,
  facet: Facet,
): FacetOption[] {
  const tokens = tokenize(query);
  const matching = index.tickets.filter((entry) => matches(entry.words, tokens));
  return facetChoices(index, facet).map((choice) => {
    const narrowed = withFacet(filters, facet, [choice.value]);
    return {
      ...choice,
      count: matching.filter((entry) => ticketPasses(index, entry.item, narrowed)).length,
    };
  });
}

export function selectedValues(filters: Filters, facet: Facet): readonly string[] {
  return filters[facet];
}

export function setFacet(filters: Filters, facet: Facet, values: readonly string[]): Filters {
  return withFacet(filters, facet, values);
}

export interface FilterChip {
  readonly key: string;
  readonly facet: Facet;
  readonly value: string;
  /** "Status: Open". */
  readonly label: string;
}

export function filterChips(index: SearchIndex, filters: Filters): FilterChip[] {
  return FACETS.flatMap((facet) => {
    const labels = new Map(
      facetChoices(index, facet).map((choice) => [choice.value, choice.label]),
    );
    return selectedValues(filters, facet).map((value) => ({
      key: `${facet}:${value}`,
      facet,
      value,
      label: `${FACET_LABEL[facet]}: ${labels.get(value) ?? value}`,
    }));
  });
}

export function removeChip(filters: Filters, chip: Pick<FilterChip, "facet" | "value">): Filters {
  return setFacet(
    filters,
    chip.facet,
    selectedValues(filters, chip.facet).filter((value) => value !== chip.value),
  );
}

export interface Segment {
  readonly text: string;
  readonly match: boolean;
}

/** Splits `text` so the start of each word a query token matches can be highlighted. */
export function highlight(text: string, query: string): Segment[] {
  const tokens = tokenize(query);
  if (tokens.length === 0) return [{ text, match: false }];
  const segments: Segment[] = [];
  let last = 0;
  for (const found of text.matchAll(/[\p{L}\p{N}]+/gu)) {
    const word = found[0];
    const start = found.index;
    const length = matchedLength(word, tokens);
    if (length === 0) continue;
    if (start > last) segments.push({ text: text.slice(last, start), match: false });
    segments.push({ text: text.slice(start, start + length), match: true });
    last = start + length;
  }
  if (last < text.length) segments.push({ text: text.slice(last), match: false });
  return segments;
}

/** How many characters of `word` the longest matching token covers, counted in the original spelling. */
function matchedLength(word: string, tokens: readonly string[]) {
  const folded = fold(word);
  const token = tokens
    .filter((candidate) => folded.startsWith(candidate))
    .toSorted((a, b) => b.length - a.length)[0];
  if (!token) return 0;
  let covered = 0;
  let length = 0;
  for (const char of word) {
    if (covered >= token.length) break;
    covered += fold(char).length;
    length += char.length;
  }
  return length;
}
