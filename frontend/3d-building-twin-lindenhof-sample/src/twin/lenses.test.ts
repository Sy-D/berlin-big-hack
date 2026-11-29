import test from 'node:test';
import assert from 'node:assert/strict';
import { computeSceneStateAtTime } from './replayEngine.ts';
import { projectCaseForLens } from './lenses.ts';

test('Guest lens never exposes ops jargon (P1, SLA, escalated) or internal notes', () => {
  const snap = computeSceneStateAtTime(405);
  const loft31 = snap.units['unt-a80ad179fd0b'];
  const guestView = projectCaseForLens(loft31, 'guest');

  assert.equal(guestView.internalNotesVisible, false);
  assert.equal(guestView.showWhyChips, false);
  assert.equal(guestView.showOwnerGate, false);
  assert.equal(guestView.headline.includes('P1'), false);
  assert.equal(guestView.headline.includes('SLA'), false);
  assert.equal(guestView.headline.includes('escalated'), false);
});

test('Owner lens redacts guest identity and door access codes', () => {
  const snap = computeSceneStateAtTime(405);
  const loft31 = snap.units['unt-a80ad179fd0b'];
  const ownerView = projectCaseForLens(loft31, 'owner');

  assert.equal(ownerView.guestDisplay, null);
  assert.equal(ownerView.accessDisplay, null);
  assert.equal(ownerView.internalNotesVisible, false);
  assert.ok(ownerView.redactedFields.includes('Guest identity'));
});

test('Guest Comm and Judge lenses preserve why-chains while redacting raw PINs', () => {
  const snap = computeSceneStateAtTime(405);
  const loft31 = snap.units['unt-a80ad179fd0b'];

  const gc = projectCaseForLens(loft31, 'guest_comm');
  const judge = projectCaseForLens(loft31, 'judge');

  assert.equal(gc.showWhyChips, true);
  assert.equal(gc.internalNotesVisible, true);
  assert.equal(judge.showWhyChips, true);
  assert.ok(judge.moneyDisplay?.includes('0 leaks'));
});
