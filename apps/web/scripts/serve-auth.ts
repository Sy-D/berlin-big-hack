// End-to-end server for the auth screens: the built web app under the production CSP, with
// `/api/*`, `/auth/*` and `/guest/*` answered by the real API against a dedicated, freshly reset
// test database. Only the SMS/WhatsApp provider is a stand-in.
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
  authOrigin,
  authPort,
  credentialsDirectory,
  credentialsFile,
  credentialsSchema,
  guestCode,
} from "./auth-e2e";
import { staticSite } from "./serve";

const account = () => ({
  email: `${randomUUID()}@example.test`,
  password: randomBytes(24).toString("hex"),
});

if (import.meta.main) {
  const url = z.url().parse(process.env.AUTH_E2E_DATABASE_URL);
  if (!new URL(url).pathname.endsWith("_test")) {
    throw new Error("The auth e2e server requires a dedicated *_test database");
  }
  const db = connect(url);
  await db.execute(sql`drop schema if exists drizzle cascade`);
  await db.execute(sql`drop schema public cascade`);
  await db.execute(sql`create schema public`);
  await migrateAuth(db);

  const secret = randomBytes(48).toString("hex");
  const auth = staffAuth(db, authOrigin, secret, async () => false);
  async function seeded() {
    const login = account();
    const { totpURI } = await auth.seed(login.email, login.password);
    return { ...login, totpSecret: z.string().parse(new URL(totpURI).searchParams.get("secret")) };
  }
  const staff = await seeded();
  const operator = await seeded();
  const technician = await seeded();
  // An account without an authenticator: its first sign-in must go through the setup screen.
  const invited = account();
  await auth.invite(invited.email, invited.password);

  const keyBoxCode = String(100000 + Math.floor(Math.random() * 900000));
  const api = createApp({
    db,
    origin: authOrigin,
    secret,
    edgeHeader: "x-edge-client",
    guest: reservationAccess(db, keyBoxCode),
    limits: { account: 5, destination: 5, ip: 20, global: 100 },
    countries: ["DE"],
    screen: async () => false,
    provider: {
      start: async () => randomUUID(),
      check: async (_id, code) => code === guestCode,
      cancel: async () => true,
    },
  });

  // A job for the technician: guest A reports through the API, then the ticket is assigned.
  const { a, b, buildingId } = await seedDemo(db, { a: "+4915100000004", b: "+4915100000007" });
  const report = await api.fetch(
    new Request(`${authOrigin}/api/guest/cases`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${a.token}`,
        Origin: authOrigin,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ message: "No hot water" }),
    }),
  );
  if (report.status !== 201) throw new Error(`The seed report failed with ${report.status}`);
  const assignee = await db.query.user.findFirst({
    where: eq(schema.user.email, technician.email),
  });
  const reservation = await db.query.reservations.findFirst({
    where: eq(schema.reservations.id, a.id),
  });
  const [ticket] = await db
    .update(schema.tickets)
    .set({ status: "assigned", waitingOn: "technician", assigneeId: assignee?.id })
    .where(eq(schema.tickets.buildingId, buildingId))
    .returning({ id: schema.tickets.id });

  await rm(credentialsFile, { force: true });
  await mkdir(credentialsDirectory, { recursive: true, mode: 0o700 });
  const output = await open(credentialsFile, "wx", 0o600);
  try {
    await output.writeFile(
      JSON.stringify(
        credentialsSchema.parse({
          staff,
          operator,
          technician,
          invited,
          ticketId: ticket?.id,
          unitId: reservation?.unitId,
          guestToken: b.token,
          keyBoxCode,
        }),
      ),
    );
  } finally {
    await output.close();
  }

  const site = staticSite(Bun.argv[2] ?? "dist");
  Bun.serve({
    hostname: "127.0.0.1",
    port: authPort,
    fetch(request) {
      const { pathname } = new URL(request.url);
      return ["/api/", "/auth/", "/guest/"].some((prefix) => pathname.startsWith(prefix))
        ? api.fetch(request)
        : site(request);
    },
  });
  process.once("SIGTERM", async () => {
    await db.$client.end();
    process.exit();
  });
}
