import { z } from "zod/mini";
import {
  MAX_MARKS,
  type Mark,
  markSchema,
  type Part,
  partLabel,
  RISER_UNIT_IDS,
  UNIT_IDS,
  unitAbove,
  unitBelow,
  unitList,
} from "./parts";

// Demo triage for the split view. The guest's words and the parts they marked arrive as one request; Spare Key groups
// the marks into tickets from fixed playbooks. Names, times and the earlier report are demo data.

/** The field's limit; dictation and code paths that skip `maxLength` are cut to it before sending. */
export const MAX_TEXT = 500;

export const chatRequestSchema = z.object({
  text: z.string().check(z.trim(), z.maxLength(MAX_TEXT)),
  marks: z.readonly(z.array(markSchema).check(z.maxLength(MAX_MARKS))),
});
export type ChatRequest = z.infer<typeof chatRequestSchema>;

/** What the guest is looking at: the whole building, one apartment, or the parts they marked. */
export interface Selection {
  readonly focusUnitId: string | null;
  readonly marks: readonly Mark[];
}

/**
 * Example reports for the current selection: they swap in the empty field and sit under it as pills. Every list has
 * four entries, so the swapping index stays valid when the selection changes.
 */
export function examplesFor({ focusUnitId, marks }: Selection): readonly string[] {
  const last = marks.at(-1)?.part;
  const unit = last?.unitId ?? focusUnitId;
  if (!unit) {
    return [
      "No hot water anywhere in the building",
      "Heating is off on several floors",
      "The entrance door doesn't lock",
      "Water is coming through a ceiling",
    ];
  }
  switch (last?.kind) {
    case "riser":
      return [
        `No hot water from the riser in Unit ${unit}`,
        `The riser in Unit ${unit} is leaking`,
        `The riser in Unit ${unit} knocks at night`,
        `The riser in Unit ${unit} is cold to the touch`,
      ];
    case "stopcock":
      return [
        `The stopcock in Unit ${unit} won't turn`,
        `Water drips from the stopcock in Unit ${unit}`,
        `The stopcock in Unit ${unit} is stuck open`,
        `I can't find the stopcock in Unit ${unit}`,
      ];
    case "keyBox":
      return [
        `Key box for Unit ${unit} won't open`,
        `The key box code for Unit ${unit} is wrong`,
        `The key box for Unit ${unit} is empty`,
        `The key box for Unit ${unit} is jammed`,
      ];
    case "frontDoor":
      return [
        `The front door of Unit ${unit} doesn't lock`,
        `The front door of Unit ${unit} sticks`,
        `The front door handle of Unit ${unit} is loose`,
        `The front door of Unit ${unit} won't close`,
      ];
    default:
      return [
        `No hot water in Unit ${unit}`,
        `Key box for Unit ${unit} won't open`,
        `Wi-Fi is down in Unit ${unit}`,
        `Water stain on the ceiling of Unit ${unit}`,
      ];
  }
}

/** The open report the demo starts with: the guest in Unit 7 has had a cold shower since earlier. */
export const EARLIER_REPORT = { unitId: "7", minutesAgo: 40 } as const;

type Topic = "hotWater" | "access" | "wifi" | "heating" | "ceiling" | "leak" | "unknown";

// The first topic with a matching word wins. Hot water comes last: "cold" and "shower" also turn up in heating and
// leak reports ("The radiator is cold", "The shower is leaking"). A wet ceiling wins over a leak, because it points
// upwards.
const TOPIC_WORDS: readonly (readonly [Topic, readonly string[]])[] = [
  ["access", ["key", "door", "lock", "code", "entry", "get in", "entrance"]],
  ["wifi", ["wi-fi", "wifi", "internet", "router"]],
  ["heating", ["heating", "radiator", "heater", "freezing"]],
  ["ceiling", ["ceiling", "stain"]],
  ["leak", ["leak", "drip", "sink", "flood", "water on the floor"]],
  ["hotWater", ["hot water", "shower", "cold", "boiler", "riser", "warm"]],
];

