import { z } from "zod";
import { layout } from "../landing-prompt-neon/building/building-layout";
import { demoBuilding } from "../landing-prompt-neon/building/demo-building";

/** What a guest can mark in the model: a whole apartment or one of its fittings. */
export const PART_KINDS = ["unit", "riser", "stopcock", "keyBox", "frontDoor"] as const;
export type PartKind = (typeof PART_KINDS)[number];

export const MARK_STATUSES = ["broken", "attention"] as const;
export type MarkStatus = (typeof MARK_STATUSES)[number];

export const STATUS_LABEL = {
  broken: "Not working",
  attention: "Needs attention",
} as const satisfies Record<MarkStatus, string>;

export const UNIT_IDS = layout.units.map((unit) => unit.unitId);
const riser = demoBuilding.sharedAssets.find((asset) => asset.kind === "riser");
/** The units the shared hot-water riser runs through. */
export const RISER_UNIT_IDS: readonly string[] = riser?.units ?? [];

const unitIdSchema = z.string().refine((id) => UNIT_IDS.includes(id), "Unknown unit");

export const partSchema = z.object({ kind: z.enum(PART_KINDS), unitId: unitIdSchema });
export type Part = z.infer<typeof partSchema>;

export const markSchema = z.object({ part: partSchema, status: z.enum(MARK_STATUSES) });
export type Mark = z.infer<typeof markSchema>;

export function partKey(part: Part) {
  return `${part.kind}:${part.unitId}`;
}

/**
 * A part's name in two pieces: the words on screen and the words only a screen reader needs where the list already
 * says which unit it is. Together they read "Riser in Unit 4".
 */
export function partName({ kind, unitId }: Part): readonly [shown: string, rest: string] {
  switch (kind) {
    case "unit":
      return [`Unit ${unitId}`, ""];
    case "riser":
      return ["Riser", ` in Unit ${unitId}`];
    case "stopcock":
      return ["Stopcock", ` in Unit ${unitId}`];
    case "keyBox":
      return ["Key box", ` of Unit ${unitId}`];
    case "frontDoor":
      return ["Front door", ` of Unit ${unitId}`];
  }
}

export function partLabel(part: Part) {
  return partName(part).join("");
}

/** The parts of one unit. Only the units on the shared riser have a riser to mark. */
export function partsOfUnit(unitId: string): Part[] {
  return PART_KINDS.filter((kind) => kind !== "riser" || RISER_UNIT_IDS.includes(unitId)).map(
    (kind) => ({ kind, unitId }),
  );
}

/**
 * Which apartment sits directly above which. Stacked units share the riser and the ceiling between them: a wet ceiling
 * points at the unit above, a leak puts the ceiling of the unit below at risk. The top floor (Units 7, 8 and 9) has
 * no apartment above.
 */
export const UNIT_ABOVE = [
  { unitId: "1", above: "4" },
  { unitId: "2", above: "5" },
  { unitId: "3", above: "6" },
  { unitId: "4", above: "7" },
  { unitId: "5", above: "8" },
  { unitId: "6", above: "9" },
] as const;

export function unitAbove(unitId: string): string | undefined {
  return UNIT_ABOVE.find((pair) => pair.unitId === unitId)?.above;
}

export function unitBelow(unitId: string): string | undefined {
  return UNIT_ABOVE.find((pair) => pair.above === unitId)?.unitId;
}

/** Every part a guest can mark, so a message never carries more marks than the building has parts. */
export const MAX_MARKS = UNIT_IDS.flatMap((unitId) => partsOfUnit(unitId)).length;

/** "Unit 4", "Units 4 and 7", "Units 1, 4 and 7". */
export function unitList(unitIds: readonly string[]) {
  const sorted = unitIds.toSorted((a, b) => Number(a) - Number(b));
  const last = sorted.at(-1);
  if (sorted.length <= 1) return `Unit ${last ?? ""}`;
  return `Units ${sorted.slice(0, -1).join(", ")} and ${last}`;
}

/** Adds the part with the chosen status, or removes it when it is already marked. */
export function toggleMark(marks: readonly Mark[], part: Part, status: MarkStatus): Mark[] {
  const key = partKey(part);
  if (marks.some((mark) => partKey(mark.part) === key)) {
    return marks.filter((mark) => partKey(mark.part) !== key);
  }
  return [...marks, { part, status }];
}
