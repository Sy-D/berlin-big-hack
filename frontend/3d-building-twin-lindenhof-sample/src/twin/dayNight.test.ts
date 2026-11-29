import test from 'node:test';
import assert from 'node:assert/strict';
import { computeSunAndSky } from './dayNight.ts';

test('Day-night cycle transitions smoothly from Morning (10:00) to Golden Hour (16:45) to Night (23:40)', () => {
  const morning = computeSunAndSky(0, true);
  const golden = computeSunAndSky(405, true);
  const dusk = computeSunAndSky(510, true);
  const night = computeSunAndSky(820, true);

  assert.equal(morning.phaseLabel, 'Morning');
  assert.equal(morning.nightFactor, 0);

  assert.equal(golden.phaseLabel, 'Golden Hour');
  assert.ok(golden.goldenFactor > 0.85, 'Golden hour factor should peak near 16:45');
  assert.ok(golden.sunIntensity > night.sunIntensity);

  assert.equal(dusk.phaseLabel, 'Blue Hour');
  assert.ok(dusk.nightFactor > 0.5 && dusk.nightFactor < 1);

  assert.equal(night.phaseLabel, 'Night');
  assert.equal(night.nightFactor, 1);
  assert.ok(night.lampIntensity > morning.lampIntensity);
});

test('Light ops theme produces brighter background than dark stage theme during daytime', () => {
  const stage = computeSunAndSky(240, true);
  const lightOps = computeSunAndSky(240, false);

  const stageLum = parseInt(stage.backgroundColor.slice(1, 3), 16);
  const opsLum = parseInt(lightOps.backgroundColor.slice(1, 3), 16);
  assert.ok(opsLum > stageLum, 'Light ops backdrop must be brighter than dark stage backdrop');
});
