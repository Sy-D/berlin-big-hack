import { createHash, createHmac, timingSafeEqual, randomBytes, randomUUID } from "node:crypto";
import { and, eq, gt, schema, sql, type Database, type Transaction } from "@sparekey/db";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "@better-auth/drizzle-adapter";
import { twoFactor } from "better-auth/plugins/two-factor";
import {
  hashPassword,
  verifyPassword,
  symmetricEncrypt,
  symmetricDecrypt,
} from "better-auth/crypto";
import { createOTP } from "@better-auth/utils/otp";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import { compromised } from "./password";
export const loginPassword = z.string().min(1).max(128);
export const credentials = z.strictObject({
  email: z.email().transform((s) => s.toLowerCase()),
  password: loginPassword,
});
export const passwordRule = z.string().min(12).max(128);
const { user, staffSession, account } = schema;
export type StaffSession = typeof staffSession.$inferSelect;
export const digest = (value: string) => createHash("sha256").update(value).digest("hex");
export async function issue(
  tx: Transaction,
  userId: string,
  state: StaffSession["state"],
  pendingCookie: string | null = null,
) {
  const token = randomBytes(32).toString("base64url");
  await tx.insert(staffSession).values({
    id: digest(token),
    userId,
    state,
    pendingCookie,
    expiresAt: new Date(Date.now() + (state === "full" ? 8 * 3600 : 300) * 1000),
  });
  return token;
}
async function lock(tx: Transaction, subject: string) {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${subject},123))`);
}
export async function staffTransaction<T>(
  db: Database,
  token: string,
  work: (tx: Transaction, s: StaffSession) => Promise<T>,
) {
  return db.transaction(async (tx) => {
    const condition = and(
      eq(staffSession.id, digest(token)),
      gt(staffSession.expiresAt, sql`clock_timestamp()`),
    );
    const initial = await tx.query.staffSession.findFirst({ where: condition });
    if (!initial) throw new HTTPException(401);
    await lock(tx, initial.userId);
    const s = await tx.query.staffSession.findFirst({ where: condition });
    if (!s) throw new HTTPException(401);
    return work(tx, s);
  });
}
// The browser receives only the application's rotated, state-bound session.
async function discardInternalSession(tx: Transaction, response: Response) {
  const { token } = z.object({ token: z.string().min(1) }).parse(await response.json());
  await tx.delete(schema.session).where(eq(schema.session.token, token));
}
const owner = (id: string) => eq(schema.twoFactor.userId, id);
const factor = (tx: Transaction, id: string) => tx.query.twoFactor.findFirst({ where: owner(id) });
async function revoke(tx: Transaction, userId: string) {
  await tx.delete(staffSession).where(eq(staffSession.userId, userId));
  await tx.delete(schema.session).where(eq(schema.session.userId, userId));
}
async function recordFailure(tx: Transaction, userId: string) {
  const f = await factor(tx, userId);
  if (!f || (f.lockedUntil && f.lockedUntil.getTime() > Date.now())) return;
  const misses = (f.lockedUntil ? 0 : (f.failedVerificationCount ?? 0)) + 1;
  await tx
    .update(schema.twoFactor)
    .set({
      failedVerificationCount: misses,
      lockedUntil: misses >= 10 ? new Date(Date.now() + 900000) : null,
    })
    .where(owner(userId));
}
const newSecret = () => randomBytes(32).toString("base64url");
async function createStaff(tx: Transaction, email: string, hash: string) {
  const id = randomUUID();
  await tx.insert(user).values({ id, email, name: "Staff", emailVerified: true });
  await tx.insert(account).values({
    id: randomUUID(),
    userId: id,
    accountId: id,
    providerId: "credential",
    password: hash,
  });
  return id;
}
// Setup is only for a session opened by a password alone, and only while no factor is active.
async function setupUser(tx: Transaction, s: StaffSession) {
  if (s.state !== "enroll_required") throw new HTTPException(403);
  const u = await tx.query.user.findFirst({ where: eq(user.id, s.userId) });
  if (!u) throw new HTTPException(401);
  if (u.twoFactorEnabled) throw new HTTPException(403);
  return u;
}
export function staffAuth(
  db: Database,
  origin: string,
  secret: string,
  screen = compromised,
  mockWhatsappCode?: string,
) {
  const authFor = (tx: Transaction) =>
    betterAuth({
      appName: "SpareKey",
      baseURL: origin,
      secret,
      database: drizzleAdapter(tx, { provider: "pg", schema, transaction: true }),
      emailAndPassword: { enabled: true, disableSignUp: true },
      session: { cookieCache: { enabled: false } },
      advanced: {
        useSecureCookies: false,
        cookiePrefix: "__Host-sparekey",
        defaultCookieAttributes: { secure: true, httpOnly: true, sameSite: "strict", path: "/" },
        ipAddress: { disableIpTracking: true },
      },
      logger: { disabled: true },
      plugins: [
        twoFactor({ issuer: "SpareKey", backupCodeOptions: { storeBackupCodes: "encrypted" } }),
      ],
    });
  const encrypt = (data: string) => symmetricEncrypt({ key: secret, data });
  async function newBackupCodes() {
    const backupCodes = Array.from({ length: 10 }, () => randomBytes(12).toString("base64url"));
    return { backupCodes, stored: await encrypt(JSON.stringify(backupCodes)) };
  }
  async function setFactor(tx: Transaction, userId: string, email: string) {
    const raw = newSecret(),
      { backupCodes, stored } = await newBackupCodes();
    const fields = {
      secret: await encrypt(raw),
      backupCodes: stored,
      verified: true,
      failedVerificationCount: 0,
      lockedUntil: null,
    };
    await tx
      .insert(schema.twoFactor)
      .values({ id: randomUUID(), userId, ...fields })
      .onConflictDoUpdate({ target: schema.twoFactor.userId, set: fields });
    await tx.update(user).set({ twoFactorEnabled: true }).where(eq(user.id, userId));
    return { totpURI: createOTP(raw).url("SpareKey", email), backupCodes };
  }
  async function newHash(password: string) {
    passwordRule.parse(password);
    if (await screen(password)) throw new HTTPException(422);
    return hashPassword(password);
  }
  async function matchedStep(encrypted: string, code: string) {
    const otp = createOTP(await symmetricDecrypt({ key: secret, data: encrypted }));
    const now = Math.floor(Date.now() / 30000);
    let matched: number | null = null;
    for (const step of [now - 1, now, now + 1]) {
      if (timingSafeEqual(Buffer.from(code), Buffer.from(await otp.hotp(step)))) matched = step;
    }
    return matched;
  }
  async function oldFactor(tx: Transaction, s: StaffSession, code: string) {
    if (s.state !== "full") throw new HTTPException(403);
    const f = await factor(tx, s.userId);
    if (!f || (f.lockedUntil && f.lockedUntil.getTime() > Date.now())) return false;
    const step = await matchedStep(f.secret, code);
    if (step === null || step <= (f.lastTotpStep ?? -1)) {
      await recordFailure(tx, s.userId);
      return false;
    }
    await tx
      .update(schema.twoFactor)
      .set({ lastTotpStep: step, failedVerificationCount: 0, lockedUntil: null })
      .where(owner(s.userId));
    return true;
  }
  async function methodsFor(tx: Transaction, userId: string) {
    const methods = ["totp", "backup"];
    const enrolled = await tx.query.phoneFactor.findFirst({
      columns: { channel: true },
      where: eq(schema.phoneFactor.userId, userId),
    });
    if (enrolled) methods.push(enrolled.channel);
    if (mockWhatsappCode && !methods.includes("whatsapp")) methods.push("whatsapp");
    return methods;
  }
  return {
    oldFactor,
    recordFailure,
    methodsFor,
    async seed(email: string, password: string) {
      const body = credentials.parse({ email, password }),
        hash = await newHash(body.password);
      return db.transaction(async (tx) =>
        setFactor(tx, await createStaff(tx, body.email, hash), body.email),
      );
    },
    // Creates an account without a factor. Its first login must set up an authenticator.
    async invite(email: string, password: string) {
      const body = credentials.parse({ email, password }),
        hash = await newHash(body.password);
      return db.transaction(async (tx) => ({ userId: await createStaff(tx, body.email, hash) }));
    },
    async login(body: z.infer<typeof credentials>, ip: string) {
      const { loginQuota } = schema;
      await db.transaction(async (tx) => {
        for (const [value, cap] of [
          ["account:" + body.email, 10],
          ["ip:" + ip, 50],
        ] as const) {
          const bucket = createHmac("sha256", secret).update(value).digest("hex");
          const expired = sql`${loginQuota.expiresAt}<=now()`;
          const expiry = sql`now()+interval '5 minutes'`;
          const reserved = await tx
            .insert(loginQuota)
            .values({ bucket, count: 1, expiresAt: expiry })
            .onConflictDoUpdate({
              target: loginQuota.bucket,
              set: {
                count: sql`case when ${expired} then 1 else ${loginQuota.count}+1 end`,
                expiresAt: sql`case when ${expired} then ${expiry} else ${loginQuota.expiresAt} end`,
              },
              setWhere: sql`${expired} or ${loginQuota.count}<${cap}`,
            })
            .returning({ count: loginQuota.count });
          if (!reserved.length) throw new HTTPException(429);
        }
      });
      return db.transaction(async (tx) => {
        const existing = await tx.query.user.findFirst({ where: eq(user.email, body.email) });
        if (existing) await lock(tx, existing.id);
        const result = await authFor(tx).api.signInEmail({ body, asResponse: true });
        if (!result.ok || !existing) throw new HTTPException(401);
        const cookie = result.headers
          .getSetCookie()
          .map((line) => line.split(";")[0])
          .find((v) => v?.startsWith("__Host-sparekey.two_factor="));
        if (!cookie) await discardInternalSession(tx, result);
        const state = cookie ? "mfa_pending" : "enroll_required";
        const methods = cookie ? await methodsFor(tx, existing.id) : [];
        return {
          userId: existing.id,
          token: await issue(tx, existing.id, state, cookie),
          state,
          methods,
        };
      });
    },
    async verify(tx: Transaction, s: StaffSession, method: "totp" | "backup", code: string) {
      if (s.state !== "mfa_pending" || !s.pendingCookie) throw new HTTPException(403);
      const input = {
        headers: new Headers({ cookie: s.pendingCookie }),
        body: { code },
        asResponse: true as const,
      };
      let step: number | null = null;
      if (method === "totp") {
        const f = await factor(tx, s.userId);
        if (!f) return null;
        step = await matchedStep(f.secret, code);
        if (step !== null && step <= (f.lastTotpStep ?? -1)) {
          await recordFailure(tx, s.userId);
          return null;
        }
      }
      const auth = authFor(tx);
      const response =
        method === "totp"
          ? await auth.api.verifyTOTP(input)
          : await auth.api.verifyBackupCode(input);
      if (!response.ok) return null;
      if (method === "totp") {
        if (step === null) throw new HTTPException(401);
        await tx.update(schema.twoFactor).set({ lastTotpStep: step }).where(owner(s.userId));
      }
      await discardInternalSession(tx, response);
      await tx.delete(staffSession).where(eq(staffSession.id, s.id));
      return issue(tx, s.userId, "full");
    },
    async verifyWhatsapp(tx: Transaction, s: StaffSession, code: string) {
      if (!mockWhatsappCode) throw new HTTPException(404);
      if (s.state !== "mfa_pending") throw new HTTPException(403);
      const f = await factor(tx, s.userId);
      if (!f || (f.lockedUntil && f.lockedUntil.getTime() > Date.now())) return null;
      if (!timingSafeEqual(Buffer.from(code), Buffer.from(mockWhatsappCode))) {
        await recordFailure(tx, s.userId);
        return null;
      }
      await tx
        .update(schema.twoFactor)
        .set({ lockedUntil: null, failedVerificationCount: 0 })
        .where(owner(s.userId));
      await tx.delete(staffSession).where(eq(staffSession.id, s.id));
      return issue(tx, s.userId, "full");
    },
    async changePassword(
      tx: Transaction,
      s: StaffSession,
      code: string,
      currentPassword: string,
      password: string,
    ) {
      if (s.state !== "full") throw new HTTPException(403);
      // A locked account fails in oldFactor anyway; refuse before spending a password hash on it.
      const f = await factor(tx, s.userId);
      if (f?.lockedUntil && f.lockedUntil.getTime() > Date.now()) return false;
      const credential = and(eq(account.userId, s.userId), eq(account.providerId, "credential"));
      const a = await tx.query.account.findFirst({ where: credential });
      if (
        !a?.password ||
        !(await verifyPassword({ hash: a.password, password: currentPassword }))
      ) {
        await recordFailure(tx, s.userId);
        return false;
      }
      if (!(await oldFactor(tx, s, code))) return false;
      await tx
        .update(account)
        .set({ password: await newHash(password) })
        .where(credential);
      await revoke(tx, s.userId);
      return true;
    },
    async stageTotp(tx: Transaction, s: StaffSession, code: string) {
      if (!(await oldFactor(tx, s, code))) return null;
      const u = await tx.query.user.findFirst({ where: eq(user.id, s.userId) });
      if (!u) throw new HTTPException(401);
      const raw = newSecret();
      await tx
        .update(schema.twoFactor)
        .set({ pendingSecret: await encrypt(raw) })
        .where(owner(s.userId));
      return { totpURI: createOTP(raw).url("SpareKey", u.email) };
    },
    async confirmTotp(tx: Transaction, s: StaffSession, code: string) {
      if (s.state !== "full") throw new HTTPException(403);
      const f = await factor(tx, s.userId);
      if (!f?.pendingSecret || (f.lockedUntil && f.lockedUntil.getTime() > Date.now())) return null;
      const step = await matchedStep(f.pendingSecret, code);
      if (step === null) {
        await recordFailure(tx, s.userId);
        return null;
      }
      const { backupCodes, stored } = await newBackupCodes();
      await tx
        .update(schema.twoFactor)
        .set({
          secret: f.pendingSecret,
          pendingSecret: null,
          lastTotpStep: step,
          lockedUntil: null,
          failedVerificationCount: 0,
          backupCodes: stored,
        })
        .where(owner(s.userId));
      await revoke(tx, s.userId);
      return { token: await issue(tx, s.userId, "full"), backupCodes };
    },
    async stageSetup(tx: Transaction, s: StaffSession) {
      const u = await setupUser(tx, s),
        raw = newSecret();
      const pendingSecret = await encrypt(raw);
      // The active secret stays unknown to everyone until confirmation. A new staging keeps the
      // miss counter and lock, so restarting setup does not reset the attempt budget.
      await tx
        .insert(schema.twoFactor)
        .values({
          id: randomUUID(),
          userId: s.userId,
          secret: await encrypt(newSecret()),
          backupCodes: await encrypt("[]"),
          pendingSecret,
          verified: false,
        })
        .onConflictDoUpdate({ target: schema.twoFactor.userId, set: { pendingSecret } });
      return { totpURI: createOTP(raw).url("SpareKey", u.email) };
    },
    async confirmSetup(tx: Transaction, s: StaffSession, code: string) {
      await setupUser(tx, s);
      const f = await factor(tx, s.userId);
      if (!f?.pendingSecret || (f.lockedUntil && f.lockedUntil.getTime() > Date.now())) return null;
      const step = await matchedStep(f.pendingSecret, code);
      if (step === null) {
        await recordFailure(tx, s.userId);
        return null;
      }
      const { backupCodes, stored } = await newBackupCodes();
      await tx
        .update(schema.twoFactor)
        .set({
          secret: f.pendingSecret,
          pendingSecret: null,
          backupCodes: stored,
          verified: true,
          lastTotpStep: step,
          lockedUntil: null,
          failedVerificationCount: 0,
        })
        .where(owner(s.userId));
      await tx.update(user).set({ twoFactorEnabled: true }).where(eq(user.id, s.userId));
      await revoke(tx, s.userId);
      return { token: await issue(tx, s.userId, "full"), backupCodes };
    },
  };
}
