import test from 'node:test';
import assert from 'node:assert/strict';
import { computeSceneStateAtTime } from './replayEngine.ts';
import { pickCaseForUnit, visualStateOf, type LiveCase } from './liveOverlay.ts';

const LOFT = 'unt-a80ad179fd0b';
const FRONT = 'bld-c4dd6b9eba2c';

function liveCase(fields: Partial<LiveCase>): LiveCase {
  return { id: 'case-aaaa1111', status: 'triaged', unit_id: LOFT, scope: 'reservation', ...fields };
}

test('a case waiting for a person turns the flat red even though its status is not needs_human', () => {
  const snap = computeSceneStateAtTime(0, {
    liveCases: [liveCase({ status: 'in_progress', pending: 'needs_human', priority: 'P2' })],
  });
  assert.equal(snap.units[LOFT].visualState, 'red');
  assert.equal(snap.units[LOFT].status, 'needs_human');
  assert.equal(snap.units[LOFT].caseId, 'case-aaaa1111');
});

test('an open case wins over a newer resolved one on the same flat', () => {
  const open = liveCase({ id: 'case-open0001', last_event_at: '2026-11-29T09:00:00Z' });
  const done = liveCase({ id: 'case-done0001', status: 'resolved', last_event_at: '2026-11-29T10:00:00Z' });
  assert.equal(pickCaseForUnit([done, open], LOFT)?.id, 'case-open0001');
});

test('live jobs replace the replay jobs, and a vendor drop-out shows as disrupted', () => {
  const snap = computeSceneStateAtTime(0, {
    liveCases: [
      liveCase({
        status: 'in_progress',
        pending: 'waiting_team',
        jobs: [
          { job_id: 'job-1', team: 'maintenance', title: 'Boiler F.28', vendor: 'HeatFix', eta: '16:00' },
          { job_id: 'job-2', team: 'maintenance', title: 'First visit', vendor: 'Other', status: 'sick' },
        ],
      }),
    ],
  });
  const jobs = snap.units[LOFT].jobs;
  assert.deepEqual(
    jobs.map((j) => [j.job_id, j.status]),
    [
      ['job-1', 'on_the_way'],
      ['job-2', 'disrupted'],
    ],
  );
  assert.equal(snap.units[LOFT].nextMove, 'Maintenance: Boiler F.28');
});

test('a blocked step becomes an approval for the Verwaltung', () => {
  const snap = computeSceneStateAtTime(0, {
    liveCases: [liveCase({ steps: [{ step: 'propose_compensation', status: 'blocked' }] })],
  });
  assert.equal(snap.units[LOFT].proposal?.title, 'Approve propose compensation');
});

test('a building-wide case marks its building; without one the building is clear', () => {
  const withCase = computeSceneStateAtTime(0, {
    liveCases: [liveCase({ scope: 'building', building_id: FRONT, because: ['Heating down in the Vorderhaus'] })],
  });
  assert.equal(withCase.frontBuildingCaseActive, true);
  assert.match(withCase.frontBuildingCaseLabel, /Heating down/);
  const clear = computeSceneStateAtTime(0, { liveCases: [liveCase({ status: 'resolved' })] });
  assert.equal(clear.frontBuildingCaseActive, false);
});

test('resolved cases are green and P1 cases are red', () => {
  assert.equal(visualStateOf(liveCase({ status: 'resolved' })), 'green');
  assert.equal(visualStateOf(liveCase({ priority: 'P1' })), 'red');
  assert.equal(visualStateOf(liveCase({ pending: 'waiting_guest' })), 'blue');
});
