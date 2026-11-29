import { createHmac } from "node:crypto";
import type { VoiceAdapter } from "@sparekey/integrations";
import { Hono, type Context } from "hono";
import { getCookie, setCookie, deleteCookie } from "hono/cookie";
import { bodyLimit } from "hono/body-limit";
import { routePath } from "hono/route";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import type { CaseEventWriter } from "@sparekey/integrations";
import { caseRoutes, type RouteEnv } from "./case-routes";
import { guestReservation, resolveGuest, resolveGuestToken } from "./reservations";
import { and, eq, ne, schema, sql, type Database, type Transaction } from "@sparekey/db";
import {
  credentials,
  loginPassword,
  digest,
  issue,
  passwordRule,
  staffAuth,
  staffTransaction,
  type StaffSession,
} from "./staff";
import {
  challenges,
  expired,
  ipBucket,
  maskPhone,
  type Binding,
  type Limits,
  type Provider,
} from "./verify";
import { upgradeVoice, voiceRoute, type VoiceEnvironment } from "./voice";
import { MAP_PREFIX, mapProxy } from "./map-proxy";
const cookie = "__Host-sparekey";
const options = { secure: true, httpOnly: true, sameSite: "Strict" as const, path: "/" };
const pin = z.string().regex(/^\d{6}$/);
const verifyInput = z.strictObject({ id: z.uuid(), code: pin });
const idInput = z.strictObject({ id: z.uuid() });
const channel = z.enum(["sms", "whatsapp"]);
const enrollment = z.strictObject({ phone: z.e164(), channel });
export interface GuestAccess {
  resolve(token: string): Promise<z.infer<typeof guestReservation> | null>;
  keyBox(
    binding: Pick<Binding, "subject" | "sessionId" | "phone" | "channel">,
    tx: Transaction,
  ): Promise<string | null | undefined>;
  // The same key-box source for a staff release, looked up by unit. Null when none is on file.
  unitKeyBox(unitId: string, tx: Transaction): Promise<string | null>;
}
export type ApiEnvironment = VoiceEnvironment & RouteEnv;
interface Config {
  db: Database;
  origin: string;
  secret: string;
  edgeHeader: string;
  provider: Provider;
  guest: GuestAccess;
  caseEventWriter?: CaseEventWriter | undefined;
  limits: Limits;
  countries: readonly string[];
  voice?: VoiceAdapter;
  screen?: (password: string) => Promise<boolean>;
  /** The fetch the map proxy uses for OpenFreeMap. Tests pass a stand-in. */
  mapFetch?: typeof fetch;
  staff2faMockCode?: string | undefined;
}
async function input<T extends z.ZodType>(c: Context, validator: T) {
  const value = await c.req.json().catch(() => null);
  return validator.parse(value);
}
const rejected = (c: Context, attemptsLeft?: number) =>
  c.json({ error: "invalid_factor", ...(attemptsLeft !== undefined && { attemptsLeft }) }, 401);
