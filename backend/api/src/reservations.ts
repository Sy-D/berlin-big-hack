import { and, eq, gt, schema, sql, type Database } from "@spare-key/db";
import { HTTPException } from "hono/http-exception";
import type { Context } from "hono";
import { z } from "zod";
import type { GuestAccess } from "./app";
import { digest } from "./staff";

const bearer = z.string().regex(/^Bearer [A-Za-z0-9_-]{1,128}$/);
export const guestReservation = z.strictObject({
  reservationId: z.string().min(1),
  phone: z.e164(),
  channel: z.enum(["sms", "whatsapp"]),
});

export async function resolveGuest(c: Context, access: GuestAccess) {
  const auth = bearer.safeParse(c.req.header("Authorization"));
  if (!auth.success) throw new HTTPException(401);
  const token = auth.data.slice("Bearer ".length);
  return { token, reservation: await resolveGuestToken(token, access) };
}

export async function resolveGuestToken(token: string, access: GuestAccess) {
  const data = guestReservation.safeParse(await access.resolve(token));
  if (!data.success) throw new HTTPException(401);
  return data.data;
}

export function reservationAccess(db: Database, demoKeyBoxCode?: string): GuestAccess {
  // Only labelled demo data has a key-box code. Real codes need a vault integration first.
  const codeFor = (seed: "demo" | null) => (seed === "demo" ? (demoKeyBoxCode ?? null) : null);
  return {
    async resolve(token) {
      if (
        !z
          .string()
          .regex(/^[A-Za-z0-9_-]{43}$/)
          .safeParse(token).success
      )
        return null;
      const row = await db.query.reservations.findFirst({
        columns: { id: true, phone: true, channel: true },
        where: and(
          eq(schema.reservations.guestTokenHash, digest(token)),
          gt(schema.reservations.guestTokenExpiresAt, sql`clock_timestamp()`),
        ),
      });
      return row ? { reservationId: row.id, phone: row.phone, channel: row.channel } : null;
    },
    async keyBox(binding, tx) {
      const { reservations } = schema;
      const booking = eq(reservations.id, z.uuid().parse(binding.subject));
      // Lock first so the expiry is checked after any concurrent reservation edit completes.
      const [locked] = await tx
        .select({ id: reservations.id })
        .from(reservations)
        .where(booking)
        .for("share");
      if (!locked) return undefined;
      const row = await tx.query.reservations.findFirst({
        columns: { seed: true },
        where: and(
          booking,
          eq(reservations.guestTokenHash, binding.sessionId),
          eq(reservations.phone, binding.phone),
          eq(reservations.channel, binding.channel),
          gt(reservations.guestTokenExpiresAt, sql`clock_timestamp()`),
        ),
      });
      if (!row) return undefined;
      return codeFor(row.seed);
    },
    async unitKeyBox(unitId, tx) {
      const unit = await tx.query.units.findFirst({
        columns: { seed: true },
        where: eq(schema.units.id, unitId),
      });
      return codeFor(unit?.seed ?? null);
    },
  };
}
