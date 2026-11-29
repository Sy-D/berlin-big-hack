export interface ResolutionPlan {
  readonly id: string;
  readonly category: string;
  readonly unitLabel: string;
  readonly urgency: "Immediate" | "Same-day";
  readonly summary: string;
  readonly playbookStep: string;
  readonly triageReasoning: string;
  readonly technicianName: string;
  readonly technicianTrade: string;
  readonly etaLabel: string;
  /** The shared-riser case continues in the building band below the hero. */
  readonly inBuilding: boolean;
}

/** Examples that swap inside the empty field. */
export const FIELD_EXAMPLES = [
  "The shower in unit 4 has been cold since last night",
  "The key box at the front door won't open",
  "Wi-Fi is down in the apartment",
  "The kitchen sink is leaking under the cabinet",
] as const;

/** Reports to tap under the field. */
export const SUGGESTION_PROMPTS = [
  "No hot water in the shower",
  "Key box won't open at the front door",
  "Wi-Fi is down in the apartment",
  "Kitchen sink is leaking under the cabinet",
] as const;

const PLUMBING_PLAN: ResolutionPlan = {
  id: "plumbing-riser",
  category: "Hot water and drainage",
  unitLabel: "Unit 4, Torstrasse 112",
  urgency: "Immediate",
  summary: "No hot water in the Unit 4 shower. The bathroom sits on the shared hot-water riser.",
  playbookStep: "Dispatch a plumber to inspect the hot-water riser on floor 2",
  triageReasoning:
    "Matched against the Berlin Mitte plumbing playbook. Any other unit on the same riser that reports cold water joins the same ticket.",
  technicianName: "Lukas Brenner",
  technicianTrade: "Licensed plumber",
  etaLabel: "Arriving in 22 min",
  inBuilding: true,
};

const ACCESS_PLAN: ResolutionPlan = {
  id: "smart-lock",
  category: "Entry and key box",
  unitLabel: "Unit 2, Linienstrasse 84",
  urgency: "Immediate",
  summary: "The front door key box latch is jammed and needs a manual release.",
  playbookStep: "Send backup lockbox code and dispatch an access specialist",
  triageReasoning:
    "Matched against the Access Lockout playbook. Spare Key issued the backup alcove code for immediate entry.",
  technicianName: "Miriam Keller",
  technicianTrade: "Access specialist",
  etaLabel: "Arriving in 15 min",
  inBuilding: false,
};

const WIFI_PLAN: ResolutionPlan = {
  id: "wifi-outage",
  category: "Apartment Wi-Fi",
  unitLabel: "Unit 3, Rosenthaler Str. 40",
  urgency: "Same-day",
  summary: "The apartment router lost its fiber uplink after a building power flicker.",
  playbookStep: "Run remote line reset and dispatch technician with spare router",
  triageReasoning:
    "Matched against the Connectivity playbook. Remote ping to the gateway timed out twice.",
  technicianName: "Tomasz Nowak",
  technicianTrade: "Network technician",
  etaLabel: "Arriving in 30 min",
  inBuilding: false,
};

const SINK_PLAN: ResolutionPlan = {
  id: "kitchen-sink-leak",
  category: "Kitchen plumbing leak",
  unitLabel: "Unit 6, Torstrasse 112",
  urgency: "Immediate",
  summary: "Water is dripping from the under-sink P-trap compression nut.",
  playbookStep: "Guide guest to close the under-sink valve and dispatch plumber",
  triageReasoning:
    "Matched against the Active Leak playbook. Immediate dispatch protects the cabinet base and Unit 3 below.",
  technicianName: "Lukas Brenner",
  technicianTrade: "Licensed plumber",
  etaLabel: "Arriving in 18 min",
  inBuilding: false,
};

export function matchResolutionPlan(problem: string): ResolutionPlan {
  const normalized = problem.toLowerCase();
  if (
    normalized.includes("door") ||
    normalized.includes("key") ||
    normalized.includes("lock") ||
    normalized.includes("code") ||
    normalized.includes("keypad")
  ) {
    return ACCESS_PLAN;
  }
  if (
    normalized.includes("wi-fi") ||
    normalized.includes("wifi") ||
    normalized.includes("internet") ||
    normalized.includes("router")
  ) {
    return WIFI_PLAN;
  }
  if (
    normalized.includes("sink") ||
    normalized.includes("leak") ||
    normalized.includes("cabinet") ||
    normalized.includes("kitchen")
  ) {
    return SINK_PLAN;
  }
  return PLUMBING_PLAN;
}
