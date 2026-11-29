// Matching, filters, facet counts, chips and highlighting for the search above the 3D building. Pure: the page hands
// in a portfolio (buildings, their units and tickets) and gets result groups back.

export const FACETS = ["building", "status", "problem", "urgency"] as const;
export type Facet = (typeof FACETS)[number];
export const FACET_LABEL = {
  building: "Building",
  status: "Status",
  problem: "Problem",
  urgency: "Urgency",
} as const satisfies Record<Facet, string>;

/** Facets whose values are ticket fields; the building facet narrows every kind. */
type TicketFacet = Exclude<Facet, "building">;

/** The chosen values of each facet; an empty list leaves that facet open. */
export interface Filters {
  readonly building: readonly string[];
  readonly status: readonly string[];
  readonly problem: readonly string[];
  readonly urgency: readonly string[];
}
export const NO_FILTERS: Filters = { building: [], status: [], problem: [], urgency: [] };

export const RESULT_KINDS = ["building", "unit", "ticket"] as const;
export type ResultKind = (typeof RESULT_KINDS)[number];
const KIND_LABEL = {
  building: "Buildings",
  unit: "Units",
  ticket: "Tickets",
} as const satisfies Record<ResultKind, string>;

/** What `onSelect` hands the page: a building, a unit (the camera frames it) or a ticket (and its unit). */
export interface SearchSelection {
  readonly kind: ResultKind;
  readonly id: string;
}

/** Matches the 3D glow: broken is red (blocked, or an open P1), attention amber, waiting grey, done hollow. */
export type Tone = "broken" | "attention" | "waiting" | "done";

export interface Choice {
  readonly value: string;
  readonly label: string;
}

export interface SearchUnit {
  readonly id: string;
  readonly label: string;
}

export interface SearchBuilding {
  readonly id: string;
  readonly name: string;
  readonly units: readonly SearchUnit[];
}

export interface SearchTicket {
  readonly id: string;
  readonly title: string;
  readonly buildingId: string;
  /** `null` for work on the whole building. */
  readonly unitId: string | null;
  readonly status: string;
  readonly problem: string;
  readonly urgency: string;
  /** Still to do: counts as open. */
  readonly active: boolean;
  readonly tone: Tone;
  readonly updatedAt: string;
}

export interface Portfolio {
  readonly buildings: readonly SearchBuilding[];
  readonly tickets: readonly SearchTicket[];
  /** The values of each ticket facet, in menu order; urgency runs from most to least urgent. */
  readonly choices: Readonly<Record<TicketFacet, readonly Choice[]>>;
}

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
  readonly building: SearchBuilding;
  /** Open first, most urgent first. */
  readonly tickets: readonly SearchTicket[];
}

interface Entry<T> {
  readonly item: T;
  readonly words: readonly string[];
}

export interface SearchIndex {
  readonly portfolio: Portfolio;
  readonly buildings: readonly Entry<SearchBuilding>[];
  readonly units: readonly Entry<UnitEntry>[];
  readonly tickets: readonly Entry<SearchTicket>[];
  readonly buildingById: ReadonlyMap<string, SearchBuilding>;
  readonly unitById: ReadonlyMap<string, UnitEntry>;
  readonly labels: Readonly<Record<TicketFacet, ReadonlyMap<string, string>>>;
}

/** Lower case, without accents, ß as ss: "Straße" and "strasse" find the same building. */
export function fold(text: string) {
  return text.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replaceAll("ß", "ss");
}

const WORD = /[\p{L}\p{N}]+/gu;

function words(text: string) {
  return fold(text).match(WORD) ?? [];
}

/** Every token starts some word. "Loft 3" finds "Loft 31" and "Loft 3", "Loft 31" not "Loft 3". */
function matches(entryWords: readonly string[], tokens: readonly string[]) {
  return tokens.every((token) => entryWords.some((word) => word.startsWith(token)));
}

const labelMap = (choices: readonly Choice[]) =>
  new Map(choices.map((choice) => [choice.value, choice.label]));

