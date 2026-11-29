import test from 'node:test';
import assert from 'node:assert/strict';
import { createClient } from '@libsql/client';
import { adaptDatabase } from '../server/database-adapter.js';
import { createBrainIntake } from '../server/brain-intake.js';

const env = { SPAREKEY_BRAIN_TOKEN: 'k'.repeat(40), BRAIN_URL: 'http://brain.test' };

async function setup(brain) {
  const db = adaptDatabase(createClient({ url: ':memory:' }));
  await db.exec(`CREATE TABLE sparekey_issues (id TEXT PRIMARY KEY, state TEXT, updated_at INTEGER);
    CREATE TABLE sparekey_updates (id TEXT PRIMARY KEY, issue_id TEXT, audience TEXT, kind TEXT, body TEXT, created_at INTEGER);
    INSERT INTO sparekey_issues VALUES ('i-1','waiting',0);`);
  const calls = [];
  const fetchImpl = async (url, options = {}) => {
    calls.push({ url, auth: options.headers?.authorization, body: options.body && JSON.parse(options.body) });
    const out = brain(url);
    return { ok: out !== null, status: out === null ? 500 : 200, json: async () => out };
  };
  return { db, calls, intake: await createBrainIntake(db, env, { fetchImpl }) };
}
const guestUpdates = (db) => db.prepare("SELECT body FROM sparekey_updates WHERE audience='guest' ORDER BY created_at, rowid").all();

test('a guest report reaches the brain and its progress lands under the ticket once', async () => {
  let milestones = [{ id: 'brain-1', body: 'Poppy opened a case and passed it to the team.' }];
  const { db, calls, intake } = await setup((url) => url.endsWith('/api/intake')
    ? { matched: true, case_id: 'case-abc123', answer: 'On it', unit: 'Loft 31' }
    : { status: 'in_progress', milestones });
  await intake.forward('i-1', 'LST-7304', 'Anna', 'Heating broken');
  assert.deepEqual(calls[0].body, { property_code: 'LST-7304', guest_name: 'Anna', text: 'Heating broken' });
  assert.equal(calls[0].auth, `Bearer ${env.SPAREKEY_BRAIN_TOKEN}`);
  assert.deepEqual((await guestUpdates(db)).map((u) => u.body), ['Poppy opened a case and passed it to the team.']);

  milestones = [...milestones, { id: 'brain-7', body: 'Booked: Haustechnik Kowalczyk for heating.' }];
  await db.exec('UPDATE sparekey_brain_cases SET synced_at=0');
  await intake.sync('i-1');
  await db.exec('UPDATE sparekey_brain_cases SET synced_at=0');
  await intake.sync('i-1');
  assert.equal((await guestUpdates(db)).length, 2, 'each milestone is added once');
});

test('a resolved brain case closes the ticket; no match or no brain leaves it to the office', async () => {
  const done = await setup((url) => url.endsWith('/api/intake') ? { matched: true, case_id: 'case-x1' } : { status: 'resolved', milestones: [] });
  await done.intake.forward('i-1', 'LST-7304', 'Anna', 'Fixed?');
  assert.equal((await done.db.prepare("SELECT state FROM sparekey_issues WHERE id='i-1'").get()).state, 'done');

  const miss = await setup(() => ({ matched: false, case_id: null }));
  await miss.intake.forward('i-1', 'LST-7304', 'Nobody', 'Heating');
  const office = await miss.db.prepare("SELECT kind FROM sparekey_updates WHERE audience='office'").all();
  assert.deepEqual(office.map((u) => u.kind), ['brain_unmatched']);

  const down = await setup(() => null);
  await down.intake.forward('i-1', 'LST-7304', 'Anna', 'Heating');
  assert.equal((await down.db.prepare("SELECT kind FROM sparekey_updates").get()).kind, 'brain_unavailable');

  const off = await createBrainIntake(miss.db, {}, { fetchImpl: () => assert.fail('no call without a token') });
  assert.equal(off.enabled, false);
  await off.forward('i-1', 'LST-7304', 'Anna', 'Heating');
});
