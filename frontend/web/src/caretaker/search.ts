import type { Portfolio, SearchTicket, Tone } from "@/components/search/engine";
import { STATUS_WORDS, STATUSES, type Ticket } from "./api";
import type { CaretakerBuilding } from "./buildings-layout";
import { isActive, severity } from "./overlay";

// The caretaker's buildings and tickets as the search's portfolio. Building and unit names come from the generated
// layout (the names the tabs and the model show), tickets from the case brain.

// The categories the case brain files tickets under (backend/case-brain resources/hausmeister.yaml, search.queries).
const PROBLEM_WORDS: ReadonlyMap<string, string> = new Map([
  ["heating_hot_water", "Heating or hot water"],
  ["broken_item", "Broken item"],
  ["safety", "Safety"],
  ["wifi", "Wi-Fi"],
  ["lock_battery", "Smart lock battery"],
  ["access", "Access"],
  ["cleanliness", "Cleanliness"],
  ["pests", "Pests"],
  ["noise_rules", "Noise and house rules"],
  ["default", "Other"],
]);

export const PROBLEM_CATEGORIES = [
  "heating_hot_water",
  "broken_item",
  "safety",
  "wifi",
  "lock_battery",
  "access",
  "cleanliness",
  "pests",
  "noise_rules",
  "default",
] as const;

export function problemLabel(category: string) {
  const known = PROBLEM_WORDS.get(category);
  if (known) return known;
  const words = category.replaceAll("_", " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

// How fast the playbook wants each priority handled (resources/playbook.yaml, sla_minutes).
const URGENCY = [
  { value: "P1", label: "P1 Immediately" },
  { value: "P2", label: "P2 Within 2 hours" },
  { value: "P3", label: "P3 Within 8 hours" },
  { value: "P4", label: "P4 Within a day" },
] as const;

function tone(ticket: Ticket): Tone {
  if (!isActive(ticket)) return "done";
  if (severity(ticket) === "broken") return "broken";
  return ticket.status === "waiting" ? "waiting" : "attention";
}

export function caretakerPortfolio(
  buildings: readonly CaretakerBuilding[],
  tickets: readonly Ticket[],
): Portfolio {
  const ids = new Set(buildings.map((building) => building.id));
  const theirs = tickets.filter(
    (ticket) => ids.has(ticket.building_id) && !ticket.removed && !ticket.archived,
  );
  const problems = [...new Set(theirs.map((ticket) => ticket.category))]
    .map((value) => ({ value, label: problemLabel(value) }))
    .toSorted((a, b) => a.label.localeCompare(b.label));
  return {
    buildings: buildings.map((building) => ({
      id: building.id,
      name: building.name,
      units: building.units.map((unit) => ({ id: unit.id, label: unit.label })),
    })),
    tickets: theirs.map((ticket): SearchTicket => ({
      id: ticket.id,
      title: ticket.title,
      buildingId: ticket.building_id,
      unitId: ticket.unit_id,
      status: ticket.status,
      problem: ticket.category,
      urgency: ticket.priority,
      active: isActive(ticket),
      tone: tone(ticket),
      updatedAt: ticket.updated_at,
    })),
    choices: {
      status: STATUSES.map((value) => ({ value, label: STATUS_WORDS[value] })),
      problem: problems,
      urgency: URGENCY,
    },
  };
}
