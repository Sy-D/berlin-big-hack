import { afterAll, beforeAll, beforeEach, expect, test } from "bun:test";
import { randomBytes, randomUUID } from "node:crypto";
import { base32 } from "@better-auth/utils/base32";
import { createOTP } from "@better-auth/utils/otp";
import { connect, eq, schema } from "@spare-key/db";
import { migrateAuth } from "@spare-key/db/migrate";
import { z } from "zod";
import { createApp } from "./app";
import { reservationAccess } from "./reservations";
import { staffAuth } from "./staff";
import type { Channel } from "./verify";

const url = z.url().parse(process.env.AUTH_TEST_DATABASE_URL);
if (!new URL(url).pathname.endsWith("_test"))
  throw new Error("Step-up tests require a dedicated test database");
const db = connect(url);
const origin = "https://step-up.example.test";
const secret = randomBytes(48).toString("hex");
const password = randomBytes(24).toString("hex");
const demoBox = String(10_000_000 + Math.floor(Math.random() * 90_000_000));
const verifyCode = "123456";
const sent: { id: string; phone: string; channel: Channel }[] = [];
const auth = staffAuth(db, origin, secret, async () => false);
const app = createApp({
  db,
  origin,
  secret,
  edgeHeader: "x-edge-client",
  guest: reservationAccess(db, demoBox),
  limits: { account: 100, destination: 100, ip: 100, global: 100 },
  countries: ["DE"],
  screen: async () => false,
  provider: {
    async start(phone, channel) {
      const id = randomUUID();
      sent.push({ id, phone, channel });
      return id;
    },
    async check(id, code) {
      return sent.some((send) => send.id === id) && code === verifyCode;
    },
    async cancel() {
      return true;
    },
  },
});
const server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: app.fetch });

beforeAll(async () => {
  await migrateAuth(db);
});
beforeEach(async () => {
  await db.delete(schema.challenge);
  await db.delete(schema.spend);
  await db.delete(schema.loginQuota);
});
afterAll(async () => {
  await server.stop(true);
  await db.$client.end();
});

function request(
  path: string,
  { token, cookie, data }: { token?: string; cookie?: string; data?: z.core.util.JSONType } = {},
) {
  const headers = new Headers({ Origin: origin });
  if (token) headers.set("Authorization", "Bearer " + token);
  if (cookie) headers.set("Cookie", cookie);
  if (data !== undefined) headers.set("Content-Type", "application/json");
  return fetch(new URL(path, server.url), {
    headers,
    method: data === undefined ? "GET" : "POST",
    body: data === undefined ? null : JSON.stringify(data),
  });
}
const cookieFrom = (response: Response) =>
  z.string().min(1).parse(response.headers.get("Set-Cookie")?.split(";")[0]);
const authenticator = (uri: string) =>
  createOTP(base32.decode(z.string().parse(new URL(uri).searchParams.get("secret"))));
const step = () => Math.floor(Date.now() / 30000);
// A six-digit code outside the accepted window of the given authenticator.
async function wrongCode(otp: ReturnType<typeof createOTP>) {
  const now = step();
  const valid = await Promise.all([now - 1, now, now + 1].map((s) => otp.hotp(s)));
  for (let n = 0; ; n++) {
    const code = String(n).padStart(6, "0");
    if (!valid.includes(code)) return code;
  }
}
const isFull = async (cookie: string) =>
  (await request("/auth/protected", { cookie })).status === 200;
async function login(email: string) {
  const response = await request("/auth/login", { data: { email, password } });
  expect(response.status).toBe(200);
  return {
    cookie: cookieFrom(response),
    body: z
      .object({ state: z.string(), methods: z.array(z.string()) })
      .parse(await response.json()),
  };
}
async function invited() {
  const email = randomUUID() + "@example.test";
  const { userId } = await auth.invite(email, password);
  return { email, userId };
}
async function enrolled() {
  const email = randomUUID() + "@example.test";
  const kit = await auth.seed(email, password);
  const backupCodes = [...kit.backupCodes];
  const full = async () => {
    const response = await request("/auth/verify/backup", {
      cookie: (await login(email)).cookie,
      data: { code: z.string().parse(backupCodes.shift()) },
    });
    expect(response.status).toBe(200);
    return cookieFrom(response);
  };
  const cookie = await full();
  const { userId } = z
    .object({ userId: z.string() })
    .parse(await (await request("/auth/protected", { cookie })).json());
  return { email, userId, otp: authenticator(kit.totpURI), cookie, full };
}
async function stage(cookie: string) {
  const response = await request("/auth/setup/totp", { cookie, data: {} });
  expect(response.status).toBe(200);
  return authenticator(z.object({ totpURI: z.string() }).parse(await response.json()).totpURI);
}