export function createIndex(portfolio: Portfolio): SearchIndex {
  const labels = {
    status: labelMap(portfolio.choices.status),
    problem: labelMap(portfolio.choices.problem),
    urgency: labelMap(portfolio.choices.urgency),
  };
  const urgencyRank = new Map(
    portfolio.choices.urgency.map((choice, rank) => [choice.value, rank]),
  );
  const byPriority = (a: SearchTicket, b: SearchTicket) =>
    Number(!a.active) - Number(!b.active) ||
    (urgencyRank.get(a.urgency) ?? Infinity) - (urgencyRank.get(b.urgency) ?? Infinity) ||
    b.updatedAt.localeCompare(a.updatedAt);
  const tickets = portfolio.tickets.toSorted(byPriority);
  const buildingById = new Map(portfolio.buildings.map((building) => [building.id, building]));
  const units = portfolio.buildings.flatMap((building) =>
    building.units.map((unit): UnitEntry => ({
      id: unit.id,
      label: unit.label,
      building,
      tickets: tickets.filter((ticket) => ticket.unitId === unit.id),
    })),
  );
  const unitById = new Map(units.map((unit) => [unit.id, unit]));
  return {
    portfolio,
    labels,
    buildingById,
    unitById,
    buildings: portfolio.buildings.map((building) => ({
      item: building,
      words: words(building.name),
    })),
    units: units.map((unit) => ({
      item: unit,
      words: words(`${unit.label} ${unit.building.name}`),
    })),
    tickets: tickets.map((ticket) => ({
      item: ticket,
      words: words(
        [
          ticket.title,
          labels.problem.get(ticket.problem) ?? ticket.problem,
          labels.status.get(ticket.status) ?? ticket.status,
          ticket.urgency,
          ticket.unitId ? (unitById.get(ticket.unitId)?.label ?? "") : "",
          buildingById.get(ticket.buildingId)?.name ?? "",
        ].join(" "),
      ),
    })),
  };
}

/** The worst tone among a unit's open tickets, or `null` when nothing is open. */
export function unitTone(unit: UnitEntry): Tone | null {
  const open = unit.tickets.filter((ticket) => ticket.active);
  if (open.some((ticket) => ticket.tone === "broken")) return "broken";
  return open.length > 0 ? "attention" : null;
}

export interface UnitSummary {
  readonly id: string;
  readonly label: string;
  readonly buildingName: string;
  readonly tone: Tone | null;
  /** Open tickets, most urgent first. */
  readonly open: readonly {
    readonly id: string;
    readonly title: string;
    readonly detail: string;
    readonly tone: Tone;
  }[];
}

/** What the hover card on a flat shows. */
export function unitSummary(index: SearchIndex, unitId: string): UnitSummary | undefined {
  const unit = index.unitById.get(unitId);
  if (!unit) return undefined;
  return {
    id: unit.id,
    label: unit.label,
    buildingName: unit.building.name,
    tone: unitTone(unit),
    open: unit.tickets
      .filter((ticket) => ticket.active)
      .map((ticket) => ({
        id: ticket.id,
        title: ticket.title,
        detail: `${ticket.urgency} · ${index.labels.status.get(ticket.status) ?? ticket.status}`,
        tone: ticket.tone,
      })),
  };
}

function hasTicketFacet(filters: Filters) {
  return filters.status.length > 0 || filters.problem.length > 0 || filters.urgency.length > 0;
}

const inPlace = (buildingId: string, filters: Filters) =>
  filters.building.length === 0 || filters.building.includes(buildingId);

function ticketPasses(ticket: SearchTicket, filters: Filters) {
  return (
    inPlace(ticket.buildingId, filters) &&
    (filters.status.length === 0 || filters.status.includes(ticket.status)) &&
    (filters.problem.length === 0 || filters.problem.includes(ticket.problem)) &&
    (filters.urgency.length === 0 || filters.urgency.includes(ticket.urgency))
  );
}

/**
 * The building facet narrows every kind. Status, problem and urgency narrow tickets; a building or unit is kept while
 * one of its tickets still passes, so "Loft" with status Open lists only the lofts with an open ticket.
 */
function placePasses(tickets: readonly SearchTicket[], filters: Filters) {
  return !hasTicketFacet(filters) || tickets.some((ticket) => ticketPasses(ticket, filters));
}

function openBadge(tickets: readonly SearchTicket[], tone: Tone | null): SearchHit["badge"] {
  const open = tickets.filter((ticket) => ticket.active).length;
  return open > 0 && tone ? { label: `${open} open`, tone } : null;
}

function plural(count: number, word: string) {
  return `${count} ${word}${count === 1 ? "" : "s"}`;
}

const GROUP_SIZE = 4;

function group(kind: ResultKind, hits: readonly SearchHit[]): ResultGroup {
  return { kind, label: KIND_LABEL[kind], total: hits.length, hits: hits.slice(0, GROUP_SIZE) };
}

