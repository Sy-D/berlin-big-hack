// The product was called Poppy before it became SpareKey. These two steps let an existing local database keep its
// data: the old file name is adopted once, and old table names are renamed before any table is created.
import { existsSync, renameSync } from 'node:fs';

const OLD_PREFIX = 'poppy_';
const NEW_PREFIX = 'sparekey_';

export function adoptLegacyDatabaseFile(env, dir = 'data') {
  if (env.DB_PATH || env.TURSO_DATABASE_URL) return false;
  const oldFile = `${dir}/poppy.sqlite`;
  const newFile = `${dir}/sparekey.sqlite`;
  if (!existsSync(oldFile) || existsSync(newFile)) return false;
  for (const suffix of ['', '-wal', '-shm']) if (existsSync(oldFile + suffix)) renameSync(oldFile + suffix, newFile + suffix);
  return true;
}

export async function renameLegacyTables(db) {
  const rows = await db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all();
  const names = new Set(rows.map(row => String(row.name)));
  const renamed = [];
  for (const name of names) {
    if (!name.startsWith(OLD_PREFIX) || !/^[a-z_]+$/.test(name)) continue;
    const target = NEW_PREFIX + name.slice(OLD_PREFIX.length);
    if (names.has(target)) continue;
    await db.exec(`ALTER TABLE "${name}" RENAME TO "${target}"`);
    renamed.push(target);
  }
  return renamed;
}
