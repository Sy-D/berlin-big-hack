import { z } from "zod";
import {
  MAX_MARKS,
  type Mark,
  markSchema,
  type Part,
  partLabel,
  RISER_UNIT_IDS,
  unitList,
} from "./parts";

// Demo triage for the split view. The guest's words and the parts they marked arrive as one request; Spare Key groups
// the marks into tickets from fixed playbooks. Names, times and the earlier report are demo data.

/** The field's limit; dictation and code paths that skip `maxLength` are cut to it before sending. */
export const MAX_TEXT = 500;

export const chatRequestSchema = z.object({
  text: z.string().trim().max(MAX_TEXT),
  marks: z.array(markSchema).max(MAX_MARKS).readonly(),
});
export type ChatRequest = z.infer<typeof chatRequestSchema>;

/** Example reports: they swap in the empty field and sit under it as pills. */
export const EXAMPLES = [
  "No hot water in the shower",
  "The key box won't open",
  "Wi-Fi is down in the apartment",
  "The kitchen sink is leaking",
] as const;

/** The open report the demo starts with: the guest in Unit 7 has had a cold shower since earlier. */
export const EARLIER_REPORT = { unitId: "7", minutesAgo: 40 } as const;

type Topic = "hotWater" | "access" | "wifi" | "heating" | "leak" | "unknown";

// The first topic with a matching word wins. Hot water comes last: "cold" and "shower" also turn up in heating and
// leak reports ("The radiator is cold", "The shower is leaking").
const TOPIC_WORDS: readonly (readonly [Topic, readonly string[]])[] = [
  ["access", ["key", "door", "lock", "code", "entry", "get in"]],
  ["wifi", ["wi-fi", "wifi", "internet", "router"]],
  ["heating", ["heating", "radiator", "heater", "freezing"]],
  ["leak", ["leak", "drip", "sink", "flood", "water on the floor"]],
  ["hotWater", ["hot water", "shower", "cold", "boiler", "riser", "warm"]],
];

/** Where a report that marks nothing most likely points in the demo building. */
const LIKELY_PART = {
  hotWater: { kind: "riser", unitId: "4" },
  access: { kind: "keyBox", unitId: "2" },
  wifi: { kind: "unit", unitId: "5" },
  heating: { kind: "unit", unitId: "8" },
  leak: { kind: "unit", unitId: "6" },
} as const satisfies Record<Exclude<Topic, "unknown">, Part>;

const INVITE = "If it is somewhere else, mark the part in the building and send again.";

export function topicOf(text: string): Topic {
  const normalized = text.toLowerCase();
  const match = TOPIC_WORDS.find(([, words]) => words.some((word) => normalized.includes(word)));
  return match?.[0] ?? "unknown";
}

interface Playbook {
  readonly step: string;
  readonly technician: string;
  readonly arrival: string;
}

const PLAYBOOKS = {
  riser: {
    step: "Send a plumber to the shared riser, starting at the stopcock",
    technician: "Lukas Brenner, licensed plumber",
    arrival: "Arriving in 22 min",
  },
  plumbing: {
    step: "Ask the guest to close the stopcock and send a plumber",
    technician: "Lukas Brenner, licensed plumber",
    arrival: "Arriving in 35 min",
  },
  access: {
    step: "Send the backup key-box code and an access specialist",
    technician: "Miriam Keller, access specialist",
    arrival: "Arriving in 15 min",
  },
  wifi: {
    step: "Reset the line remotely and bring a spare router",
    technician: "Tomasz Nowak, network technician",
    arrival: "Arriving in 30 min",
  },
  heating: {
    step: "Bleed the radiators and check the boiler pressure",
    technician: "Ana Petrovic, heating engineer",
    arrival: "Arriving in 45 min",
  },
  look: {
    step: "Ask the guest for a photo and a few words on what happened",
    technician: "Jana Weiss, host on duty",
    arrival: "Replies within 10 min",
  },
} as const satisfies Record<string, Playbook>;

export interface Ticket extends Playbook {
  readonly id: string;
  readonly title: string;
  readonly summary: string;
  readonly marks: readonly Mark[];
  readonly unitIds: readonly string[];
  readonly urgency: "Immediate" | "Same-day";
}

export interface Reply {
  readonly intro: string;
  /** For a report without marks: an optional nudge to mark the part in the model. */
  readonly invite: string | null;
  readonly tickets: readonly Ticket[];
  /** The units the model lights for this reply. */
  readonly litUnitIds: readonly string[];
  /** The reply puts the shared riser on a ticket, so the model lights it too. */
  readonly riserLit: boolean;
}

function unique(ids: readonly string[]) {
  return [...new Set(ids)].toSorted((a, b) => Number(a) - Number(b));
}

function labels(marks: readonly Mark[]) {
  const names = marks.map((mark) => partLabel(mark.part));
  return names.length <= 1
    ? (names[0] ?? "")
    : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}

function urgency(marks: readonly Mark[]) {
  return marks.some((mark) => mark.status === "broken") ? "Immediate" : "Same-day";
}

