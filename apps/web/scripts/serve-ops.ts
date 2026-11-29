// End-to-end server for the operator board: the built web app under the production CSP, with
// `/api/*` and `/auth/*` answered by the real API against a dedicated, freshly reset test database.
import { randomBytes, randomUUID } from "node:crypto";
import { mkdir, open, rm } from "node:fs/promises";
import { connect, eq, schema, sql } from "@spare-key/db";
import { migrateAuth } from "@spare-key/db/migrate";
import { z } from "zod";
import { createApp } from "../../api/src/app";
import { reservationAccess } from "../../api/src/reservations";
import { seedDemo } from "../../api/src/seed-demo";
import { staffAuth } from "../../api/src/staff";
import {
  credentialsDirectory,
  credentialsFile,
  credentialsSchema,
  opsOrigin,
  opsPort,
  technicianName,
} from "./ops-e2e";
import { staticSite } from "./serve";

if (import.meta.main) {
  const url = z.url().parse(process.env.OPS_E2E_DATABASE_URL);
  if (!new URL(url).pathname.endsWith("_test")) {
    throw new Error("The operator board e2e server requires a dedicated *_test database");
  }
  const db = connect(url);
  await db.execute(sql`drop schema if exists drizzle cascade`);
  await db.execute(sql`drop schema public cascade`);
  await db.execute(sql`create schema public`);
  await migrateAuth(db);

  const secret = randomBytes(48).toString("hex");
  const auth = staffAuth(db, opsOrigin, secret, async () => false);
  const email = `${randomUUID()}@example.test`;
  const password = randomBytes(24).toString("hex");
  const { totpURI } = await auth.seed(email, password);
  // A technician with an active second factor, so tickets can be assigned to someone else. Nobody
  // signs in as this account, so its password and TOTP secret are discarded.
  const technicianEmail = `${randomUUID()}@example.test`;
  await auth.seed(technicianEmail, randomBytes(24).toString("hex"));
  await db
    .update(schema.user)
    .set({ name: technicianName })
    .where(eq(schema.user.email, technicianEmail));
  const totpSecret = z.string().parse(new URL(totpURI).searchParams.get("secret"));
  const { a, b } = await seedDemo(db, { a: "+4915100000004", b: "+4915100000007" });

  await rm(credentialsFile, { force: true });
  await mkdir(credentialsDirectory, { recursive: true, mode: 0o700 });
  const output = await open(credentialsFile, "wx", 0o600);
  try {
    const credentials = { email, password, totpSecret, guestA: a.token, guestB: b.token };
    await output.writeFile(JSON.stringify(credentialsSchema.parse(credentials)));
  } finally {
    await output.close();
  }

  const api = createApp({
    db,
    origin: opsOrigin,
    secret,
    edgeHeader: "x-edge-client",
    guest: reservationAccess(db, String(100000 + Math.floor(Math.random() * 900000))),
    limits: { account: 5, destination: 5, ip: 20, global: 100 },
    countries: ["DE"],
    screen: async () => false,
    provider: {
      start: async () => randomUUID(),
      check: async () => false,
      cancel: async () => false,
    },
  });
  const site = staticSite(Bun.argv[2] ?? "dist");
  Bun.serve({
    hostname: "127.0.0.1",
    port: opsPort,
    // The board stream writes at least once a second, inside Bun's default 10 s idle timeout.
    fetch(request) {
      const { pathname } = new URL(request.url);
      return pathname.startsWith("/api/") || pathname.startsWith("/auth/")
        ? api.fetch(request)
        : site(request);
    },
  });
  process.once("SIGTERM", async () => {
    await db.$client.end();
    process.exit();
  });
}
