import type { Mark } from "@/landing/parts";
import type { LitUnit } from "@/landing/reply";
import type { SceneView } from "@/landing/scene";
import type { Ticket } from "./api";
import type { CaretakerBuilding } from "./buildings-layout";

// How live tickets light the building: a blocked ticket (or an open P1) glows red, any other open ticket amber, a
// heating or hot-water ticket on a shared riser lights the riser, and a ticket for the whole building lights every
// flat softly. Closed, removed and archived tickets leave the model dark.

const CLOSED = new Set(["done", "cancelled"]);
const RISER_CATEGORIES = new Set(["heating_hot_water"]);

export const isActive = (ticket: Ticket) =>
  !ticket.removed && !ticket.archived && !CLOSED.has(ticket.status);

/** Red for a blocked ticket or an open P1, amber otherwise: the 3D glow, the labels and the search use it. */
export function severity(ticket: Ticket): Mark["status"] {
  return ticket.status === "blocked" || (ticket.priority === "P1" && ticket.status === "open")
    ? "broken"
    : "attention";
}

export type Lighting = Pick<SceneView, "marks" | "litUnits" | "riserLit">;

export function lightingFor(building: CaretakerBuilding, tickets: readonly Ticket[]): Lighting {
  const unitIds = new Set(building.units.map((unit) => unit.id));
  const active = tickets.filter((ticket) => ticket.building_id === building.id && isActive(ticket));
  const worst = new Map<string, Mark["status"]>();
  for (const ticket of active) {
    if (!ticket.unit_id || !unitIds.has(ticket.unit_id)) continue;
    const status = severity(ticket);
    if (worst.get(ticket.unit_id) !== "broken") worst.set(ticket.unit_id, status);
  }
  const buildingWide = active.some((ticket) => !ticket.unit_id);
  const litUnits: LitUnit[] = building.units
    .filter((unit) => worst.has(unit.id) || buildingWide)
    .map((unit) => ({ unitId: unit.id, role: worst.has(unit.id) ? "affected" : "check" }));
  return {
    marks: [...worst].map(([unitId, status]) => ({ part: { kind: "unit", unitId }, status })),
    litUnits,
    riserLit: active.some(
      (ticket) =>
        RISER_CATEGORIES.has(ticket.category) &&
        ticket.unit_id !== null &&
        building.riserUnitIds.includes(ticket.unit_id),
    ),
  };
}

/** Open ticket counts per flat, for the labels and the flat list. */
export function countsByUnit(tickets: readonly Ticket[]): ReadonlyMap<string, number> {
  const counts = new Map<string, number>();
  for (const ticket of tickets) {
    if (ticket.unit_id && isActive(ticket))
      counts.set(ticket.unit_id, (counts.get(ticket.unit_id) ?? 0) + 1);
  }
  return counts;
}
