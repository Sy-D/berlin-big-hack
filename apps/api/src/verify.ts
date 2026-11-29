import { createHmac, randomUUID } from "node:crypto";
import { and, eq, gt, lte, schema, sql, type Database, type Transaction } from "@spare-key/db";
import { Channels, Verify2 } from "@vonage/verify2";
import ipaddr from "ipaddr.js";
import { parsePhoneNumberFromString } from "libphonenumber-js/max";
import { HTTPException } from "hono/http-exception";
export type Channel = "sms" | "whatsapp";
export const expired = Symbol("expired");
export type Finish = (tx: Transaction, current: Binding) => Promise<Verdict>;
export interface Provider {
  start(phone: string, channel: Channel): Promise<string>;
  check(id: string, code: string): Promise<boolean>;
  cancel(id: string): Promise<boolean>;
}
export function vonage(applicationId: string, privateKey: string): Provider {
  const client = new Verify2({ applicationId, privateKey }, { timeout: 5000 });
  return {
    async start(number, channel) {
      const to = number.slice(1);
      const workflow =
        channel === "sms"
          ? { channel: Channels.SMS as const, to }
          : { channel: Channels.WHATSAPP as const, to };
      return (await client.newRequest({ brand: "Spare Key", codeLength: 6, workflow: [workflow] }))
        .requestId;
    },
    async check(id, code) {
      return (await client.checkCode(id, code)) === "completed";
    },
    cancel: (id) => client.cancel(id),
  };
}
// Shows the country code and the last three digits only, for example "+49 •••• 789".
export function maskPhone(e164: string) {
  const phone = parsePhoneNumberFromString(e164, { extract: false });
  const country = phone ? "+" + phone.countryCallingCode + " " : "";
  return country + "•••• " + e164.slice(-3);
}
export function ipBucket(value: string | null) {
  if (!value || !ipaddr.isValid(value)) return "missing";
  const address = ipaddr.process(value);
  return address.kind() === "ipv4"
    ? address.toString()
    : Buffer.from(address.toByteArray().slice(0, 8)).toString("hex");
}
type Purpose = typeof schema.challenge.$inferInsert.purpose;
export interface Binding {
  subject: string;
  sessionId: string;
  purpose: Purpose;
  phone: string;
  channel: Channel;
}
// Each challenge closes after this many provider checks, matching Vonage Verify v2.
export const maxChecks = 3;
export interface Verdict {
  verified: boolean;
  // Checks this challenge still accepts. Zero once it closed, expired or succeeded.
  attemptsLeft: number;
}
export interface Limits {
  account: number;
  destination: number;
  ip: number;
  global: number;
}
export function challenges(
  db: Database,
  provider: Provider,
  key: string,
  countries: readonly string[],
  limits: Limits,
) {
  const { challenge, spend } = schema;
  const digest = (v: string) => createHmac("sha256", key).update(v).digest("hex");
  function number(b: Binding) {
    const phone = parsePhoneNumberFromString(b.phone, { extract: false });
    if (
      !phone?.isValid() ||
      !phone.country ||
      !countries.includes(phone.country) ||
      phone.getType() !== "MOBILE"
    )
      throw new HTTPException(422);
    return phone.number;
  }
  function bound(id: string, b: Binding) {
    return and(
      eq(challenge.id, id),
      eq(challenge.active, true),
      eq(challenge.subject, b.subject),
      eq(challenge.sessionId, b.sessionId),
      eq(challenge.purpose, b.purpose),
      eq(challenge.destination, digest(number(b))),
    );
  }
  function matches(id: string, b: Binding) {
    return and(bound(id, b), gt(challenge.expiresAt, sql`clock_timestamp()`));
  }
  return {
    async start(b: Binding, ip: string) {
      const phone = number(b),
        destination = digest(phone),
        id = randomUUID();
      await db.transaction(async (tx) => {
        // Every send reserves the global bucket first. All instances take locks in the same order.
        const buckets: [string, number][] = [
          ["global", limits.global],
          ["account:" + digest(b.subject), limits.account],
          ["destination:" + destination, limits.destination],
          ["ip:" + digest(ip), limits.ip],
        ];
        for (const [bucket, max] of buckets) {
          const updated = await tx
            .insert(spend)
            .values({ day: sql`(now() at time zone 'UTC')::date`, bucket, count: 1 })
            .onConflictDoUpdate({
              target: [spend.day, spend.bucket],
              set: { count: sql`${spend.count}+1` },
              setWhere: sql`${spend.count}<${max}`,
            })
            .returning({ count: spend.count });
          if (!updated.length) throw new HTTPException(429, { message: "auth.sms_cap_reached" });
        }
        await tx
          .update(challenge)
          .set({ active: false })
          .where(and(eq(challenge.destination, destination), lte(challenge.expiresAt, sql`now()`)));
        const added = await tx
          .insert(challenge)
          .values({
            id,
            subject: b.subject,
            sessionId: b.sessionId,
            purpose: b.purpose,
            destination,
            expiresAt: sql`now()+interval '3 minutes'`,
          })
          .onConflictDoNothing()
          .returning({ id: challenge.id });
        if (!added.length) throw new HTTPException(409);
      });
      // Commit the spend before contacting Vonage. An ambiguous timeout still counts.
      const providerId = await provider.start(phone, b.channel).catch(async (error: Error) => {
        await db.update(challenge).set({ active: false }).where(eq(challenge.id, id));
        throw error;
      });
      await db
        .update(challenge)
        .set({ providerId, createdAt: sql`clock_timestamp()` })
        .where(eq(challenge.id, id));
      return id;
    },
    async check<T>(
      id: string,
      b: Binding,
      code: string,
      work: (finish: Finish) => Promise<T>,
    ): Promise<T | typeof expired | null> {
      const [row] = await db
        .update(challenge)
        .set({ busy: true, attempts: sql`${challenge.attempts}+1` })
        .where(
          and(matches(id, b), eq(challenge.busy, false), sql`${challenge.providerId} is not null`),
        )
        .returning();
      if (!row?.providerId) {
        // Only the bound session learns that its own challenge expired; the provider is not called.
        const [stale] = await db
          .select({ id: challenge.id })
          .from(challenge)
          .where(and(bound(id, b), lte(challenge.expiresAt, sql`clock_timestamp()`)));
        return stale ? expired : null;
      }
      const ok = await provider.check(row.providerId, code).catch(() => false);
      const open = !ok && row.attempts < maxChecks;
      const outcome = { busy: false, active: open };
      const held = and(
        eq(challenge.id, id),
        eq(challenge.busy, true),
        eq(challenge.attempts, row.attempts),
      );
      try {
        return await work(async (tx, current) => {
          const updated = await tx
            .update(challenge)
            .set(outcome)
            .where(and(held, matches(id, current)))
            .returning({ id: challenge.id });
          const settled = updated.length === 1;
          return {
            verified: ok && settled,
            attemptsLeft: open && settled ? maxChecks - row.attempts : 0,
          };
        });
      } finally {
        // A rolled-back or skipped finish would otherwise hold the destination until expiry.
        // A row that start() retired meanwhile stays retired so it cannot clash with its replacement.
        await db
          .update(challenge)
          .set(outcome)
          .where(and(held, eq(challenge.active, true)));
      }
    },
    async cancel(id: string, b: Binding) {
      const [row] = await db
        .update(challenge)
        .set({ busy: true })
        .where(
          and(
            matches(id, b),
            eq(challenge.busy, false),
            sql`${challenge.providerId} is not null and ${challenge.createdAt} <= clock_timestamp()-interval '30 seconds'`,
          ),
        )
        .returning();
      if (!row?.providerId) return false;
      let cancelled = false;
      try {
        cancelled = await provider.cancel(row.providerId);
        return cancelled;
      } finally {
        await db
          .update(challenge)
          .set({ busy: false, active: !cancelled })
          .where(and(eq(challenge.id, id), eq(challenge.active, true)));
      }
    },
  };
}
