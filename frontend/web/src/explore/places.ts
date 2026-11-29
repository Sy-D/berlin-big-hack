// Demo data: cities and buildings in the style of a furnished-apartment portfolio. Every building opens the same
// 3D demo building, so the counts on the cards are illustrative.

export interface City {
  readonly id: string;
  readonly name: string;
  readonly country: string;
  /** [longitude, latitude] */
  readonly centre: readonly [number, number];
  /** Which side of its dot the name sits on the globe, so neighbouring cities do not cover each other. */
  readonly side: "left" | "right";
}

export interface Building {
  readonly id: string;
  readonly cityId: string;
  readonly name: string;
  readonly district: string;
  readonly position: readonly [number, number];
  readonly openReports: number;
}

export const CITIES = [
  { id: "berlin", name: "Berlin", country: "Germany", centre: [13.405, 52.52], side: "right" },
  { id: "hamburg", name: "Hamburg", country: "Germany", centre: [9.993, 53.551], side: "left" },
  { id: "munich", name: "Munich", country: "Germany", centre: [11.576, 48.137], side: "left" },
  { id: "vienna", name: "Vienna", country: "Austria", centre: [16.373, 48.208], side: "right" },
] as const satisfies readonly City[];

export type DemoCity = (typeof CITIES)[number];
export type CityId = DemoCity["id"];

export const BUILDINGS = [
  {
    id: "linienstrasse",
    cityId: "berlin",
    name: "Linienstraße",
    district: "Mitte",
    position: [13.4012, 52.5291],
    openReports: 2,
  },
  {
    id: "kastanienallee",
    cityId: "berlin",
    name: "Kastanienallee",
    district: "Prenzlauer Berg",
    position: [13.4087, 52.5378],
    openReports: 0,
  },
  {
    id: "graefestrasse",
    cityId: "berlin",
    name: "Graefestraße",
    district: "Kreuzberg",
    position: [13.4179, 52.4927],
    openReports: 1,
  },
  {
    id: "schanzenviertel",
    cityId: "hamburg",
    name: "Schulterblatt",
    district: "Sternschanze",
    position: [9.9616, 53.5626],
    openReports: 0,
  },
  {
    id: "schellingstrasse",
    cityId: "munich",
    name: "Schellingstraße",
    district: "Maxvorstadt",
    position: [11.5747, 48.1503],
    openReports: 1,
  },
  {
    id: "gaertnerplatz",
    cityId: "munich",
    name: "Gärtnerplatz",
    district: "Isarvorstadt",
    position: [11.5757, 48.1313],
    openReports: 0,
  },
  {
    id: "neubaugasse",
    cityId: "vienna",
    name: "Neubaugasse",
    district: "Neubau",
    position: [16.3497, 48.2007],
    openReports: 3,
  },
  {
    id: "praterstrasse",
    cityId: "vienna",
    name: "Praterstraße",
    district: "Leopoldstadt",
    position: [16.3853, 48.2148],
    openReports: 0,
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