const rotate = (c: Context, token: string | null, attemptsLeft?: number) => {
  if (!token) return rejected(c, attemptsLeft);
  setCookie(c, cookie, token, options);
  return c.json({ state: "full" });
};
async function staffBinding(tx: Transaction, s: StaffSession): Promise<Binding> {
  if (s.state !== "mfa_pending") throw new HTTPException(403);
  const f = await tx.query.twoFactor.findFirst({ where: eq(schema.twoFactor.userId, s.userId) });
  if (!f || (f.lockedUntil && f.lockedUntil.getTime() > Date.now())) throw new HTTPException(403);
  const phone = await tx.query.phoneFactor.findFirst({
    where: eq(schema.phoneFactor.userId, s.userId),
  });
  if (!phone) throw new HTTPException(403);
  return {
    subject: s.userId,
    sessionId: s.id,
    purpose: "staff_mfa",
    phone: phone.phone,
    channel: phone.channel,
  };
}
function enrollBinding(s: StaffSession, data: z.infer<typeof enrollment>): Binding {
  if (s.state !== "full") throw new HTTPException(403);
  return {
    subject: s.userId,
    sessionId: s.id + "." + data.channel,
    purpose: "phone_enrollment",
    ...data,
  };
}
export function createApp(config: Config) {
  const { db, origin } = config,
    staff = staffAuth(db, origin, config.secret, config.screen, config.staff2faMockCode);
  const verify = challenges(db, config.provider, config.secret, config.countries, config.limits);
  const app = new Hono<ApiEnvironment>();
  app.use("*", async (c, next) => {
    const start = performance.now();
    c.header("Cache-Control", "no-store");
    if (c.req.method !== "GET" && c.req.header("Origin") !== origin)
      c.res = c.json({ error: "origin" }, 403);
    else await next();
    const route = routePath(c, -1),
      status = c.res.status;
    if (route === voiceRoute) {
      if (!c.get("voiceUpgraded")) {
        console.info(
          JSON.stringify({
            event: "voice.upgrade_rejected",
            route,
            mode: c.get("voiceMode"),
            status,
            error_name: status === 500 ? c.get("errorName") : undefined,
            user_id_hash: c.get("voiceSubject"),
            duration_ms: Math.round(performance.now() - start),
          }),
        );
      }
      return;
    }
    const event =
      c.get("securityEvent") ??
      (route.startsWith("/api/")
        ? "api.request"
        : status === 429
          ? route === "/auth/login"
            ? "auth.login_rate_limited"
            : "auth.sms_cap_reached"
          : route === "/auth/login" && status === 401
            ? "auth.login_failed"
            : status === 401 &&
                (route.includes("/verify") ||
                  route.includes("/change/") ||
                  route.endsWith("/confirm"))
              ? "auth.mfa_failed"
              : "auth.request");
    console.info(
      JSON.stringify({
        userId: c.get("userId"),
        case_id: c.get("caseId"),
        ticket_id: c.get("ticketId"),
        playbook_step: c.get("playbookStep"),
        ...c.get("vital"),
        error_name: status === 500 ? c.get("errorName") : undefined,
        event,
        route,
        status,
        duration_ms: Math.round(performance.now() - start),
      }),
    );
  });
  app.use("*", bodyLimit({ maxSize: 4096 }));
  app.onError((e, c) => {
    c.set("errorName", e.name);
    return c.json(
      { error: "request_failed" },
      e instanceof HTTPException ? e.status : e instanceof z.ZodError ? 422 : 500,
    );
  });
  const withStaff = <T>(c: Context, work: (tx: Transaction, s: StaffSession) => Promise<T>) =>
    staffTransaction(db, getCookie(c, cookie) ?? "", (tx, s) => {
      c.set("userId", s.userId);
      return work(tx, s);
    });
  const ip = (c: Context) => ipBucket(c.req.header(config.edgeHeader) ?? null);
  app.post("/auth/login", async (c) => {
    const result = await staff.login(await input(c, credentials), ip(c));
    c.set("userId", result.userId);
    setCookie(c, cookie, result.token, options);
    return c.json({ state: result.state, methods: result.methods });
  });
  app.get("/auth/session", async (c) =>
    c.json(
      await withStaff(c, async (tx, s) => ({
        state: s.state,
        ...(s.state === "mfa_pending" && { methods: await staff.methodsFor(tx, s.userId) }),
      })),
    ),
  );
  app.get("/auth/protected", async (c) =>
    c.json(
      await withStaff(c, async (_tx, s) => {
        if (s.state !== "full") throw new HTTPException(403);
        return { userId: s.userId };
      }),
    ),
  );
  app.post("/auth/logout", async (c) => {
    await withStaff(c, (tx, s) =>
      tx.delete(schema.staffSession).where(eq(schema.staffSession.id, s.id)),
    );
    deleteCookie(c, cookie, options);
    return c.body(null, 204);
  });
  for (const method of ["totp", "backup"] as const) {
    app.post("/auth/verify/" + method, async (c) => {
      const body = await input(
        c,
        z.strictObject({ code: method === "totp" ? pin : z.string().min(1).max(64) }),
      );
      return rotate(c, await withStaff(c, (tx, s) => staff.verify(tx, s, method, body.code)));
    });
  }
  if (config.staff2faMockCode) {
    const hmac = (value: string) => createHmac("sha256", config.secret).update(value).digest("hex");
    app.post("/auth/verify/whatsapp/start", async (c) => {
      await input(c, z.strictObject({}));
      const clientIp = ip(c);
      await withStaff(c, async (tx, s) => {
        if (s.state !== "mfa_pending") throw new HTTPException(403);
        const f = await tx.query.twoFactor.findFirst({
          where: eq(schema.twoFactor.userId, s.userId),
        });
        if (!f || (f.lockedUntil && f.lockedUntil.getTime() > Date.now())) {
          throw new HTTPException(403);
        }
        const buckets: [string, number][] = [
          ["global", config.limits.global],
          ["account:" + hmac(s.userId), config.limits.account],
          ["ip:" + hmac(clientIp), config.limits.ip],
        ];
        for (const [bucket, max] of buckets) {
          const updated = await tx
            .insert(schema.spend)
            .values({ day: sql`(now() at time zone 'UTC')::date`, bucket, count: 1 })
            .onConflictDoUpdate({
              target: [schema.spend.day, schema.spend.bucket],
              set: { count: sql`${schema.spend.count}+1` },
              setWhere: sql`${schema.spend.count}<${max}`,
            })
            .returning({ count: schema.spend.count });
          if (!updated.length) throw new HTTPException(429, { message: "auth.sms_cap_reached" });
        }
      });
      return c.json({ sent: true, channel: "whatsapp", to: "+49 ••• ••12" });
    });
    app.post("/auth/verify/whatsapp", async (c) => {
      const { code } = await input(c, z.strictObject({ code: pin }));
      return rotate(c, await withStaff(c, (tx, s) => staff.verifyWhatsapp(tx, s, code)));
    });
  }
  app.post("/auth/change/password", async (c) => {
    const body = await input(
      c,
      z.strictObject({
        oldCode: pin,
        currentPassword: loginPassword,
        password: passwordRule,
      }),
    );
    const ok = await withStaff(c, (tx, s) =>
      staff.changePassword(tx, s, body.oldCode, body.currentPassword, body.password),
    );
    return ok ? c.json({ updated: true }) : c.json({ error: "invalid_factor" }, 401);
  });
  app.post("/auth/change/totp", async (c) => {
    const { oldCode } = await input(c, z.strictObject({ oldCode: pin }));
    const result = await withStaff(c, (tx, s) => staff.stageTotp(tx, s, oldCode));
    return result ? c.json(result) : c.json({ error: "invalid_factor" }, 401);
  });
  app.post("/auth/change/totp/confirm", async (c) => {
    const { code } = await input(c, z.strictObject({ code: pin }));
    const result = await withStaff(c, (tx, s) => staff.confirmTotp(tx, s, code));
    if (!result) return c.json({ error: "invalid_factor" }, 401);
    setCookie(c, cookie, result.token, options);
    return c.json({ state: "full", backupCodes: result.backupCodes });
  });
  app.post("/auth/setup/totp", async (c) => {
    await input(c, z.strictObject({}));
    return c.json(await withStaff(c, (tx, s) => staff.stageSetup(tx, s)));
  });
  app.post("/auth/setup/totp/confirm", async (c) => {
    const { code } = await input(c, z.strictObject({ code: pin }));
    const result = await withStaff(c, (tx, s) => staff.confirmSetup(tx, s, code));
    if (!result) return rejected(c);
    setCookie(c, cookie, result.token, options);
    return c.json({ state: "full", backupCodes: result.backupCodes });
  });
  app.post("/auth/phone/start", async (c) => {
    await input(c, z.strictObject({}));
    const b = await withStaff(c, staffBinding);
    return c.json({ id: await verify.start(b, ip(c)) });
  });
  app.post("/auth/phone/cancel", async (c) => {
    const { id } = await input(c, idInput);
    const b = await withStaff(c, staffBinding);
    return c.body(null, (await verify.cancel(id, b)) ? 204 : 409);
  });
  app.post("/auth/verify/phone", async (c) => {
    const { id, code } = await input(c, verifyInput);
    let attemptsLeft: number | undefined;
    const result = await verify.check(id, await withStaff(c, staffBinding), code, (finish) =>
      withStaff(c, async (tx, s) => {
        const b = await staffBinding(tx, s);
        const verdict = await finish(tx, b);
        if (!verdict.verified) {
          attemptsLeft = verdict.attemptsLeft;
          await staff.recordFailure(tx, s.userId);
          return null;
        }
        await tx
          .update(schema.twoFactor)
          .set({ lockedUntil: null, failedVerificationCount: 0 })
          .where(eq(schema.twoFactor.userId, s.userId));
        await tx.delete(schema.staffSession).where(eq(schema.staffSession.id, s.id));
        return issue(tx, s.userId, "full");
      }),
    );
    if (result === expired) return c.json({ error: "expired" }, 401);
    return rotate(c, result, attemptsLeft);
  });
  app.post("/auth/enroll/phone", async (c) => {
    const data = await input(c, enrollment);
    const b = await withStaff(c, async (_tx, s) => enrollBinding(s, data));
    return c.json({ id: await verify.start(b, ip(c)) });
  });
  app.post("/auth/enroll/phone/confirm", async (c) => {
    const { id, code, oldCode, ...data } = await input(
      c,
      enrollment.extend({ id: z.uuid(), code: pin, oldCode: pin }),
    );
    const binding = await withStaff(c, async (tx, s) =>
      (await staff.oldFactor(tx, s, oldCode)) ? enrollBinding(s, data) : null,
    );
    if (!binding) return c.body(null, 401);
    const ok = await verify.check(id, binding, code, (finish) =>
      withStaff(c, async (tx, s) => {
        if (!(await finish(tx, enrollBinding(s, data))).verified) return false;
        await tx
          .insert(schema.phoneFactor)
          .values({ userId: s.userId, ...data })
          .onConflictDoUpdate({ target: schema.phoneFactor.userId, set: data });
        await tx
          .delete(schema.staffSession)
          .where(and(eq(schema.staffSession.userId, s.userId), ne(schema.staffSession.id, s.id)));
        return true;
      }),
    );
    if (ok === expired) return c.json({ error: "expired" }, 401);
    return ok ? c.body(null, 204) : rejected(c);
  });
  app.get(voiceRoute, (c) =>
    upgradeVoice(c, config.voice, async (guestToken) => {
      const token = getCookie(c, cookie);
      if (!guestToken && !token) throw new HTTPException(401);
      if (!guestToken && c.req.header("Origin") !== origin) throw new HTTPException(403);
      const subject = guestToken
        ? "guest:" + (await resolveGuestToken(guestToken, config.guest)).reservationId
        : await staffTransaction(db, token ?? "", async (_tx, s) => {
            if (s.state !== "full") throw new HTTPException(401);
            return "staff:" + s.userId;
          });
      return createHmac("sha256", config.secret).update(subject).digest("hex");
    }),
  );
  async function guest(c: Context): Promise<Binding> {
    const { token, reservation } = await resolveGuest(c, config.guest);
    return {
      subject: reservation.reservationId,
      sessionId: digest(token),
      purpose: "guest_step_up",
      phone: reservation.phone,
      channel: reservation.channel,
    };
  }
  // The guest picks how the code travels. The destination is always the booked phone.
  app.get("/guest/step-up", async (c) => {
    const { reservation } = await resolveGuest(c, config.guest);
    return c.json({ phoneHint: maskPhone(reservation.phone), channel: reservation.channel });
  });
  app.post("/guest/step-up/start", async (c) => {
    const body = await input(c, z.strictObject({ channel: channel.optional() }));
    const b = await guest(c);
    return c.json({ id: await verify.start({ ...b, channel: body.channel ?? b.channel }, ip(c)) });
  });
  app.post("/guest/step-up/cancel", async (c) => {
    const { id } = await input(c, idInput);
    return c.body(null, (await verify.cancel(id, await guest(c))) ? 204 : 409);
  });
  app.post("/guest/verify/key-box", async (c) => {
    const { id, code } = await input(c, verifyInput),
      b = await guest(c);
    // A reservation without a key box (null) stays distinct from a failed check (undefined).
    const released = await verify.check(id, b, code, (finish) =>
      db.transaction(async (tx) => {
        const verdict = await finish(tx, b);
        return verdict.verified
          ? { key: await config.guest.keyBox(b, tx), attemptsLeft: 0 }
          : { key: undefined, attemptsLeft: verdict.attemptsLeft };
      }),
    );
    if (released === expired) return c.json({ error: "expired" }, 401);
    if (released === null) return rejected(c);
    if (released.key === undefined) return rejected(c, released.attemptsLeft);
    if (released.key === null) throw new HTTPException(404);
    return c.json({ keyBoxCode: released.key });
  });
  app.post("/api/vitals", async (c) => {
    const { name, value, route, release } = await input(
      c,
      z.strictObject({
        name: z.enum(["CLS", "INP", "LCP", "revisit-navigation"]),
        value: z.number().min(0).max(3_600_000),
        route: z.enum([
          "/",
          "/units",
          "/units/",
          "/units/$unitId",
          "/ops",
          "/sign-in",
          "/g/$token",
          "/tech",
          "/tech/$ticketId",
        ]),
        release: z.string().regex(/^(?:local|[0-9a-f]{7,40})$/),
      }),
    );
    c.set("vital", { metric: name, value, page: route, release });
    return c.body(null, 204);
  });
  const map = mapProxy(config.mapFetch);
  app.get(MAP_PREFIX + "*", (c) => map(new URL(c.req.url).pathname.slice(MAP_PREFIX.length)));
  app.route(
    "/api",
    caseRoutes({
      db,
      guest: config.guest,
      writer: config.caseEventWriter,
      cookie,
      freshTotp: staff.oldFactor,
    }),
  );
  return app;
}
