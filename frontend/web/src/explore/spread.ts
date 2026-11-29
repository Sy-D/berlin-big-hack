/** A dot on screen: its centre in pixels and its radius. */
export interface Dot {
  readonly x: number;
  readonly y: number;
  readonly radius: number;
}

/**
 * Offsets that push touching dots apart along the line between their centres, half each, until `gap` pixels lie
 * between their edges. One pass over all pairs: enough for the few dots a level shows.
 */
export function spreadOffsets(dots: readonly Dot[], gap: number) {
  const offsets = dots.map(() => ({ x: 0, y: 0 }));
  for (const [i, a] of dots.entries()) {
    for (const [k, b] of dots.slice(i + 1).entries()) {
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const distance = Math.hypot(dx, dy);
      const push = (a.radius + b.radius + gap - distance) / 2;
      const first = offsets[i];
      const second = offsets[i + 1 + k];
      if (push <= 0 || !first || !second) continue;
      const [ux, uy] = distance > 0 ? [dx / distance, dy / distance] : [1, 0];
      first.x -= ux * push;
      first.y -= uy * push;
      second.x += ux * push;
      second.y += uy * push;
    }
  }
  return offsets;
}
