import { expect, test } from "bun:test";
import { type Dot, spreadOffsets } from "./spread";

/** Where the dots end up, and the space left between each pair's edges. */
function gaps(dots: readonly Dot[]) {
  const offsets = spreadOffsets(dots, 4);
  const moved = dots.map((dot, index) => ({
    ...dot,
    x: dot.x + (offsets[index]?.x ?? 0),
    y: dot.y + (offsets[index]?.y ?? 0),
  }));
  return {
    moved,
    between: moved.flatMap((a, i) =>
      moved.slice(i + 1).map((b) => Math.hypot(b.x - a.x, b.y - a.y) - a.radius - b.radius),
    ),
  };
}

test("dots that keep the gap stay where they are", () => {
  const dots = [
    { x: 0, y: 0, radius: 7 },
    { x: 20, y: 0, radius: 7 },
  ];
  expect(gaps(dots).moved).toEqual(dots);
});

test("touching dots move apart, half each, along the line between them until the gap holds", () => {
  const { moved, between } = gaps([
    { x: 0, y: 0, radius: 11 },
    { x: 0, y: 6, radius: 7 },
  ]);
  expect(between[0]).toBeCloseTo(4);
  expect(moved.map(({ y }) => y)).toEqual([-8, 14]);
  for (const { x } of moved) expect(x).toBeCloseTo(0);
});

test("dots on the same point split sideways", () => {
  const { moved, between } = gaps([
    { x: 5, y: 5, radius: 7 },
    { x: 5, y: 5, radius: 7 },
  ]);
  expect(between[0]).toBeCloseTo(4);
  expect(moved.map(({ y }) => y)).toEqual([5, 5]);
});
