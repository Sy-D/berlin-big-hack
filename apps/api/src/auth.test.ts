import { afterAll, beforeAll, beforeEach, expect, test } from "bun:test";
import { randomBytes, randomUUID } from "node:crypto";
import { base32 } from "@better-auth/utils/base32";
import { createOTP } from "@better-auth/utils/otp";
import { connect, eq, schema, sql } from "@spare-key/db";
import { migrateAuth } from "@spare-key/db/migrate";
import { z } from "zod";
import { createApp } from "./app";
import { staffAuth } from "./staff";
import { ipBucket, type Channel } from "./verify";
const database = z.url().parse(process.env.AUTH_TEST_DATABASE_URL);
if (!new URL(database).pathname.endsWith("_test"))
  throw new Error("Auth tests require a dedicated database ending in _test");
const db = connect(database);
const origin = "https://staff.example.test",
  secret = randomBytes(48).toString("hex");
const email = randomUUID() + "@example.test",
  password = randomBytes(24).toString("hex");
let phone = "+4915123456789",
  calls = 0,
  checks = 0,
  cancels = 0,
  channel: Channel = "sms";
const codes = new Map<string, string>();
const limits = { account: 100, destination: 100, ip: 100, global: 100 };
const app = createApp({
  origin,
  db,
  secret,
  edgeHeader: "x-edge-client",
  countries: ["DE"],
  limits,
  screen: async () => false,
  provider: {
    async start(_phone, chosen) {
      channel = chosen;
      calls++;
      const id = randomUUID();
      codes.set(id, "123456");
      return id;
    },
    async check(id, code) {
      checks++;
      return codes.get(id) === code;
    },
    async cancel() {
      cancels++;
      return true;
    },
  },
  guest: {
    async resolve(token) {
      return ["a", "b"].includes(token)
        ? { reservationId: "reservation", phone, channel: "sms" }
        : null;
    },
    async keyBox() {
      return "mock-box";
    },
  },
});
const server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: app.fetch });
let otp: ReturnType<typeof createOTP>, backup: string;
beforeAll(async () => {
  await migrateAuth(db);
  const kit = await staffAuth(db, origin, secret, async () => false).seed(email, password);
  otp = createOTP(base32.decode(z.string().parse(new URL(kit.totpURI).searchParams.get("secret"))));
  backup = z.string().parse(kit.backupCodes[0]);
});
beforeEach(async () => {
  await db.delete(schema.challenge);
  await db.delete(schema.spend);
  calls = 0;
  checks = 0;
  cancels = 0;
  limits.ip = 100;
  phone = "+4915123456789";
});
afterAll(async () => {
  await server.stop(true);
  await db.$client.end();
});
function post(
  route: string,
  body: Record<string, string>,
  cookie = "",
  token = "a",
  extra?: HeadersInit,
) {
  const h = new Headers({
    Origin: origin,
    Cookie: cookie,
    Authorization: "Bearer " + token,
    "Content-Type": "application/json",
  });
  new Headers(extra).forEach((v, k) => h.set(k, v));
  return fetch(new URL(route, server.url), {
    method: "POST",
    headers: h,
    body: JSON.stringify(body),
  });
}
const sessionCookie = (r: Response) => z.string().parse(r.headers.get("set-cookie")?.split(";")[0]);
const login = async () => sessionCookie(await post("/auth/login", { email, password }));
const protectedRoute = (cookie: string) =>
  fetch(new URL("/auth/protected", server.url), { headers: { cookie } });
const start = () => post("/guest/step-up/start", {});
async function challengeId(r: Response) {
  expect(r.status).toBe(200);
  return z.object({ id: z.uuid() }).parse(await r.json()).id;
}
const check = (id: string, code = "123456", token = "a") =>
  post("/guest/verify/key-box", { id, code }, "", token);
