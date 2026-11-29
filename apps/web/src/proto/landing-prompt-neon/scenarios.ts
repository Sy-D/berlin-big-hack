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
  readonly keyboxCode: string;
  readonly keyboxLocation: string;
  readonly operatorNote: string;
  readonly confirmQuestion: string;
  readonly confirmYesLabel: string;
  readonly confirmNoLabel: string;
  readonly confirmedSummary: string;
  readonly escalatedSummary: string;
}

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
  summary:
    "Shared hot-water riser pressure dropped across Units 4 and 7, paired with a slow shower drain.",
  playbookStep: "Dispatch plumbing technician to inspect riser-1 on floor 2",
  triageReasoning:
    "Matched against the Berlin Mitte plumbing playbook. Unit 7 reported cold water twenty minutes ago, linking both reports to riser-1.",
  technicianName: "Lukas Brenner",
  technicianTrade: "Licensed plumber",
  etaLabel: "Arriving in 22 min",
  keyboxCode: "4819#",
  keyboxLocation: "Courtyard entrance lockbox, left of mailbox 4",
  operatorNote: "Operator notified; riser-1 ticket linked to Units 4 and 7.",
  confirmQuestion: "Is the hot water back?",
  confirmYesLabel: "Yes",
  confirmNoLabel: "Still cold",
  confirmedSummary: "Hot water is running at 55 °C and the key-box code has been rotated.",
  escalatedSummary:
    "Ticket reopened as urgent. Lukas Brenner is heading back to check the mixing valve.",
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
  keyboxCode: "7304#",
  keyboxLocation: "Main street alcove, brass key-box behind the planter",
  operatorNote: "Operator alerted; backup key-box code stays active until the latch is replaced.",
  confirmQuestion: "Are you inside the apartment?",
  confirmYesLabel: "Yes",
  confirmNoLabel: "Still locked out",
  confirmedSummary: "Entry confirmed and the primary key-box latch has been replaced.",
  escalatedSummary:
    "Operator is calling you directly while Miriam Keller arrives with the master key.",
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
  keyboxCode: "2951#",
  keyboxLocation: "Rear stair landing, wall safe beside the utility cabinet",
  operatorNote: "Operator logged the fiber drop and reserved a 5G hotspot backup.",
  confirmQuestion: "Is the Wi-Fi working again?",
  confirmYesLabel: "Yes",
  confirmNoLabel: "Still offline",
  confirmedSummary: "Fiber uplink restored at 250 Mbps and the spare hotspot is cleared.",
  escalatedSummary:
    "Ticket escalated to the building ISP while Tomasz sets up the 5G backup router.",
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
  keyboxCode: "6192#",
  keyboxLocation: "Courtyard entrance lockbox, right of mailbox 6",
  operatorNote: "Operator notified; moisture check scheduled for Unit 3 ceiling.",
  confirmQuestion: "Has the leak stopped?",
  confirmYesLabel: "Yes",
  confirmNoLabel: "Still leaking",
  confirmedSummary: "P-trap gasket replaced, cabinet dried, and key-box code rotated.",
  escalatedSummary:
    "Emergency shutoff crew paged. Please keep the under-sink valve turned clockwise.",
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
