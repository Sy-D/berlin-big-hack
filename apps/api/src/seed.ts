import { open } from "node:fs/promises";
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
try {
  const kit = await staffAuth(db, env.AUTH_ORIGIN, env.AUTH_SECRET).seed(
    env.STAFF_EMAIL,
    env.STAFF_PASSWORD,
  );
  await output.writeFile(JSON.stringify(kit));
} finally {
  await output.close();
  await db.$client.end();
}