test("pending password session can only finish MFA, full session replaces it", async () => {
  const res = await post("/auth/login", { email, password });
  expect(await res.json()).toEqual({ state: "mfa_pending", methods: ["totp", "backup"] });
  const pending = sessionCookie(res);
  expect(res.headers.get("set-cookie")).toContain("HttpOnly");
  expect((await protectedRoute(pending)).status).toBe(403);
  expect((await post("/auth/enroll/phone", { phone, channel: "sms" }, pending)).status).toBe(403);
  expect((await post("/auth/change/totp", { oldCode: await otp.totp() }, pending)).status).toBe(
    403,
  );
  const verified = await post("/auth/verify/totp", { code: await otp.totp() }, pending);
  expect(verified.status).toBe(200);
  expect((await protectedRoute(sessionCookie(verified))).status).toBe(200);
  expect((await protectedRoute(pending)).status).toBe(401);
});
test("two separate logins cannot spend the same backup code twice", async () => {
  const sessions = await Promise.all([login(), login()]);
  const outcomes = await Promise.all(
    sessions.map((s) => post("/auth/verify/backup", { code: backup }, s)),
  );
  expect(outcomes.map((r) => r.status).toSorted()).toEqual([200, 401]);
});
test("Verify binds the booking session and releases the key box once", async () => {
  const id = await challengeId(await start());
  expect((await check(id, "123456", "b")).status).toBe(401);
  expect(checks).toBe(0);
  const results = await Promise.all([check(id), check(id)]);
  expect(results.map((r) => r.status).toSorted()).toEqual([200, 401]);
  expect(await results.find((r) => r.ok)?.json()).toEqual({ keyBoxCode: "mock-box" });
  expect(checks).toBe(1);
});
test("third wrong code and expiry both close verification", async () => {
  const id = await challengeId(await start());
  for (let i = 0; i < 3; i++) expect((await check(id, "000000")).status).toBe(401);
  expect((await check(id)).status).toBe(401);
  expect(checks).toBe(3);
  const next = await challengeId(await start());
  await db
    .update(schema.challenge)
    .set({ expiresAt: new Date(0) })
    .where(eq(schema.challenge.id, next));
  expect((await check(next)).status).toBe(401);
  expect(checks).toBe(3);
});
test("one active destination and minimum cancel age", async () => {
  const id = await challengeId(await start());
  expect((await start()).status).toBe(409);
  expect(calls).toBe(1);
  expect((await post("/guest/step-up/cancel", { id })).status).toBe(409);
  expect(cancels).toBe(0);
  await db
    .update(schema.challenge)
    .set({ createdAt: sql`now()-interval '31 seconds'` })
    .where(eq(schema.challenge.id, id));
  expect((await post("/guest/step-up/cancel", { id })).status).toBe(204);
  expect(cancels).toBe(1);
});
test("durable IP cap ignores forwarded headers", async () => {
  limits.ip = 1;
  await challengeId(await start());
  const res = await post("/guest/step-up/start", {}, "", "a", { "X-Forwarded-For": "192.0.2.1" });
  expect(res.status).toBe(429);
  expect(calls).toBe(1);
  expect(ipBucket("::ffff:192.0.2.1")).toBe(ipBucket("192.0.2.1"));
  expect(ipBucket("2001:db8::1")).toBe(ipBucket("2001:db8::98"));
});
test("only eligible mobile destinations reach provider", async () => {
  for (const num of ["+49301234567", "+447911123456"]) {
    phone = num;
    expect((await start()).status).toBe(422);
  }
  expect(calls).toBe(0);
});
test("login and logout require the configured Origin", async () => {
  for (const route of ["/auth/login", "/auth/logout"])
    for (const headers of [new Headers(), new Headers({ Origin: "https://foreign.example" })])
      expect((await fetch(new URL(route, server.url), { method: "POST", headers })).status).toBe(
        403,
      );
});
test("only enrolled staff can use their verified preferred phone channel", async () => {
  const pending = await login();
  expect((await post("/auth/phone/start", {}, pending)).status).toBe(403);
  const oldCode = await otp.totp(),
    full = sessionCookie(await post("/auth/verify/totp", { code: oldCode }, pending));
  const data = { phone, channel: "whatsapp" };
  const id = await challengeId(await post("/auth/enroll/phone", data, full));
  expect(
    (await post("/auth/enroll/phone/confirm", { ...data, id, code: "123456", oldCode }, full))
      .status,
  ).toBe(204);
  const next = await login();
  expect((await post("/auth/phone/start", { channel: "sms" }, next)).status).toBe(422);
  const other = await login();
  const challenge = await challengeId(await post("/auth/phone/start", {}, next));
  expect(channel).toBe("whatsapp");
  expect((await post("/auth/verify/phone", { id: challenge, code: "123456" }, other)).status).toBe(
    401,
  );
  expect((await post("/auth/verify/phone", { id: challenge, code: "123456" }, next)).status).toBe(
    200,
  );
});
const serverCode = (uri: string) =>
  createOTP(base32.decode(z.string().parse(new URL(uri).searchParams.get("secret")))).totp();
test("replacing a TOTP or password requires the old factor and invalidates prior sessions", async () => {
  const userEmail = randomUUID() + "@example.test";
  const initial = await staffAuth(db, origin, secret, async () => false).seed(userEmail, password);
  const open = async (pass: string) =>
    sessionCookie(await post("/auth/login", { email: userEmail, password: pass }));
  const elevated = async (uri: string) =>
    sessionCookie(
      await post("/auth/verify/totp", { code: await serverCode(uri) }, await open(password)),
    );
  const full = await elevated(initial.totpURI),
    other = await elevated(initial.totpURI),
    pending = await open(password);
  const oldCode = await serverCode(initial.totpURI);
  const wrong = (Number(oldCode) + 1).toString().padStart(6, "0").slice(-6);
  expect((await post("/auth/change/totp", { oldCode: wrong }, full)).status).toBe(401);
  const response = await post("/auth/change/totp", { oldCode }, full);
  expect(response.status).toBe(200);
  const kit = z.object({ totpURI: z.string() }).parse(await response.json());
  for (const cookie of [full, other, pending])
    expect((await protectedRoute(cookie)).status).toBe(401);
  const next = await elevated(kit.totpURI),
    nextPassword = randomBytes(24).toString("hex");
  expect(
    (
      await post(
        "/auth/change/password",
        { oldCode: await serverCode(kit.totpURI), password: nextPassword },
        next,
      )
    ).status,
  ).toBe(200);
  expect((await protectedRoute(next)).status).toBe(401);
  expect((await post("/auth/login", { email: userEmail, password })).status).toBe(401);
  expect((await post("/auth/login", { email: userEmail, password: nextPassword })).status).toBe(
    200,
  );
});
