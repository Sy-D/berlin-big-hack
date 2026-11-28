import { migrate } from "drizzle-orm/node-postgres/migrator";
import { fileURLToPath } from "node:url";
import { connect, type Database } from "./index";
export const migrateAuth = (db: Database) =>
  migrate(db, { migrationsFolder: fileURLToPath(new URL("../migrations", import.meta.url)) });
if (import.meta.main) {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is required");
  const db = connect(url);
  try {
    await migrateAuth(db);
  } finally {
    await db.$client.end();
  }
}
