// Voice ring: a ring of light that bends with a voice. Our own canvas drawing in the spirit of the
// `voice-ring` React component (libraries.dev), kept dependency-free for these plain pages: no React,
// no inline styles, no blob: or data: URLs.
//
//   const ring = createVoiceRing(canvas);
//   ring.set("listening", micAnalyser);  // idle | listening | processing | speaking
//   ring.destroy();
const RING_STOPS = ["#b9de4f", "#62c48c", "#58a9d6", "#8f7de0", "#e07fae", "#b9de4f"];
const RING_POINTS = 160;
const VOICE_BANDS_HZ = [100, 300, 1000, 4000]; // chest, vowels, sibilance

function createVoiceRing(canvas) {
  const g = canvas.getContext("2d");
  const still = matchMedia("(prefers-reduced-motion: reduce)");
  const time = new Uint8Array(1024);
  const freq = new Uint8Array(1024);
  let state = "idle";
  let source = null;
  let frame = 0;
  let last = 0;
  let t = 0;
  let spin = 0;
  let level = 0; // fast envelope
  let soft = 0; // slow envelope, for shape
  let colour = 0; // 0 grey … 1 full spectrum
  let shrink = 0; // processing contraction
  const bands = [0, 0, 0];

  function fit() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.round(canvas.clientWidth * dpr);
    const h = Math.round(canvas.clientHeight * dpr);
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    return dpr;
  }

  function listen(dt) {
    const voiced = source && (state === "listening" || state === "speaking");
    let rms = 0;
    if (voiced) {
      source.getByteTimeDomainData(time);
      let sum = 0;
      for (const v of time) sum += ((v - 128) / 128) ** 2;
      rms = Math.min(1, Math.sqrt(sum / time.length) * 4);
      source.getByteFrequencyData(freq);
      const hzPerBin = source.context.sampleRate / 2 / source.frequencyBinCount;
      const edges = VOICE_BANDS_HZ.map((hz) => Math.min(freq.length, Math.round(hz / hzPerBin)));
      for (let b = 0; b < 3; b++) {
        let s = 0;
        for (let i = edges[b]; i < edges[b + 1]; i++) s += freq[i];
        const v = s / Math.max(1, edges[b + 1] - edges[b]) / 255;
        bands[b] += (v - bands[b]) * Math.min(1, dt * 10);
      }
    } else {
      for (let b = 0; b < 3; b++) bands[b] *= Math.max(0, 1 - dt * 4);
    }
    const gate = rms < 0.04 ? 0 : rms;
    level += (gate - level) * Math.min(1, dt * (gate > level ? 16 : 4));
    soft += (level - soft) * Math.min(1, dt * 3);
    const lit = state === "idle" ? 0 : 1;
    colour += (lit - colour) * Math.min(1, dt * 5);
    const working = state === "processing" ? 1 : 0;
    shrink += (working - shrink) * Math.min(1, dt * 4);
  }

  function loop(at) {
    const dt = Math.min(0.05, last ? (at - last) / 1000 : 0.016);
    last = at;
    listen(dt);
    t += dt * (0.35 + soft * 1.6);
    spin += dt * (0.25 + shrink * 2.4 + level * 0.8);
    draw(false);
    frame = requestAnimationFrame(loop);
  }

  function path(cx, cy, r, amp, phase) {
    g.beginPath();
    for (let i = 0; i <= RING_POINTS; i++) {
      const a = (i / RING_POINTS) * Math.PI * 2;
      const bend =
        Math.sin(a * 2 + t * 1.3 + phase) * (0.35 + bands[0]) +
        Math.sin(a * 3 - t * 1.7 + phase * 2) * (0.25 + bands[1]) +
        Math.sin(a * 5 + t * 2.3 - phase) * (0.15 + bands[2] * 0.8);
      const rr = r * (1 + amp * bend);
      const x = cx + Math.cos(a) * rr;
      const y = cy + Math.sin(a) * rr;
      if (i) g.lineTo(x, y);
      else g.moveTo(x, y);
    }
    g.closePath();
  }

  function paint(cx, cy) {
    if (colour < 0.02) return "#939393";
    const grad = g.createConicGradient(spin, cx, cy);
    RING_STOPS.forEach((c, i) => grad.addColorStop(i / (RING_STOPS.length - 1), c));
    return grad;
  }

  function draw(calm) {
    const dpr = fit();
    const w = canvas.width / dpr;
    const h = canvas.height / dpr;
    const cx = w / 2;
    const cy = h / 2;
    const r = Math.min(w, h) * 0.27 * (1 - shrink * 0.1 + soft * 0.08);
    const amp = calm ? 0.02 : 0.015 + soft * 0.09 + shrink * 0.01;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, h);
    g.lineJoin = "round";
    const stroke = paint(cx, cy);
    // Halo: the ring's own light, blurred, stronger while a voice is heard.
    g.save();
    g.globalAlpha = 0.18 + colour * 0.22 + level * 0.3;
    g.filter = `blur(${8 + soft * 6}px)`;
    g.strokeStyle = stroke;
    g.lineWidth = 10 + soft * 10;
    path(cx, cy, r, amp, 0);
    g.stroke();
    g.restore();
    // Two loops of the ring, slightly out of phase, so it reads as a band rather than a line.
    g.strokeStyle = stroke;
    g.globalAlpha = 0.45 + colour * 0.2;
    g.lineWidth = 1.5;
    path(cx, cy, r * 0.97, amp * 1.2, 1.7);
    g.stroke();
    g.globalAlpha = 1;
    g.lineWidth = 2.5 + soft * 2;
    path(cx, cy, r, amp, 0);
    g.stroke();
  }

  function settle() {
    // Reduced motion: no animation, one still frame per state.
    colour = state === "idle" ? 0 : 1;
    shrink = state === "processing" ? 1 : 0;
    level = soft = 0;
    draw(true);
  }

  function run() {
    cancelAnimationFrame(frame);
    frame = 0;
    last = 0;
    if (still.matches) settle();
    else frame = requestAnimationFrame(loop);
  }

  still.addEventListener("change", run);
  run();

  return {
    set(next, analyser) {
      state = next;
      source = analyser || null;
      if (still.matches) settle();
    },
    destroy() {
      cancelAnimationFrame(frame);
      still.removeEventListener("change", run);
      source = null;
    },
  };
}

window.createVoiceRing = createVoiceRing;
