import { z } from "zod";

export const modelHazardSchema = z.enum(["none", "possible", "emergency"]);
export type HazardLevel = z.infer<typeof modelHazardSchema>;

const strongHazards = [
  /\b(?:flood(?:ed|ing)?|burst pipe|pipe (?:has )?burst|burning smell|sparks?)\b/iu,
  /\b(?:ceilings?|walls?) (?:is |are )?(?:dripping|leaking)\b/iu,
  /\b(?:smell(?:s|ing)? (?:like |of )?gas|gas (?:leak|smell|odou?r|fumes)|on fire)\b/iu,
  /\bthere(?:['’]s| is) (?:smoke|a fire)\b/iu,
  /\bsmoke\s+(?:is\s+)?filling\b/iu,
  /\b(?:co|carbon monoxide)\s+(?:alarm|detector)\s+(?:is\s+)?(?:going off|sounding|ringing|woke)\b/iu,
  /^\s*(?:gas|smoke|fire)[.!?\s]*$/iu,
];
const liquid = /\b(?:water|rain(?:water)?|liquid)\b/iu;
const intrusion =
  /\b(?:com(?:es?|ing)\s+(?:through|out(?:\s+of)?|from)|drip(?:s|ping)?|leak(?:s|ing)?|pour(?:s|ing)?|gush(?:es|ing)?|run(?:s|ning)?\s+(?:down|from|through|out(?:\s+of)?)|seep(?:s|ing)?|flood(?:s|ing)?)\b/giu;
const buildingElement =
  /\b(?:ceilings?|lights?|lamps?|walls?|sockets?|outlets?|floors?\s+above)\b/iu;
const roomIntrusion =
  /\b(?:water|rain(?:water)?|liquid)\s+(?:(?:is|keeps|was)\s+)?(?:gush(?:es|ing)?|pour(?:s|ing)?|run(?:s|ning)?|stream(?:s|ing)?)\s+into\s+(?:\w+\s+){0,3}(?:rooms?|bedrooms?|bathrooms?|kitchens?|hallways?|apartments?|flats?)\b/iu;
const electricalFixture = /\b(?:lights?|lamps?|sockets?|outlets?)\b/iu;
const proximity = /\b(?:in(?:side)?|on|at|around|near|above|below|under|by|next\s+to)\b/iu;
const electricalWater = new RegExp(
  [
    String.raw`(?<!\b(?:bottled(?:\s+|-)|bottles?\s+of\s+))${liquid.source}(?!\s+(?:cooler|dispenser|heater)\b)\s+(?:(?:is|all)\s+)*${proximity.source}(?:\s+[\w-]+){0,3}\s+${electricalFixture.source}`,
    String.raw`${electricalFixture.source}\s+(?:(?:is|are|sitting|standing)\s+)*${proximity.source}\s+(?:the\s+)?${liquid.source}(?!\s+(?:cooler|dispenser|heater)\b)`,
    String.raw`${electricalFixture.source}(?:\s+fittings?)?\s+(?:is|are)\s+(?:wet|soaked|submerged|dripping|leaking)\b`,
  ].join("|"),
  "iu",
);
const hazardMention =
  /\b(?:smoke|fire|flames?|burning|burnt\s+(?:smell|odou?r)|sparks?|electric(?:al)?\s+shocks?|gas|carbon\s+monoxide|co|burst pipes?)\b/iu;
const alarm = /\balarms?\b/iu;
const alarmActivity =
  /\b(?:beep(?:s|ing)?|chirp(?:s|ing)?|ring(?:s|ing)?|sound(?:s|ing)?|going off)\b/iu;
const waterIssue =
  /\b(?:leak(?:s|ed|ing)?|flood(?:s|ed|ing)?|drip(?:s|ped|ping)?|seep(?:s|ed|ing)?)\b/iu;
const intrusionLocation =
  /\b(?:into|through|rooms?|bedrooms?|bathrooms?|kitchens?|hallways?|windows?|pipes?|roofs?|floors?)\b/iu;

function hasStrongWaterHazard(message: string): boolean {
  const nearbyWords = 7;
  return message.split(/[.!?;\r\n]+/u).some((clause) => {
    if (electricalWater.test(clause) || roomIntrusion.test(clause)) return true;
    for (const match of clause.matchAll(intrusion)) {
      const before = clause.slice(0, match.index).trim().split(/\s+/u).slice(-nearbyWords);
      const after = clause
        .slice(match.index + match[0].length)
        .trim()
        .split(/\s+/u)
        .slice(0, nearbyWords);
      const context = [...before, ...after].join(" ");
      if (liquid.test(context) && buildingElement.test(context)) return true;
    }
    return false;
  });
}

export function hazardLevel(message: string, modelHazard: HazardLevel | undefined): HazardLevel {
  const normalized = message.normalize("NFKC");
  if (
    modelHazard === "emergency" ||
    strongHazards.some((pattern) => pattern.test(normalized)) ||
    hasStrongWaterHazard(normalized)
  ) {
    return "emergency";
  }

  if (
    modelHazard === "possible" ||
    hazardMention.test(normalized) ||
    (alarm.test(normalized) && alarmActivity.test(normalized))
  ) {
    return "possible";
  }
  const hasLiquid = liquid.test(normalized);
  const hasBuildingElement = buildingElement.test(normalized);
  const hasWaterIssue = waterIssue.test(normalized);
  if (
    (hasLiquid && (hasBuildingElement || normalized.search(intrusion) !== -1 || hasWaterIssue)) ||
    (hasWaterIssue && (hasBuildingElement || intrusionLocation.test(normalized)))
  ) {
    return "possible";
  }
  return "none";
}
