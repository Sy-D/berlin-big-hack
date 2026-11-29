import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, existsSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createClient } from '@libsql/client';
import { adaptDatabase } from '../server/database-adapter.js';
import { adoptLegacyDatabaseFile, renameLegacyTables } from '../server/legacy-names.js';

test('tables from before the rename keep their rows under the new names', async () => {
  const db = adaptDatabase(createClient({ url: ':memory:' }));
  await db.exec("CREATE TABLE poppy_issues (id TEXT PRIMARY KEY); INSERT INTO poppy_issues VALUES ('i-1');");
  await db.exec('CREATE TABLE users (id TEXT PRIMARY KEY);');
  assert.deepEqual(await renameLegacyTables(db), ['sparekey_issues']);
  assert.equal((await db.prepare('SELECT id FROM sparekey_issues').get()).id, 'i-1');
  assert.deepEqual(await renameLegacyTables(db), [], 'running it again changes nothing');
});

test('an existing new table is never overwritten by an old one', async () => {
  const db = adaptDatabase(createClient({ url: ':memory:' }));
  await db.exec('CREATE TABLE poppy_calls (id TEXT); CREATE TABLE sparekey_calls (id TEXT);');
  assert.deepEqual(await renameLegacyTables(db), []);
});

test('the old database file is adopted once, and only without an explicit path', () => {
  const dir = mkdtempSync(join(tmpdir(), 'sparekey-legacy-'));
  writeFileSync(join(dir, 'poppy.sqlite'), 'old');
  assert.equal(adoptLegacyDatabaseFile({ DB_PATH: 'x.sqlite' }, dir), false);
  assert.equal(adoptLegacyDatabaseFile({}, dir), true);
  assert.equal(readFileSync(join(dir, 'sparekey.sqlite'), 'utf8'), 'old');
  assert.equal(existsSync(join(dir, 'poppy.sqlite')), false);
  assert.equal(adoptLegacyDatabaseFile({}, dir), false);
});
