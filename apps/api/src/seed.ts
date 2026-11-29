import { open, rm } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { connect } from "@spare-key/db";
import { z } from "zod";
import { staffAuth } from "./staff";
const env = z
  .object({
    DATABASE_URL: z.url(),
    AUTH_ORIGIN: z.url(),
    AUTH_SECRET: z.string().min(32),
    STAFF_EMAIL: z.email(),
    STAFF_PASSWORD: z.string().min(12),
    ENROLLMENT_FILE: z.string().min(1),
  })
  .parse(process.env);
const db = connect(env.DATABASE_URL);
const output = await open(env.ENROLLMENT_FILE, "wx", 0o600);
let seeded = false;
try {
  // The kit is written and synced before the account commits; a failed write rolls the account back.
  await staffAuth(db, env.AUTH_ORIGIN, env.AUTH_SECRET).seed(
    env.STAFF_EMAIL,
    env.STAFF_PASSWORD,
    async (kit) => {
      await output.writeFile(JSON.stringify(kit));
      await output.sync();
      // The new directory entry is durable only after its parent directory is synced too.
      const parent = await open(dirname(resolve(env.ENROLLMENT_FILE)), "r");
      try {
        await parent.sync();
      } finally {
        await parent.close();
      }
    },
  );
  seeded = true;
} finally {
  await output.close();
  // A failed seed leaves no enrollment file behind, so the next run can start cleanly.
  if (!seeded) await rm(env.ENROLLMENT_FILE, { force: true });
  await db.$client.end();
}
