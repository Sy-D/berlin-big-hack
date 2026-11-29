import test from 'node:test';
import assert from 'node:assert/strict';
import { computeSceneStateAtTime, formatReplayClock } from './replayEngine.ts';
import { LINDENHOF_SPEC } from './lindenhofData.ts';

test('Loft 31 authoritative location: Hinterhaus (back building), floor 3, own gas boiler', () => {
  const loft31 = LINDENHOF_SPEC.units.find((u) => u.id === 'unt-a80ad179fd0b');
  assert.ok(loft31, 'Loft 31 must exist in LINDENHOF_SPEC');
  assert.equal(loft31.buildingId, 'bld-650cdd7b0c00');
  const backBuilding = LINDENHOF_SPEC.buildings.find((b) => b.id === loft31.buildingId);
  assert.equal(backBuilding?.role, 'back');
  assert.equal(loft31.floor, 3);
  assert.equal(loft31.heatingType, 'own_gas_boiler');
  assert.ok(loft31.equipment.some((e) => e.kind === 'boiler'));
});

test('Studio 11 and Balcony 21 authoritative locations in Vorderhaus (front building)', () => {
  const studio11 = LINDENHOF_SPEC.units.find((u) => u.id === 'unt-04d1cfc2733a');
  const balcony21 = LINDENHOF_SPEC.units.find((u) => u.id === 'unt-6afae923ccc8');
  assert.equal(studio11?.buildingId, 'bld-c4dd6b9eba2c');
  assert.equal(studio11?.floor, 1);
  assert.equal(studio11?.doorSide, 'left');
  assert.equal(balcony21?.buildingId, 'bld-c4dd6b9eba2c');
  assert.equal(balcony21?.floor, 2);
  assert.equal(balcony21?.doorSide, 'right');
});

test('formatReplayClock handles same-day and midnight rollover cleanly', () => {
  assert.deepEqual(formatReplayClock(0), { clockLabel: '10:00', dateLabel: 'Sat 28 Nov' });
  assert.deepEqual(formatReplayClock(405), { clockLabel: '16:45', dateLabel: 'Sat 28 Nov' });
  assert.deepEqual(formatReplayClock(820), { clockLabel: '23:40', dateLabel: 'Sat 28 Nov' });
  assert.deepEqual(formatReplayClock(880), { clockLabel: '00:40', dateLabel: 'Sun 29 Nov' });
});

test('16:45 golden-hour acceptance beat: Loft 31 red, Balcony 21 amber, Studio 11 green + PREVENTED', () => {
  const snap = computeSceneStateAtTime(405);
  assert.equal(snap.clockLabel, '16:45');
  assert.equal(snap.frontBuildingCaseActive, true);
  assert.equal(snap.backBuildingCaseActive, false);

  const loft31 = snap.units['unt-a80ad179fd0b'];
  const balcony21 = snap.units['unt-6afae923ccc8'];
  const studio11 = snap.units['unt-04d1cfc2733a'];

  assert.equal(loft31.visualState, 'red');
  assert.equal(loft31.secondHeaterDelivered, true);
  assert.equal(balcony21.visualState, 'amber');
  assert.equal(balcony21.heldForMove, true);
  assert.equal(studio11.visualState, 'green');
  assert.equal(studio11.prevented, true);
  assert.equal(studio11.lockBatteryPct, 100);
});

test('10:00 morning beat: Studio 11 lock at 9% and Loft 31 awaiting approval', () => {
  const snap = computeSceneStateAtTime(0);
  const loft31 = snap.units['unt-a80ad179fd0b'];
  const studio11 = snap.units['unt-04d1cfc2733a'];

  assert.equal(loft31.visualState, 'red');
  assert.equal(loft31.secondHeaterDelivered, false);
  assert.equal(studio11.visualState, 'amber');
  assert.equal(studio11.prevented, false);
  assert.equal(studio11.lockBatteryPct, 9);
});

test('12:18 to 16:44 interim beat: Loft 31 becomes amber once 2nd heater delivered and tech approved', () => {
  const snap = computeSceneStateAtTime(150); // 12:30
  const loft31 = snap.units['unt-a80ad179fd0b'];
  assert.equal(loft31.secondHeaterDelivered, true);
  assert.equal(loft31.visualState, 'amber');
});

test('23:40 arrival beat: Daniel arrives smoothly and Loft 31 remains needs_human', () => {
  const snap = computeSceneStateAtTime(820);
  const studio11 = snap.units['unt-04d1cfc2733a'];
  const loft31 = snap.units['unt-a80ad179fd0b'];

  assert.equal(studio11.status, 'resolved');
  assert.equal(studio11.prevented, true);
  assert.equal(loft31.visualState, 'red');
});