function riserTicket(marks: readonly Mark[]): Ticket {
  const markedUnits = unique(marks.map((mark) => mark.part.unitId));
  const joinsEarlier = !markedUnits.includes(EARLIER_REPORT.unitId);
  const unitIds = unique([...markedUnits, EARLIER_REPORT.unitId]);
  const summary = joinsEarlier
    ? `${labels(marks)} ${marks.length === 1 ? "sits" : "sit"} on the hot-water line that also serves Unit ${EARLIER_REPORT.unitId}, where the guest reported a cold shower ${EARLIER_REPORT.minutesAgo} minutes ago. Both reports go on one ticket.`
    : `${labels(marks)} ${marks.length === 1 ? "sits" : "sit"} on one hot-water line, so the reports share one ticket.`;
  return {
    id: "riser",
    title: `One ticket for ${unitList(unitIds)}`,
    summary,
    marks,
    unitIds,
    urgency: urgency(marks),
    ...PLAYBOOKS.riser,
  };
}

function unitTicket(
  id: string,
  title: string,
  summary: string,
  marks: readonly Mark[],
  playbook: Playbook,
): Ticket {
  return {
    id,
    title,
    summary,
    marks,
    unitIds: unique(marks.map((mark) => mark.part.unitId)),
    urgency: urgency(marks),
    ...playbook,
  };
}

/** Groups the marked parts into tickets. Parts on the shared riser always land on one ticket. */
export function planReply(request: ChatRequest): Reply {
  const { text, marks } = chatRequestSchema.parse(request);
  const topic = topicOf(text);
  if (marks.length === 0 && topic === "unknown") {
    return {
      intro: "I opened one ticket for the host on duty.",
      invite: INVITE,
      tickets: [
        {
          id: "look",
          title: "A host checks in",
          summary:
            "The message does not say what is wrong yet, so the host on duty asks the guest for a photo.",
          marks: [],
          unitIds: [],
          urgency: "Same-day",
          ...PLAYBOOKS.look,
        },
      ],
      litUnitIds: [],
      riserLit: false,
    };
  }
  // Nothing marked: triage from the words and point at the likeliest part.
  const inferred = marks.length === 0;
  const working =
    marks.length > 0 || topic === "unknown"
      ? marks
      : [{ part: LIKELY_PART[topic], status: "broken" } satisfies Mark];

  const onRiser = (mark: Mark) =>
    RISER_UNIT_IDS.includes(mark.part.unitId) &&
    (mark.part.kind === "riser" ||
      mark.part.kind === "stopcock" ||
      (mark.part.kind === "unit" && topic === "hotWater"));
  const riserMarks = working.filter(onRiser);
  const rest = working.filter((mark) => !onRiser(mark));

  const tickets: Ticket[] = riserMarks.length > 0 ? [riserTicket(riserMarks)] : [];
  const byUnit = Map.groupBy(rest, (mark) => mark.part.unitId);
  for (const [unitId, unitMarks] of [...byUnit].toSorted(([a], [b]) => Number(a) - Number(b))) {
    const access = unitMarks.filter(
      (mark) =>
        mark.part.kind === "keyBox" ||
        mark.part.kind === "frontDoor" ||
        (mark.part.kind === "unit" && topic === "access"),
    );
    const plumbing = unitMarks.filter(
      (mark) =>
        mark.part.kind === "stopcock" ||
        (mark.part.kind === "unit" && (topic === "leak" || topic === "hotWater")),
    );
    const other = unitMarks.filter((mark) => !access.includes(mark) && !plumbing.includes(mark));
    if (access.length > 0) {
      tickets.push(
        unitTicket(
          `access-${unitId}`,
          `Getting into Unit ${unitId}`,
          `${labels(access)} ${access.length === 1 ? "goes" : "go"} to the access playbook. The guest gets the backup code right away.`,
          access,
          PLAYBOOKS.access,
        ),
      );
    }
    if (plumbing.length > 0) {
      tickets.push(
        unitTicket(
          `plumbing-${unitId}`,
          `Plumbing in Unit ${unitId}`,
          `${labels(plumbing)} ${plumbing.length === 1 ? "goes" : "go"} to the plumbing playbook. The guest closes the stopcock until the plumber arrives.`,
          plumbing,
          PLAYBOOKS.plumbing,
        ),
      );
    }
    if (other.length > 0) {
      const known = topic === "wifi" || topic === "heating";
      tickets.push(
        unitTicket(
          `${known ? topic : "look"}-${unitId}`,
          topic === "wifi"
            ? `Wi-Fi in Unit ${unitId}`
            : topic === "heating"
              ? `Heating in Unit ${unitId}`
              : `A closer look at Unit ${unitId}`,
          known
            ? `${labels(other)} goes to the ${topic === "wifi" ? "connectivity" : "heating"} playbook.`
            : `${labels(other)} is marked, but the message does not say what is wrong yet. The host on duty asks the guest.`,
          other,
          topic === "wifi"
            ? PLAYBOOKS.wifi
            : topic === "heating"
              ? PLAYBOOKS.heating
              : PLAYBOOKS.look,
        ),
      );
    }
  }

  const litUnitIds = unique(tickets.flatMap((ticket) => ticket.unitIds));
  const opened =
    tickets.length === 1
      ? `I opened one ticket for ${unitList(litUnitIds)}.`
      : `I opened ${tickets.length} tickets for ${unitList(litUnitIds)}.`;
  return {
    intro: inferred ? `From your message this sounds like ${labels(working)}. ${opened}` : opened,
    invite: inferred ? INVITE : null,
    tickets,
    litUnitIds,
    riserLit: riserMarks.length > 0,
  };
}
