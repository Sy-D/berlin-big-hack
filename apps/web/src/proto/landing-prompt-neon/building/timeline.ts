/**
 * The building's timeline, one position per screen: 0 is the hero (the building rests behind the field), 1 to 3 are
 * the story panels. Adapted from the landing-immersive prototype's journey, without the Europe map.
 */
export const STORY_STEPS = ["hero", "two-reports", "stopcock", "confirm"] as const;

/** Gap that opens between storeys so the riser shows, in metres. */
export const STOREY_GAP = 3.2;

export type Point = { readonly x: number; readonly y: number };
type Stop = readonly [position: number, value: number];

/** Beside the panels the building sits right of centre. In the hero it sits where the page leaves room for it. */
const STORY_ANCHOR: Point = { x: 0.24, y: 0.02 };

/**
 * Timeline position for a viewport centre between step centres (both in document pixels).
 * 0 is the first step centred, 1 the second, and so on.
 */
export function timelinePosition(stepCentres: readonly number[], viewportCentre: number): number {
  const last = stepCentres.length - 1;
  for (let index = 0; index < last; index++) {
    const start = stepCentres[index] ?? 0;
    const end = stepCentres[index + 1] ?? start;
    if (viewportCentre < end) {
      return index + Math.min(1, Math.max(0, (viewportCentre - start) / (end - start)));
    }
  }
  return Math.max(0, last);
}

/** Rest on each step while its panel is centred, and move between panels. */
export function settle(position: number): number {
  const step = Math.floor(position);
  const travel = Math.min(1, Math.max(0, (position - step - 0.15) / 0.7));
  return step + travel * travel * (3 - 2 * travel);
}

function track(stops: readonly Stop[], position: number): number {
  const [first] = stops;
  if (!first) return 0;
  let [from, value] = first;
  for (const [to, next] of stops) {
    if (position <= to) {
      return to === from ? next : value + ((next - value) * (position - from)) / (to - from);
    }
    from = to;
    value = next;
  }
  return value;
}

const tracks = {
  /** Storeys part so the riser shows, and close again for the overview at the end. */
  gap: [
    [0.35, 0],
    [1, STOREY_GAP],
    [2.35, STOREY_GAP],
    [2.9, 0],
  ],
  /** Everything around unit 4 moves out of the way for the close-up, in metres. */
  clear: [
    [1.3, 0],
    [1.9, 20],
    [2.3, 20],
    [2.85, 0],
  ],
  unit4: [
    [0.3, 0],
    [0.7, 1],
    [1.35, 1],
    [1.6, 0],
    [2.5, 0],
    [2.85, 1],
  ],
  unit7: [
    [0.7, 0],
    [1, 1],
    [1.35, 1],
    [1.6, 0],
    [2.5, 0],
    [2.85, 1],
  ],
  /** How much of the shared riser is lit, growing from unit 4 after the second report. */
  riser: [
    [0.65, 0],
    [0.95, 1],
  ],
  /** The lit riser drawn through floors and walls. Close up, the pipe itself glows instead. */
  xray: [
    [0.75, 0],
    [0.9, 1],
    [1.4, 1],
    [1.9, 0],
    [2.5, 0],
    [2.85, 1],
  ],
  /** Riser and stopcock inside unit 4. */
  fault: [
    [1.4, 0],
    [1.9, 1],
    [2.3, 1],
    [2.7, 0],
  ],
  faultLabel: [
    [1.7, 0],
    [1.95, 1],
    [2.25, 1],
    [2.45, 0],
  ],
} as const satisfies Record<string, readonly Stop[]>;

export type SceneState = { readonly [Name in keyof typeof tracks]: number };

/** Everything in the scene that changes with the timeline, apart from the camera. */
export function sceneState(position: number): SceneState {
  return {
    gap: track(tracks.gap, position),
    clear: track(tracks.clear, position),
    unit4: track(tracks.unit4, position),
    unit7: track(tracks.unit7, position),
    riser: track(tracks.riser, position),
    xray: track(tracks.xray, position),
    fault: track(tracks.fault, position),
    faultLabel: track(tracks.faultLabel, position),
  };
}

/**
 * Where the point the camera looks at sits in the viewport, as a fraction from the centre: the hero's slot for the
 * building first, then right of the panels.
 */
export function sceneAnchor(position: number, hero: Point): Point {
  const travel = Math.min(1, Math.max(0, position / 0.8));
  return {
    x: hero.x + (STORY_ANCHOR.x - hero.x) * travel,
    y: hero.y + (STORY_ANCHOR.y - hero.y) * travel,
  };
}
