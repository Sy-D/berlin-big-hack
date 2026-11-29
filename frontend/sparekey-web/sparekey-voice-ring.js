// Voice ring for Poppy: loops of ink that a voice opens into a turning globe, with a lime glow while
// someone speaks. Our own canvas port of the libraries.dev `voice-ring` idea (MIT), written for these
// vanilla pages: no React, no injected styles, no blob: or data: URLs, so it runs under the strict CSP.
// States: idle, listening (the guest speaks), processing (waiting), speaking (Poppy answers).

const LOOPS = 5;
const POINTS = 96;
const TILT = 0.38;
const INK = "18, 18, 18";
const LIME = "221, 242, 153";
const MOTION = {
  idle: { open: 0.08, spin: 0.12, glow: 0, wobble: 0.006 },
  processing: { open: 0.42, spin: 1.1, glow: 0.12, wobble: 0.01 },
  listening: { open: 0.3, spin: 0.35, glow: 0.6, wobble: 0.05 },
  speaking: { open: 0.38, spin: 0.55, glow: 0.3, wobble: 0.045 },
};

function speechEnvelope(t) {
  const syllables = Math.max(0, Math.sin(t * 8.7) * 0.65 + Math.sin(t * 3.1 + 1.3) * 0.45);
  return Math.min(1, syllables * (0.65 + 0.35 * Math.sin(t * 0.9)));
}

export function mountVoiceRing(canvas, readLevel = () => 0) {
  const context = canvas.getContext("2d");
  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
  let state = "idle";
  let open = MOTION.idle.open;
  let glow = 0;
  let energy = 0;
  let spin = 0;
  let previous = performance.now();
  let frame = 0;
  let pixels = 1;
  let size = 0;

  function loopPath(index, radius, wobble, t) {
    // Loop 0 is the ring itself and always faces the viewer; the others fan out into meridians and turn.
    const spread = Math.min(1, open * 1.6);
    const angle =
      index === 0 ? 0 : ((index - 0.5) / (LOOPS - 1) - 0.5) * Math.PI * spread + spin * spread;
    const cosA = Math.cos(angle);
    const sinA = Math.sin(angle);
    const front = new Path2D();
    const back = new Path2D();
    let previousPoint = null;
    for (let step = 0; step <= POINTS; step++) {
      const theta = (step / POINTS) * Math.PI * 2;
      const bend =
        1 +
        wobble *
          (Math.sin(theta * 3 + t * 2.3 + index) + 0.6 * Math.sin(theta * 5 - t * 3.1 + index * 2));
      const r = radius * bend;
      const x = r * Math.cos(theta) * cosA;
      const y = r * Math.sin(theta);
      const z = r * Math.cos(theta) * sinA;
      const point = {
        x,
        y: y * Math.cos(TILT) - z * Math.sin(TILT),
        z: y * Math.sin(TILT) + z * Math.cos(TILT),
      };
      if (previousPoint) {
        const path = point.z + previousPoint.z >= 0 ? front : back;
        path.moveTo(previousPoint.x, previousPoint.y);
        path.lineTo(point.x, point.y);
      }
      previousPoint = point;
    }
    return { front, back };
  }

  function draw(t) {
    const centre = size / 2;
    const radius = size * 0.34;
    context.setTransform(pixels, 0, 0, pixels, 0, 0);
    context.clearRect(0, 0, size, size);
    if (glow > 0.01) {
      const halo = context.createRadialGradient(
        centre,
        centre,
        radius * 0.2,
        centre,
        centre,
        radius * 1.45,
      );
      halo.addColorStop(0, `rgba(${LIME}, ${(0.85 * glow).toFixed(3)})`);
      halo.addColorStop(0.7, `rgba(${LIME}, ${(0.35 * glow).toFixed(3)})`);
      halo.addColorStop(1, `rgba(${LIME}, 0)`);
      context.fillStyle = halo;
      context.fillRect(0, 0, size, size);
    }
    context.translate(centre, centre);
    context.lineCap = "round";
    const wobble = MOTION[state].wobble * (0.35 + energy * 1.4);
    for (let index = LOOPS - 1; index >= 0; index--) {
      const { front, back } = loopPath(index, radius, wobble, t);
      const weight = index === 0 ? 2 : 1.25;
      context.lineWidth = weight;
      context.strokeStyle = `rgba(${INK}, ${index === 0 ? 0.28 : 0.12})`;
      context.stroke(back);
      context.strokeStyle = `rgba(${INK}, ${index === 0 ? 0.95 : 0.55})`;
      context.stroke(front);
    }
  }

  function tick(now) {
    frame = 0;
    const dt = Math.min(0.05, (now - previous) / 1000);
    previous = now;
    const t = now / 1000;
    const motion = MOTION[state];
    let target = 0;
    if (state === "listening") target = Math.min(1, Math.max(0, readLevel()));
    if (state === "speaking") target = speechEnvelope(t);
    energy += (target - energy) * (target > energy ? 0.45 : 0.12);
    const openTarget =
      motion.open + (state === "listening" || state === "speaking" ? energy * 0.55 : 0);
    open += (openTarget - open) * Math.min(1, dt * 6);
    glow += (motion.glow * (0.6 + energy * 0.8) - glow) * Math.min(1, dt * 5);
    spin += motion.spin * dt;
    draw(t);
    const settled = state === "idle" && Math.abs(open - motion.open) < 0.002 && glow < 0.01;
    if (!settled) frame = requestAnimationFrame(tick);
  }

  function render() {
    if (!size) return;
    if (reducedMotion.matches) {
      cancelAnimationFrame(frame);
      frame = 0;
      const motion = MOTION[state];
      open = motion.open;
      glow = motion.glow;
      energy = 0;
      draw(0);
      return;
    }
    if (!frame) {
      previous = performance.now();
      frame = requestAnimationFrame(tick);
    }
  }

  function resize() {
    pixels = Math.min(window.devicePixelRatio || 1, 2);
    size = canvas.clientWidth;
    canvas.width = Math.round(size * pixels);
    canvas.height = Math.round(size * pixels);
    draw(performance.now() / 1000);
    render();
  }

  new ResizeObserver(resize).observe(canvas);
  reducedMotion.addEventListener("change", render);
  return {
    setState(next) {
      if (!MOTION[next] || next === state) return;
      state = next;
      canvas.dataset.state = next;
      render();
    },
  };
}
