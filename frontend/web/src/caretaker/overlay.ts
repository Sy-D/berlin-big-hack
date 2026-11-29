import type { LitUnit } from "@/landing/reply";
import type { GlowStatus, SceneMark, SceneView } from "@/landing/scene";
import type { Ticket } from "./api";
import type { CaretakerBuilding } from "./buildings-layout";

// How live tickets light the building: a blocked ticket (or an open P1) glows red, in-progress blue, any other open
// ticket amber, done green, a heating or hot-water ticket on a shared riser lights the riser, and a ticket for the
// whole building lights every flat softly. Cancelled, removed and archived tickets leave the model dark.

const CLOSED = new Set(["done", "cancelled"]);
const RISER_CATEGORIES = new Set(["heating_hot_water"]);

const RANK = {
  done: 0,
  attention: 1,
  in_progress: 2,
  broken: 3,
} as const satisfies Record<GlowStatus, number>;

export const isActive = (ticket: Ticket) =>
  !ticket.removed && !ticket.archived && !CLOSED.has(ticket.status);

/** Maps a ticket to its brand status glow: red (blocked/P1 open), blue (in progress), amber (open/waiting), green (done). */
export function severity(ticket: Ticket): GlowStatus {
  if (ticket.status === "blocked" || (ticket.priority === "P1" && ticket.status === "open")) {
    return "broken";
  }
  if (ticket.status === "in_progress") return "in_progress";
  if (ticket.status === "done") return "done";
  return "attention";
}

export type Lighting = Pick<SceneView, "marks" | "litUnits" | "riserLit">;

export function lightingFor(building: CaretakerBuilding, tickets: readonly Ticket[]): Lighting {
  const unitIds = new Set(building.units.map((unit) => unit.id));
  const visible = tickets.filter(
    (ticket) =>
      ticket.building_id === building.id &&
      !ticket.removed &&
      !ticket.archived &&
      ticket.status !== "cancelled",
  );
  const active = visible.filter(isActive);
  const worst = new Map<string, GlowStatus>();
  for (const ticket of visible) {
    if (!ticket.unit_id || !unitIds.has(ticket.unit_id)) continue;
    const status = severity(ticket);
    const current = worst.get(ticket.unit_id);
    if (current === undefined || RANK[status] > RANK[current]) {
      worst.set(ticket.unit_id, status);
    }
  }
  const buildingWide = active.some((ticket) => !ticket.unit_id);
  const litUnits: LitUnit[] = building.units
    .filter((unit) => worst.has(unit.id) || buildingWide)
    .map((unit) => ({ unitId: unit.id, role: worst.has(unit.id) ? "affected" : "check" }));
  const marks: SceneMark[] = [...worst].map(([unitId, status]) => ({
    part: { kind: "unit", unitId },
    status,
  }));
  return {
    marks,
    litUnits,
    riserLit: active.some(
      (ticket) =>
        RISER_CATEGORIES.has(ticket.category) &&
        ticket.unit_id !== null &&
        building.riserUnitIds.includes(ticket.unit_id),
    ),
  };
}

/** Maps a case-brain building's tickets onto the demo 9-unit building ("1".."9") so the split-view 3D model shows status. */
export function demoMarksFor(building: CaretakerBuilding, tickets: readonly Ticket[]): SceneMark[] {
  const indexByUnit = new Map(building.units.map((u, i) => [u.id, String((i % 9) + 1)]));
  const worst = new Map<string, GlowStatus>();
  for (const ticket of tickets) {
    if (ticket.building_id !== building.id || ticket.removed || ticket.archived) continue;
    if (ticket.status === "cancelled") continue;
    const demoUnitId = ticket.unit_id ? indexByUnit.get(ticket.unit_id) : undefined;
    if (!demoUnitId) continue;
    const status = severity(ticket);
    const current = worst.get(demoUnitId);
    if (current === undefined || RANK[status] > RANK[current]) {
      worst.set(demoUnitId, status);
    }
  }
  return [...worst].map(([unitId, status]) => ({
    part: { kind: "unit", unitId },
    status,
  }));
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