test("a password-only session sets up TOTP and is replaced by a full session", async () => {
  const { email } = await invited();
  const first = await login(email);
  expect(first.body).toEqual({ state: "enroll_required", methods: [] });
  const other = await login(email);
  expect(await isFull(first.cookie)).toBe(false);
  const otp = await stage(first.cookie);
  const missed = await request("/auth/setup/totp/confirm", {
    cookie: first.cookie,
    data: { code: await wrongCode(otp) },
  });
  expect(missed.status).toBe(401);
  expect(await isFull(first.cookie)).toBe(false);
  const confirmed = await request("/auth/setup/totp/confirm", {
    cookie: first.cookie,
    data: { code: await otp.totp() },
  });
  expect(confirmed.status).toBe(200);
  const result = z
    .strictObject({ state: z.literal("full"), backupCodes: z.array(z.string()).length(10) })
    .parse(await confirmed.json());
  const full = cookieFrom(confirmed);
  expect(full).not.toBe(first.cookie);
  expect(await isFull(full)).toBe(true);
  // The setup session and every other password-only session are gone.
  for (const cookie of [first.cookie, other.cookie])
    expect((await request("/auth/session", { cookie })).status).toBe(401);
  expect((await request("/auth/setup/totp", { cookie: other.cookie, data: {} })).status).toBe(401);
  // The next sign-in asks for the new factor, and a returned backup code works once.
  const next = await login(email);
  expect(next.body).toEqual({ state: "mfa_pending", methods: ["totp", "backup"] });
  const backup = { code: z.string().parse(result.backupCodes[0]) };
  const verified = await request("/auth/verify/backup", { cookie: next.cookie, data: backup });
  expect(verified.status).toBe(200);
  const again = await request("/auth/verify/backup", {
    cookie: (await login(email)).cookie,
    data: backup,
  });
  expect(again.status).toBe(401);
});

test("setup is refused for mfa_pending and full sessions and keeps the active factor", async () => {
  const staff = await enrolled();
  const pending = (await login(staff.email)).cookie;
  const before = await db.query.twoFactor.findFirst({
    where: eq(schema.twoFactor.userId, staff.userId),
  });
  for (const cookie of [pending, staff.cookie]) {
    expect((await request("/auth/setup/totp", { cookie, data: {} })).status).toBe(403);
    const confirm = { cookie, data: { code: await staff.otp.totp() } };
    expect((await request("/auth/setup/totp/confirm", confirm)).status).toBe(403);
  }
  const after = await db.query.twoFactor.findFirst({
    where: eq(schema.twoFactor.userId, staff.userId),
  });
  expect(after).toEqual(before);
  expect(after?.pendingSecret).toBeNull();
});

test("the TOTP step that confirmed setup cannot be replayed at sign-in", async () => {
  const { email } = await invited();
  const { cookie } = await login(email);
  const otp = await stage(cookie);
  const code = await otp.totp();
  const confirmed = await request("/auth/setup/totp/confirm", { cookie, data: { code } });
  expect(confirmed.status).toBe(200);
  const pending = (await login(email)).cookie;
  expect((await request("/auth/verify/totp", { cookie: pending, data: { code } })).status).toBe(
    401,
  );
  const fresh = await otp.hotp(step() + 1);
  expect(
    (await request("/auth/verify/totp", { cookie: pending, data: { code: fresh } })).status,
  ).toBe(200);
});

test("setup confirmation locks after ten misses and restaging keeps the lock", async () => {
  const { email } = await invited();
  const { cookie } = await login(email);
  const otp = await stage(cookie);
  const miss = { cookie, data: { code: await wrongCode(otp) } };
  for (let i = 0; i < 10; i++)
    expect((await request("/auth/setup/totp/confirm", miss)).status).toBe(401);
  const valid = { cookie, data: { code: await otp.totp() } };
  expect((await request("/auth/setup/totp/confirm", valid)).status).toBe(401);
  const restaged = await stage(cookie);
  const retry = { cookie, data: { code: await restaged.totp() } };
  expect((await request("/auth/setup/totp/confirm", retry)).status).toBe(401);
  expect(await isFull(cookie)).toBe(false);
});
