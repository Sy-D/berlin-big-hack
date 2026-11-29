// Demo helper for the presentation: the office account, Klaus Becker's worker account and the role routes, so a
// guest report (Anna, LST-7304) lands as a task in the Poppy Worker app. Local test values only; refuses production.
// Run inside the API container after it has started once (the tables exist then): node server/demo-seed.js
import { randomUUID } from "node:crypto";
import { openDatabase } from "./database.js";

export const DEMO_WORKER = { handle: "klaus_becker", email: "klaus.becker@sparekey.localhost" };
export const ROLES = ["Heating & HVAC", "Plumbing", "Electrical", "Field operations"];

export async function seedDemo(db, env) {
  if (env.NODE_ENV === "production") throw new Error("demo-seed is for local stacks only");
  const officeEmail = String(env.SPAREKEY_OFFICE_EMAIL || "")
    .trim()
    .toLowerCase();
  if (!officeEmail) throw new Error("set SPAREKEY_OFFICE_EMAIL in .env (make env does it)");
  const ensure = async (email, handle, allowAi) => {
    const found = await db.prepare("SELECT id FROM users WHERE email=?").get(email);
    if (found) {
      await db.prepare("UPDATE users SET allow_ai=? WHERE id=?").run(allowAi, found.id);
      return found.id;
    }
    const id = randomUUID();
    await db
      .prepare("INSERT INTO users (id, email, handle, allow_ai) VALUES (?,?,?,?)")
      .run(id, email, handle, allowAi);
    return id;
  };
  const officeId = await ensure(officeEmail, "arbio_office", 0);
  await ensure(DEMO_WORKER.email, DEMO_WORKER.handle, 1);
  for (const role of ROLES) {
    await db
      .prepare(
        "INSERT INTO sparekey_worker_routes (owner_id, role, handle, backup_handle) VALUES (?,?,?,NULL) " +
          "ON CONFLICT(owner_id, role) DO UPDATE SET handle=excluded.handle",
      )
      .run(officeId, role, DEMO_WORKER.handle);
  }
  return { officeId, routes: ROLES.length };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const db = openDatabase(process.env);
  const { routes } = await seedDemo(db, process.env);
  console.log(`demo ready: office account, worker @${DEMO_WORKER.handle}, ${routes} role routes`);
  db.close();
}
