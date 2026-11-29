// Demo data: cities and buildings in the style of a furnished-apartment portfolio. Every building opens the same
// 3D demo building, so the addresses, counts and times on the cards are illustrative.

export interface City {
  readonly id: string;
  readonly name: string;
  readonly country: string;
  /** [longitude, latitude] */
  readonly centre: readonly [number, number];
}

/** Open tickets by status. Urgent ones are not also counted as open. */
export interface Tickets {
  readonly open: number;
  readonly urgent: number;
}

export interface Building {
  readonly id: string;
  readonly cityId: string;
  readonly name: string;
  readonly district: string;
  readonly address: string;
  readonly position: readonly [number, number];
  readonly tickets: Tickets;
  /** When a guest last reported a problem here, as an ISO timestamp. */
  readonly lastReportAt: string;
}

export const CITIES = [
  { id: "berlin", name: "Berlin", country: "Germany", centre: [13.405, 52.52] },
  { id: "hamburg", name: "Hamburg", country: "Germany", centre: [9.993, 53.551] },
  { id: "munich", name: "Munich", country: "Germany", centre: [11.576, 48.137] },
  { id: "vienna", name: "Vienna", country: "Austria", centre: [16.373, 48.208] },
] as const satisfies readonly City[];

export type DemoCity = (typeof CITIES)[number];
export type CityId = DemoCity["id"];

export const BUILDINGS = [
  {
    id: "linienstrasse",
    cityId: "berlin",
    name: "Linienstraße",
    district: "Mitte",
    address: "Linienstraße 140, 10115 Berlin",
    position: [13.4012, 52.5291],
    tickets: { open: 1, urgent: 1 },
    lastReportAt: "2026-11-29T09:40:00+01:00",
  },
  {
    id: "kastanienallee",
    cityId: "berlin",
    name: "Kastanienallee",
    district: "Prenzlauer Berg",
    address: "Kastanienallee 32, 10435 Berlin",
    position: [13.4087, 52.5378],
    tickets: { open: 0, urgent: 0 },
    lastReportAt: "2026-11-12T16:05:00+01:00",
  },
  {
    id: "graefestrasse",
    cityId: "berlin",
    name: "Graefestraße",
    district: "Kreuzberg",
    address: "Graefestraße 18, 10967 Berlin",
    position: [13.4179, 52.4927],
    tickets: { open: 1, urgent: 0 },
    lastReportAt: "2026-11-28T21:15:00+01:00",
  },
  {
    id: "schanzenviertel",
    cityId: "hamburg",
    name: "Schulterblatt",
    district: "Sternschanze",
    address: "Schulterblatt 58, 20357 Hamburg",
    position: [9.9616, 53.5626],
    tickets: { open: 0, urgent: 0 },
    lastReportAt: "2026-11-03T11:30:00+01:00",
  },
  {
    id: "schellingstrasse",
    cityId: "munich",
    name: "Schellingstraße",
    district: "Maxvorstadt",
    address: "Schellingstraße 24, 80799 München",
    position: [11.5747, 48.1503],
    tickets: { open: 1, urgent: 0 },
    lastReportAt: "2026-11-27T08:20:00+01:00",
  },
  {
    id: "gaertnerplatz",
    cityId: "munich",
    name: "Gärtnerplatz",
    district: "Isarvorstadt",
    address: "Gärtnerplatz 4, 80469 München",
    position: [11.5757, 48.1313],
    tickets: { open: 0, urgent: 0 },
    lastReportAt: "2026-10-30T14:50:00+01:00",
  },
  {
    id: "neubaugasse",
    cityId: "vienna",
    name: "Neubaugasse",
    district: "Neubau",
    address: "Neubaugasse 41, 1070 Wien",
    position: [16.3497, 48.2007],
    tickets: { open: 2, urgent: 1 },
    lastReportAt: "2026-11-29T07:55:00+01:00",
  },
  {
    id: "praterstrasse",
    cityId: "vienna",
    name: "Praterstraße",
    district: "Leopoldstadt",
    address: "Praterstraße 15, 1020 Wien",
    position: [16.3853, 48.2148],
    tickets: { open: 0, urgent: 0 },
    lastReportAt: "2026-11-18T19:10:00+01:00",
  },
] as const satisfies readonly Building[];

export type DemoBuilding = (typeof BUILDINGS)[number];
export type BuildingId = DemoBuilding["id"];

export function cityOf(cityId: CityId): DemoCity {
  return CITIES.find((city) => city.id === cityId) ?? CITIES[0];
}

export function buildingOf(buildingId: BuildingId): DemoBuilding {
  return BUILDINGS.find((building) => building.id === buildingId) ?? BUILDINGS[0];
}

export function buildingsIn(cityId: CityId) {
  return BUILDINGS.filter((building) => building.cityId === cityId);
}

/** The tickets of every building in a city, added up. */
export function cityTickets(cityId: CityId): Tickets {
  return buildingsIn(cityId).reduce(
    (sum, building) => ({
      open: sum.open + building.tickets.open,
      urgent: sum.urgent + building.tickets.urgent,
    }),
    { open: 0, urgent: 0 },
  );
}

export type TicketStatus = "urgent" | "open" | "clear";

/** The worst status among the tickets: urgent beats open. A dot's ring shows it. */
export function ticketStatus(tickets: Tickets): TicketStatus {
  if (tickets.urgent > 0) return "urgent";
  return tickets.open > 0 ? "open" : "clear";
}

/** "1 urgent, 2 open", or "No open tickets". */
export function ticketSummary(tickets: Tickets) {
  const parts = [
    ...(tickets.urgent > 0 ? [`${tickets.urgent} urgent`] : []),
    ...(tickets.open > 0 ? [`${tickets.open} open`] : []),
  ];
  return parts.length > 0 ? parts.join(", ") : "No open tickets";
}

const reportTime = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Europe/Berlin",
});

/** An absolute time in Berlin, so the demo data does not go stale: "29 Nov, 09:40". */
export function formatReportTime(iso: string) {
  return reportTime.format(new Date(iso));
}

/** Squared distance on a flat projection, scaled for latitude. Good enough to compare places within Europe. */
function distance(a: readonly [number, number], b: readonly [number, number]) {
  const scale = Math.cos((((a[1] + b[1]) / 2) * Math.PI) / 180);
  return ((a[0] - b[0]) * scale) ** 2 + (a[1] - b[1]) ** 2;
}

/** The city closest to a point, for a map zoomed in by hand rather than through a pin. */
export function nearestCity(point: readonly [number, number]): CityId {
  return CITIES.reduce((best, city) =>
    distance(city.centre, point) < distance(best.centre, point) ? city : best,
  ).id;
}

/** The building closest to a point, or undefined when none is within `radius` degrees. */
export function nearestBuilding(
  point: readonly [number, number],
  radius: number,
): BuildingId | undefined {
  const [closest] = BUILDINGS.toSorted(
    (a, b) => distance(a.position, point) - distance(b.position, point),
  );
  return closest && distance(closest.position, point) <= radius ** 2 ? closest.id : undefined;
}
