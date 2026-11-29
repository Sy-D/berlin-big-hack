// Demo helper: forget every guest username, guest call and invite link (staff accounts and tasks stay).
// Run inside the API container: node server/reset-guests.js
import { openDatabase } from './database.js';

const db = openDatabase(process.env);
const tenants = await db.prepare('SELECT user_id FROM sparekey_tenants').all().catch(() => []);
for (const { user_id: id } of tenants) {
  for (const sql of ['DELETE FROM sessions WHERE user_id=?', 'DELETE FROM sparekey_push_subscriptions WHERE user_id=?', 'DELETE FROM users WHERE id=?']) {
    await db.prepare(sql).run(id).catch(() => {});
  }
}
for (const sql of ['DELETE FROM sparekey_tenants', "DELETE FROM sparekey_calls WHERE purpose='brain'", 'DELETE FROM sparekey_brain_media', 'DELETE FROM sparekey_guest_passes']) {
  await db.prepare(sql).run().catch(() => {});
}
console.log(`removed ${tenants.length} guest account(s)`);
db.close();
