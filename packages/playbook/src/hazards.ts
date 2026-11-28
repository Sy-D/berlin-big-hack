import { z } from "zod";

export const modelHazardSchema = z.enum(["none", "possible", "emergency"]);
export type HazardLevel = z.infer<typeof modelHazardSchema>;

const strongHazards = [
  /\b(?:flood(?:ed|ing)?|burst pipe|pipe (?:has )?burst|burning smell|sparks?)\b/iu,
  /\b(?:ceilings?|walls?) (?:is |are )?(?:dripping|leaking)\b/iu,
  /\b(?:smell(?:s|ing)? (?:like |of )?gas|gas (?:leak|smell|odou?r|fumes)|(?:caught|catches|catching|on) fire|in flames)\b/iu,
  /\bthere(?:['’]s| is) (?:smoke|a fire)\b/iu,
  /\b(?:smoke|flames)\s+(?:(?:is|are|was|were|keeps?|now|still)\s+)*(?:filling|coming\s+(?:out|from|through)|pouring|billowing|shooting|spreading)\b/iu,
  /\bthere\s+are\s+flames\b/iu,
  /^\s*(?:gas|smoke|fire|flames)[.!?\s]*$/iu,
];
const activeCoAlarm =
  /\b(?:co|carbon\s+monoxide)\s+(?:alarms?|detectors?)\s+(?:(?:is|are|has|have|been|was|were|just|still|suddenly|started|keeps?|won['’]t\s+stop)\s+)*(?:go(?:es|ing)\s+off|went\s+off|sound(?:s|ed|ing)?|ring(?:s|ing)?|rang|beep(?:s|ed|ing)?|blar(?:es|ed|ing)|woke)\b/iu;
const smokeOrFireAlarmWithSmoke =
  /\b(?:smoke|fire)\s+alarms?\b[^.!?;]*\b(?:going\s+off|goes\s+off|went\s+off|sound(?:s|ing)?|ring(?:s|ing)?|beep(?:s|ing)?)\b[^.!?;]*\b(?:smok(?:e|y)|fire|flames?|burning)\b(?<!\bno\s+(?:smoke|fire))/iu;
const alarmMaintenance = /\b(?:batter(?:y|ies)|maintenance|test(?:s|ed|ing)?)\b/iu;
const liquid = /\b(?:water|rain(?:water)?|liquid)\b/iu;
const standingWater =
  /\b(?:puddles?|pools?\s+of\s+water|standing\s+water|soaked\s+(?:carpet|floor))\b/iu;
const electricalNear =
  /\b(?:plugs?|sockets?|outlets?|cables?|extension(?:\s+leads?|\s+cords?)?|power\s+strips?|fuse\s*box)\b/iu;
const intrusion =
  /\b(?:com(?:es?|ing)\s+(?:in(?:\s+through)?|through|out(?:\s+of)?|from)|drip(?:s|ping)?|leak(?:s|ing)?|pour(?:s|ing)?|gush(?:es|ing)?|(?:run(?:s|ning)?|flow(?:s|ing)?)\s+(?:down|from|through|out(?:\s+of)?)|seep(?:s|ing)?|flood(?:s|ing)?)\b/giu;
const buildingElement =
  /\b(?:ceilings?|lights?|lamps?|walls?|windows?|roofs?|sockets?|outlets?|floors?\s+above)\b/iu;
const roomIntrusion =
  /\b(?:water|rain(?:water)?|liquid)\s+(?:(?:is|keeps|was)\s+)?(?:gush(?:es|ing)?|pour(?:s|ing)?|run(?:s|ning)?|stream(?:s|ing)?)\s+into\s+(?:\w+\s+){0,3}(?:rooms?|bedrooms?|bathrooms?|kitchens?|hallways?|apartments?|flats?)\b/iu;
const electricalFixture = /\b(?:lights?|lamps?|sockets?|outlets?)\b/iu;
const contact = /\b(?:in(?:side)?|on|all\s+around)\b/iu;
const waterContainer = /\b(?:bottles?|cups?|glasses?|jugs?|pitchers?)\b/iu;
const electricalWater = new RegExp(
  [
    String.raw`(?<!\b(?:bottled|drinking)[\s-]|${waterContainer.source}\s+of\s+)${liquid.source}(?!\s+(?:cooler|dispenser|heater)\b)\s+(?:is\s+)?${contact.source}(?:\s+(?!${waterContainer.source})[\w-]+){0,3}\s+${electricalFixture.source}`,
    String.raw`${electricalFixture.source}\s+(?:(?:is|are|sitting|standing)\s+)*${contact.source}\s+(?:the\s+)?${liquid.source}(?!\s+(?:cooler|dispenser|heater)\b)`,
    String.raw`${electricalFixture.source}(?:\s+fittings?)?\s+(?:is|are)\s+(?:wet|soaked|submerged|dripping|leaking)\b`,
  ].join("|"),
  "iu",
);
const hazardMention =
  /\b(?:smoke|fire|flames?|burning|burnt|burned|sparks?|electric(?:al)?\s+shocks?|gas|carbon\s+monoxide|co|burst pipes?)\b/iu;
const alarm = /\balarms?\b/iu;
const alarmActivity =
  /\b(?:beep(?:s|ing)?|chirp(?:s|ing)?|ring(?:s|ing)?|sound(?:s|ing)?|going off)\b/iu;
const waterIssue =
  /\b(?:leak(?:s|ed|ing)?|flood(?:s|ed|ing)?|drip(?:s|ped|ping)?|seep(?:s|ed|ing)?)\b/iu;
const intrusionLocation =
  /\b(?:into|through|rooms?|bedrooms?|bathrooms?|kitchens?|hallways?|windows?|pipes?|roofs?|floors?)\b/iu;

function hasStrongWaterHazard(clause: string): boolean {
  const nearbyWords = 7;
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
}

export function hazardLevel(message: string, modelHazard: HazardLevel | undefined): HazardLevel {
  const normalized = message.normalize("NFKC");
  if (
    modelHazard === "emergency" ||
    strongHazards.some((pattern) => pattern.test(normalized)) ||
    normalized
      .split(/[.!?;\r\n]+/u)
      .some(
        (clause) =>
          (activeCoAlarm.test(clause) && !alarmMaintenance.test(clause)) ||
          (smokeOrFireAlarmWithSmoke.test(clause) && !alarmMaintenance.test(clause)) ||
          hasStrongWaterHazard(clause),
      )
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
    (hasWaterIssue && (hasBuildingElement || intrusionLocation.test(normalized))) ||
    (standingWater.test(normalized) && (electricalNear.test(normalized) || hasBuildingElement))
  ) {
    return "possible";
  }
  return "none";
}