export function search(index: SearchIndex, query: string, filters: Filters): ResultGroup[] {
  const tokens = words(query);
  const ticketsOf = (buildingId: string) =>
    index.tickets.filter((entry) => entry.item.buildingId === buildingId).map(({ item }) => item);

  const buildings = index.buildings
    .filter(
      ({ item, words: entryWords }) =>
        matches(entryWords, tokens) &&
        inPlace(item.id, filters) &&
        placePasses(ticketsOf(item.id), filters),
    )
    .map(({ item }): SearchHit => {
      const tickets = ticketsOf(item.id);
      const broken = tickets.some((ticket) => ticket.active && ticket.tone === "broken");
      return {
        kind: "building",
        id: item.id,
        title: item.name,
        textValue: item.name,
        detail: plural(item.units.length, "unit"),
        badge: openBadge(tickets, broken ? "broken" : "attention"),
      };
    });

  const units = index.units
    .filter(
      ({ item, words: entryWords }) =>
        matches(entryWords, tokens) &&
        inPlace(item.building.id, filters) &&
        placePasses(item.tickets, filters),
    )
    .map(({ item }): SearchHit => ({
      kind: "unit",
      id: item.id,
      title: item.label,
      textValue: `${item.label}, ${item.building.name}`,
      detail: item.building.name,
      badge: openBadge(item.tickets, unitTone(item)),
    }));

  const tickets = index.tickets
    .filter(
      ({ item, words: entryWords }) => matches(entryWords, tokens) && ticketPasses(item, filters),
    )
    .map(({ item }): SearchHit => {
      const unit = item.unitId ? index.unitById.get(item.unitId)?.label : "Whole building";
      const building = index.buildingById.get(item.buildingId)?.name;
      return {
        kind: "ticket",
        id: item.id,
        title: item.title,
        textValue: item.title,
        detail: [item.urgency, unit, building].filter(Boolean).join(" · "),
        badge: { label: index.labels.status.get(item.status) ?? item.status, tone: item.tone },
      };
    });

  return [group("building", buildings), group("unit", units), group("ticket", tickets)].filter(
    (result) => result.total > 0,
  );
}

export interface FacetOption extends Choice {
  /** Tickets that match the query and every other facet with this option chosen. */
  readonly count: number;
}

function facetChoices(index: SearchIndex, facet: Facet): readonly Choice[] {
  if (facet === "building") {
    return index.portfolio.buildings.map((building) => ({
      value: building.id,
      label: building.name,
    }));
  }
  return index.portfolio.choices[facet];
}

/** Sets one facet, keeping its values in menu order. */
export function setFacet(
  index: SearchIndex,
  filters: Filters,
  facet: Facet,
  values: readonly string[],
): Filters {
  const ordered = facetChoices(index, facet)
    .map((choice) => choice.value)
    .filter((value) => values.includes(value));
  return { ...filters, [facet]: ordered };
}

export function facetOptions(
  index: SearchIndex,
  query: string,
  filters: Filters,
  facet: Facet,
): FacetOption[] {
  const tokens = words(query);
  const matching = index.tickets.filter((entry) => matches(entry.words, tokens));
  return facetChoices(index, facet).map((choice) => {
    const narrowed: Filters = { ...filters, [facet]: [choice.value] };
    return {
      ...choice,
      count: matching.filter((entry) => ticketPasses(entry.item, narrowed)).length,
    };
  });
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
    const labels = labelMap(facetChoices(index, facet));
    return filters[facet].map((value) => ({
      key: `${facet}:${value}`,
      facet,
      value,
      label: `${FACET_LABEL[facet]}: ${labels.get(value) ?? value}`,
    }));
  });
}

export function removeChip(
  index: SearchIndex,
  filters: Filters,
  chip: Pick<FilterChip, "facet" | "value">,
): Filters {
  return setFacet(
    index,
    filters,
    chip.facet,
    filters[chip.facet].filter((value) => value !== chip.value),
  );
}

export interface Segment {
  readonly text: string;
  readonly match: boolean;
}

/** Splits `text` so the start of each word a query token matches can be highlighted. */
export function highlight(text: string, query: string): Segment[] {
  const tokens = words(query);
  if (tokens.length === 0) return [{ text, match: false }];
  const segments: Segment[] = [];
  let last = 0;
  for (const found of text.matchAll(WORD)) {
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
