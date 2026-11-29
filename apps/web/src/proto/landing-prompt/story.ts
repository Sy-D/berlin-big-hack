/**
 * The demo story behind the prompt. Guest-facing sentences come from the hot-water playbook in
 * packages/playbook (ack, the sink question, the resolved line); the rest is landing copy.
 */

export type Story = "hot_water" | "lockout" | "handover";

const hotWater =
  /\b(?:hot water|no hot|cold (?:water|shower)|(?:shower|water) (?:is |stays |runs |went )?cold)\b/iu;
const lockout = /\b(?:key ?box|locked out|lock|door code|keys?)\b/iu;

/** Which demo flow answers the message. Only the hot-water playbook runs end to end here. */
export function storyFor(message: string): Story {
  if (hotWater.test(message)) return "hot_water";
  if (lockout.test(message)) return "lockout";
  return "handover";
}

export const suggestions = [
  "No hot water in the shower",
  "Key box won't open",
  "Wi-Fi is down",
  "Sink leaking under the cabinet",
] as const;

export const hotWaterExample = "The shower drains slowly and the hot water is gone";

/** The hot-water run, one stage per role handing the case on. */
export const stages = ["asked", "approval", "assigned", "confirm", "closed", "reopened"] as const;
export type Stage = (typeof stages)[number];
