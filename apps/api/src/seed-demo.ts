import { randomBytes, randomUUID } from "node:crypto";
import { connect, schema, type Database } from "@spare-key/db";
import { z } from "zod";
import { digest } from "./staff";

export async function seedDemo(db: Database, phones: { a: string; b: string }) {
  const seed = "demo" as const;
  const buildingId = randomUUID();
  const riserId = randomUUID();
  const uplinkId = randomUUID();
  const unitA = randomUUID();
  const unitB = randomUUID();
  const a = { id: randomUUID(), token: randomBytes(32).toString("base64url") };
  const b = { id: randomUUID(), token: randomBytes(32).toString("base64url") };
  await db.transaction(async (tx) => {
    await tx
      .insert(schema.buildings)
      .values({ id: buildingId, name: "Demo building", city: "Berlin", seed });
    await tx.insert(schema.units).values(
      [1, 2, 3, 4, 5, 6, 7, 8, 9].map((label) => ({
        id: label === 4 ? unitA : label === 7 ? unitB : randomUUID(),
        buildingId,
        label: String(label),
        riserId: (label - 1) % 3 === 0 ? riserId : null,
        uplinkId,
        seed,
      })),
    );
    const guestTokenExpiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
    await tx.insert(schema.reservations).values([
      {
        id: a.id,
        unitId: unitA,
        phone: phones.a,
        channel: "sms",
        guestTokenHash: digest(a.token),
        guestTokenExpiresAt,
        seed,
      },
      {
        id: b.id,
        unitId: unitB,
        phone: phones.b,
        channel: "whatsapp",
        guestTokenHash: digest(b.token),
        guestTokenExpiresAt,
        seed,
      },
    ]);
  });
  return { buildingId, a, b };
}

if (import.meta.main) {
  const config = z
    .object({
      DATABASE_URL: z.url(),
      DEMO_GUEST_A_PHONE: z.e164(),
      DEMO_GUEST_B_PHONE: z.e164(),
    })
    .parse(process.env);
  const db = connect(config.DATABASE_URL);
  try {
    const { a, b } = await seedDemo(db, {
      a: config.DEMO_GUEST_A_PHONE,
      b: config.DEMO_GUEST_B_PHONE,
    });
    // Credentials are explicitly requested by the seed command. Print once to its caller only.
    process.stdout.write(JSON.stringify({ seed: "demo", unit4: a.token, unit7: b.token }) + "\n");
  } finally {
    await db.$client.end();
  }
}
