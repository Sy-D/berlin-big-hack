/** The steps of the scroll journey, in page order. A step's index is its position on the timeline. */
export const steps = ["europe", "report", "riser", "ticket", "unit", "fault"] as const;
export type Step = (typeof steps)[number];

/** How far the Europe map magnifies before the building fills the frame. */
export const MAP_ZOOM = 10;

/** Gap that opens between storeys so the riser shows, in metres. */
export const STOREY_GAP = 3.2;

/** Where the scene sits in the viewport while panels scroll on the left, as a fraction from the centre. */
export const SCENE_ANCHOR = { x: 0.2, y: 0.02 } as const;

export type Point = { readonly x: number; readonly y: number };
type Stop = readonly [position: number, value: number];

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
  /** Storeys drift apart once the first report is in. */
  gap: [
    [1.05, 0],
    [1.9, STOREY_GAP],
  ],
  /** Everything around unit 4 moves out of the way for the close-up, in metres. */
  clear: [
    [3.05, 0],
    [3.85, 20],
  ],
  unit4: [
    [0.6, 0],
    [0.95, 1],
    [3.2, 1],
    [3.6, 0],
  ],
  unit4Label: [
    [0.82, 0],
    [0.98, 1],
    [3.15, 1],
    [3.4, 0],
  ],
  unit7: [
    [1.25, 0],
    [1.6, 1],
    [3.15, 1],
    [3.4, 0],
  ],
  /** How much of the shared riser is lit, growing from unit 4 after the second report. */
  riser: [
    [1.55, 0],
    [2, 1],
  ],
  /** The lit riser drawn through floors and walls. Close up, the pipe itself glows instead. */
  xray: [
    [1.55, 0],
    [1.7, 1],
    [3.2, 1],
    [4, 0],
  ],
  /** Riser and stopcock inside unit 4. */
  fault: [
    [3.4, 0],
    [4, 0.7],
    [5, 1],
  ],
  faultLabel: [
    [4.4, 0],
    [4.85, 1],
  ],
  /** The left edge fades to paper so the panels stay readable over the scene. */
  scrim: [
    [0.2, 0],
    [0.8, 1],
  ],
} as const satisfies Record<string, readonly Stop[]>;

export type SceneState = { readonly [Name in keyof typeof tracks]: number };

/** Everything in the scene that changes with the timeline, apart from the camera. */
export function sceneState(position: number): SceneState {
  return {
    gap: track(tracks.gap, position),
    clear: track(tracks.clear, position),
    unit4: track(tracks.unit4, position),
    unit4Label: track(tracks.unit4Label, position),
    unit7: track(tracks.unit7, position),
    riser: track(tracks.riser, position),
    xray: track(tracks.xray, position),
    fault: track(tracks.fault, position),
    faultLabel: track(tracks.faultLabel, position),
    scrim: track(tracks.scrim, position),
  };
}

/** Where the point the camera looks at sits in the viewport, as a fraction from the centre. */
export function sceneAnchor(position: number, berlin: Point): Point {
  const travel = Math.min(1, Math.max(0, position));
  return {
    x: berlin.x + (SCENE_ANCHOR.x - berlin.x) * travel,
    y: berlin.y + (SCENE_ANCHOR.y - berlin.y) * travel,
  };
}

/**
 * The Europe map during the first leg. It magnifies around Berlin at the rate the building grows,
 * so the map and the 3D scene read as one camera move.
 */
export function mapView(position: number, berlin: Point) {
  const travel = Math.min(1, Math.max(0, position));
  const anchor = sceneAnchor(position, berlin);
  return {
    zoom: MAP_ZOOM ** travel,
    shift: { x: anchor.x - berlin.x, y: anchor.y - berlin.y },
    opacity: 1 - Math.min(1, travel / 0.6) ** 2,
  };
}