/** Words that make a report about the building rather than one apartment. */
const BUILDING_WORDS = [
  "anywhere",
  "building",
  "several floors",
  "every floor",
  "all floors",
  "entrance",
] as const;

/** Where a report that names no apartment most likely points in the demo building. */
const LIKELY_PART = {
  hotWater: { kind: "riser", unitId: "4" },
  access: { kind: "keyBox", unitId: "2" },
  wifi: { kind: "unit", unitId: "5" },
  heating: { kind: "unit", unitId: "8" },
  leak: { kind: "unit", unitId: "6" },
} as const satisfies Record<Exclude<Topic, "unknown" | "ceiling">, Part>;

const INVITE = "If it is somewhere else, mark the part in the building and send again.";

export function topicOf(text: string): Topic {
  const normalized = text.toLowerCase();
  const match = TOPIC_WORDS.find(([, words]) => words.some((word) => normalized.includes(word)));
  return match?.[0] ?? "unknown";
}

/** The part a message names in words, such as "the riser in Unit 4" or "Key box for Unit 2". */
export function partInText(text: string): Part | undefined {
  const unitId = /\bunit\s+(\d+)\b/i.exec(text)?.[1];
  if (!unitId || !UNIT_IDS.includes(unitId)) return undefined;
  const normalized = text.toLowerCase();
  if (normalized.includes("riser") && RISER_UNIT_IDS.includes(unitId)) {
    return { kind: "riser", unitId };
  }
  if (normalized.includes("stopcock")) return { kind: "stopcock", unitId };
  if (normalized.includes("key box")) return { kind: "keyBox", unitId };
  if (normalized.includes("front door")) return { kind: "frontDoor", unitId };
  return { kind: "unit", unitId };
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
  ceiling: {
    step: "Find the source above the wet ceiling and protect the room below",
    technician: "Lukas Brenner, licensed plumber",
    arrival: "Arriving in 20 min",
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
  boiler: {
    step: "Check the central boiler and the hot-water riser",
    technician: "Lukas Brenner, licensed plumber",
    arrival: "Arriving in 25 min",
  },
  heatingCircuit: {
    step: "Check the boiler pressure and the heating circuit floor by floor",
    technician: "Ana Petrovic, heating engineer",
    arrival: "Arriving in 40 min",
  },
  entrance: {
    step: "Send guests the side-entrance code and repair the lock",
    technician: "Miriam Keller, access specialist",
    arrival: "Arriving in 20 min",
  },
} as const satisfies Record<string, Playbook>;

/**
 * How a ticket touches a unit: the unit with the problem, the unit above that is the likely source of a wet ceiling,
 * or the unit below whose ceiling a leak puts at risk.
 */
export type UnitRole = "affected" | "source" | "check";

export interface LitUnit {
  readonly unitId: string;
  readonly role: UnitRole;
}

export interface Ticket extends Playbook {
  readonly id: string;
  readonly title: string;
  readonly summary: string;
  readonly marks: readonly Mark[];
  readonly units: readonly LitUnit[];
  readonly urgency: "Immediate" | "Same-day";
}

export interface Reply {
  readonly intro: string;
  /** For a report without marks: an optional nudge to mark the part in the model. */
  readonly invite: string | null;
  readonly tickets: readonly Ticket[];
  /** The units the model lights for this reply, each in its strongest role. */
  readonly litUnits: readonly LitUnit[];
  readonly litUnitIds: readonly string[];
  /** The reply puts the shared riser on a ticket, so the model lights it too. */
  readonly riserLit: boolean;
}

const ROLE_ORDER = ["affected", "source", "check"] as const satisfies readonly UnitRole[];

function unique(ids: readonly string[]) {
  return [...new Set(ids)].toSorted((a, b) => Number(a) - Number(b));
}

function affected(unitIds: readonly string[]): LitUnit[] {
  return unique(unitIds).map((unitId) => ({ unitId, role: "affected" }));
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

function finish(
  tickets: readonly Ticket[],
  intro: string,
  invite: string | null,
  riserLit: boolean,
): Reply {
  const strongest = new Map<string, UnitRole>();
  for (const role of ROLE_ORDER) {
    for (const unit of tickets.flatMap((ticket) => ticket.units)) {
      if (unit.role === role && !strongest.has(unit.unitId)) strongest.set(unit.unitId, role);
    }
  }
  const litUnitIds = unique([...strongest.keys()]);
  return {
    intro,
    invite,
    tickets,
    litUnits: litUnitIds.map((unitId) => ({ unitId, role: strongest.get(unitId) ?? "affected" })),
    litUnitIds,
    riserLit,
  };
}

function opened(tickets: readonly Ticket[]) {
  const unitIds = unique(tickets.flatMap((ticket) => ticket.units.map((unit) => unit.unitId)));
  const count = tickets.length === 1 ? "one ticket" : `${tickets.length} tickets`;
  return unitIds.length === 0
    ? `I opened ${count}.`
    : `I opened ${count} for ${unitList(unitIds)}.`;
}

function riserTicket(marks: readonly Mark[]): Ticket {
  const markedUnits = unique(marks.map((mark) => mark.part.unitId));
  const joinsEarlier = !markedUnits.includes(EARLIER_REPORT.unitId);
  const unitIds = unique([...markedUnits, EARLIER_REPORT.unitId]);
  const verb = marks.length === 1 ? "sits" : "sit";
  const summary = joinsEarlier
    ? `${labels(marks)} ${verb} on the hot-water line that also serves Unit ${EARLIER_REPORT.unitId}, where the guest reported a cold shower ${EARLIER_REPORT.minutesAgo} minutes ago. Both reports go on one ticket.`
    : `${labels(marks)} ${verb} on one hot-water line, so the reports share one ticket.`;
  return {
    id: "riser",
    title: `One ticket for ${unitList(unitIds)}`,
    summary,
    marks,
    units: affected(unitIds),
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
    units: affected(marks.map((mark) => mark.part.unitId)),
    urgency: urgency(marks),
    ...playbook,
  };
}

/** A wet ceiling points at the apartment directly above it. */
function ceilingTicket(unitId: string, marks: readonly Mark[]): Ticket {
  const above = unitAbove(unitId);
  return {
    id: `ceiling-${unitId}`,
    title: `Wet ceiling in Unit ${unitId}`,
    summary: above
      ? `Unit ${above} sits directly above Unit ${unitId} and is the likely source. One ticket covers ${unitList([unitId, above])}.`
      : `Unit ${unitId} is on the top floor, so the roof is the likely source.`,
    marks,
    units: above
      ? [
          { unitId, role: "affected" },
          { unitId: above, role: "source" },
        ]
      : [{ unitId, role: "affected" }],
    urgency: "Immediate",
    ...PLAYBOOKS.ceiling,
  };
}

/** A leak puts the ceiling of the apartment directly below at risk. */
function leakTicket(unitId: string, marks: readonly Mark[], topic: Topic): Ticket {
  const below = topic === "leak" ? unitBelow(unitId) : undefined;
  const verb = marks.length === 1 ? "goes" : "go";
  return {
    id: `plumbing-${unitId}`,
    title: `Plumbing in Unit ${unitId}`,
    summary: below
      ? `${labels(marks)} ${verb} to the plumbing playbook. Unit ${below} sits directly below, so its ceiling gets a check on the same ticket.`
      : `${labels(marks)} ${verb} to the plumbing playbook. The guest closes the stopcock until the plumber arrives.`,
    marks,
    units: below
      ? [
          { unitId, role: "affected" },
          { unitId: below, role: "check" },
        ]
      : [{ unitId, role: "affected" }],
    urgency: urgency(marks),
    ...PLAYBOOKS.plumbing,
  };
}

const BUILDING_INVITE = "If it is only one apartment, tap it in the building and send again.";

const BUILDING_TICKETS = {
  hotWater: {
    id: "building-hot-water",
    title: "Hot water for the whole building",
    summary:
      "No hot water across the building points at the central boiler, so one ticket covers every apartment.",
    ...PLAYBOOKS.boiler,
  },
  heating: {
    id: "building-heating",
    title: "Heating on several floors",
    summary:
      "Heating that is off on more than one floor points at the boiler or the heating circuit, so one ticket covers every apartment.",
    ...PLAYBOOKS.heatingCircuit,
  },
  access: {
    id: "building-entrance",
    title: "The entrance door",
    summary:
      "Every guest uses the entrance, so one ticket covers the whole building. Guests get the side-entrance code until the lock is fixed.",
    ...PLAYBOOKS.entrance,
  },
} as const;

/** A report about the whole building: one ticket that covers every apartment. */
function buildingReply(topic: keyof typeof BUILDING_TICKETS): Reply {
  const ticket = {
    ...BUILDING_TICKETS[topic],
    marks: [],
    units: affected(UNIT_IDS),
    urgency: "Immediate",
  } satisfies Ticket;
  return finish(
    [ticket],
    "I opened one ticket for the whole building.",
    BUILDING_INVITE,
    topic === "hotWater",
  );
}

/** A wet ceiling with no apartment named yet. */
function unplacedCeilingReply(): Reply {
  const ticket = {
    id: "ceiling",
    title: "A wet ceiling",
    summary:
      "Water through a ceiling usually comes from the apartment directly above, so the plumber starts there.",
    marks: [],
    units: [],
    urgency: "Immediate",
    ...PLAYBOOKS.ceiling,
  } satisfies Ticket;
  return finish(
    [ticket],
    "I opened one ticket for the plumber.",
    "Tap the apartment with the wet ceiling, and I add the apartment above it to the ticket.",
    false,
  );
}

function hostReply(): Reply {
  const ticket = {
    id: "look",
    title: "A host checks in",
    summary:
      "The message does not say what is wrong yet, so the host on duty asks the guest for a photo.",
    marks: [],
    units: [],
    urgency: "Same-day",
    ...PLAYBOOKS.look,
  } satisfies Ticket;
  return finish([ticket], "I opened one ticket for the host on duty.", INVITE, false);
}

/**
 * Groups the marked parts into tickets. Parts on the shared riser always land on one ticket; a wet ceiling adds the
 * unit above and a leak adds the unit below. Without marks, the words decide: an apartment named in the text, the
 * whole building, or the likeliest part in the demo building.
 */
export function planReply(request: ChatRequest): Reply {
  const { text, marks } = chatRequestSchema.parse(request);
  const topic = topicOf(text);
  const named = marks.length === 0 ? partInText(text) : undefined;
  const normalized = text.toLowerCase();
  const buildingWide = BUILDING_WORDS.some((word) => normalized.includes(word));

  let working = marks;
  if (marks.length === 0) {
    if (named) {
      working = [{ part: named, status: "broken" }];
    } else if (
      buildingWide &&
      (topic === "hotWater" || topic === "heating" || topic === "access")
    ) {
      return buildingReply(topic);
    } else if (topic === "ceiling") {
      return unplacedCeilingReply();
    } else if (topic === "unknown") {
      return hostReply();
    } else {
      working = [{ part: LIKELY_PART[topic], status: "broken" }];
    }
  }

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
    const ceiling = unitMarks.filter((mark) => mark.part.kind === "unit" && topic === "ceiling");
    const plumbing = unitMarks.filter(
      (mark) =>
        mark.part.kind === "stopcock" ||
        (mark.part.kind === "unit" && (topic === "leak" || topic === "hotWater")),
    );
    const other = unitMarks.filter(
      (mark) => !access.includes(mark) && !ceiling.includes(mark) && !plumbing.includes(mark),
    );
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
    if (ceiling.length > 0) tickets.push(ceilingTicket(unitId, ceiling));
    if (plumbing.length > 0) tickets.push(leakTicket(unitId, plumbing, topic));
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

  const guessed = marks.length === 0 && !named;
  const intro = guessed
    ? `From your message this sounds like ${labels(working)}. ${opened(tickets)}`
    : opened(tickets);
  return finish(tickets, intro, guessed ? INVITE : null, riserMarks.length > 0);
}
