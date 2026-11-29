export interface SunAndSkyState {
  phaseLabel: string;
  /** Sun position in world coordinates */
  sunPosition: [number, number, number];
  sunColor: string;
  sunIntensity: number;
  hemiSkyColor: string;
  hemiGroundColor: string;
  hemiIntensity: number;
  backgroundColor: string;
  fogColor: string;
  fogDensity: number;
  /** 0 = bright day, 1 = full night */
  nightFactor: number;
  /** 0..1 peak at golden hour (~16:45) */
  goldenFactor: number;
  /** Courtyard / window warm glow multiplier */
  lampIntensity: number;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * Math.max(0, Math.min(1, t));
}

function lerpHex(hexA: string, hexB: string, t: number): string {
  const clamped = Math.max(0, Math.min(1, t));
  const a = parseInt(hexA.slice(1), 16);
  const b = parseInt(hexB.slice(1), 16);
  const ar = (a >> 16) & 255;
  const ag = (a >> 8) & 255;
  const ab = a & 255;
  const br = (b >> 16) & 255;
  const bg = (b >> 8) & 255;
  const bb = b & 255;
  const r = Math.round(lerp(ar, br, clamped));
  const g = Math.round(lerp(ag, bg, clamped));
  const bl = Math.round(lerp(ab, bb, clamped));
  return `#${((1 << 24) + (r << 16) + (g << 8) + bl).toString(16).slice(1)}`;
}

/**
 * Computes sun angle, warm/cool lighting contrast, and sky/fog atmosphere
 * from replay minutes after Sat 28 Nov 10:00 (0 = 10:00, 405 = 16:45, 510 = 18:30, 820 = 23:40).
 */
export function computeSunAndSky(
  minutesFrom1000: number,
  darkStage: boolean,
): SunAndSkyState {
  const clamped = Math.max(0, Math.min(880, minutesFrom1000));
  const hourFloat = 10 + clamped / 60; // 10.0 to 24.67

  // Berlin late-November solar arc: rises earlier, peaks ~12:15, golden hour ~16:15-17:15, dusk ~18:00
  const goldenFactor = Math.exp(-Math.pow((hourFloat - 16.65) / 1.05, 2));
  const nightFactor =
    hourFloat <= 16.5
      ? 0
      : hourFloat >= 18.8
        ? 1
        : (hourFloat - 16.5) / (18.8 - 16.5);

  let phaseLabel = 'Morning';
  if (hourFloat >= 11.75 && hourFloat < 15.2) phaseLabel = 'Midday';
  else if (hourFloat >= 15.2 && hourFloat < 17.5) phaseLabel = 'Golden Hour';
  else if (hourFloat >= 17.5 && hourFloat < 19.0) phaseLabel = 'Blue Hour';
  else if (hourFloat >= 19.0) phaseLabel = 'Night';

  // Sun sweeps from SE (morning) -> S (midday) -> SW low warm angle (golden hour) -> moon/ambient at night
  const solarProgress = Math.min(1, Math.max(0, (hourFloat - 9.5) / 9.0));
  const azimuth = lerp(-0.9, 1.25, solarProgress); // radians around Y
  const elevation = Math.max(0.14, Math.sin(solarProgress * Math.PI) * 0.92);
  const radius = 38;
  const sunX = Math.sin(azimuth) * Math.cos(elevation) * radius;
  const sunY = Math.max(5.5, Math.sin(elevation) * radius);
  const sunZ = Math.cos(azimuth) * Math.cos(elevation) * radius;

  // Color temperature shifts: crisp warm morning -> clear daylight -> rich golden amber -> cool slate moonlight
  let sunColor = '#fff5e4';
  if (goldenFactor > 0.2) {
    sunColor = lerpHex('#fff2db', '#ffaa52', Math.min(1, goldenFactor * 1.15));
  }
  if (nightFactor > 0.25) {
    sunColor = lerpHex(sunColor, '#7f9cd9', nightFactor);
  }

  const daySunIntensity = lerp(2.15, 1.95, goldenFactor) * (1 - nightFactor * 0.72);
  const sunIntensity = darkStage
    ? Math.max(0.62, daySunIntensity * 0.88)
    : Math.max(0.55, daySunIntensity);

  const hemiSkyDay = lerpHex('#cfe2f7', '#f5cba0', goldenFactor * 0.65);
  const hemiSkyColor = lerpHex(hemiSkyDay, '#263452', nightFactor);
  const hemiGroundColor = lerpHex(
    lerpHex('#57524a', '#4a3d33', goldenFactor),
    '#15161c',
    nightFactor,
  );
  const hemiIntensity = lerp(0.85, 0.42, nightFactor);

  // Sky / backdrop continuity
  let backgroundColor: string;
  if (darkStage) {
    const stageDay = lerpHex('#121319', '#191512', goldenFactor * 0.6);
    backgroundColor = lerpHex(stageDay, '#090a0f', nightFactor);
  } else {
    const lightDay = lerpHex('#e8e7e1', '#eedec8', goldenFactor * 0.7);
    backgroundColor = lerpHex(lightDay, '#121622', nightFactor);
  }

  const fogColor = backgroundColor;
  const fogDensity = darkStage ? 0.011 : lerp(0.0085, 0.013, nightFactor);
  const lampIntensity = lerp(0.15, 1.6, Math.min(1, nightFactor * 1.1 + goldenFactor * 0.35));

  return {
    phaseLabel,
    sunPosition: [sunX, sunY, sunZ],
    sunColor,
    sunIntensity,
    hemiSkyColor,
    hemiGroundColor,
    hemiIntensity,
    backgroundColor,
    fogColor,
    fogDensity,
    nightFactor,
    goldenFactor,
    lampIntensity,
  };
}
