import { afterAll, beforeAll, beforeEach, expect, spyOn, test } from "bun:test";
import { randomBytes, randomUUID } from "node:crypto";
import { get } from "node:http";
import type { Duplex } from "node:stream";
import { base32 } from "@better-auth/utils/base32";
import { createOTP } from "@better-auth/utils/otp";
import { connect, eq, schema, sql } from "@sparekey/db";
import { fakeVoiceAdapter } from "@sparekey/integrations/testing";
import { voiceMaxFrameBytes } from "@sparekey/integrations";
import { migrateAuth } from "@sparekey/db/migrate";
import { z } from "zod";
import { createApp } from "./app";
import { voiceServer } from "./voice";
import { staffAuth } from "./staff";
import { ipBucket, type Channel } from "./verify";
const testDatabaseUrl = process.env.AUTH_TEST_DATABASE_URL;
if (!testDatabaseUrl)
  throw new Error(
    "Set AUTH_TEST_DATABASE_URL for auth tests (locally: cp .env.example .env && bun run dev:services).",
  );
const database = z.url().parse(testDatabaseUrl);
if (!new URL(database).pathname.endsWith("_test"))
  throw new Error("Auth tests require a dedicated database ending in _test");
const db = connect(database);
const origin = "https://staff.example.test",
  secret = randomBytes(48).toString("hex");
let email: string;
const password = randomBytes(24).toString("hex");
let phone = "+4915123456789",
  calls = 0,
  checks = 0,
  cancels = 0,
  channel: Channel = "sms";
let failStart = false;
let failGuestResolve = false;
let failKeyBox = false;
let duringCheck: (() => Promise<void>) | undefined;
let inspectLocks = false;
async function assertUnlocked(id: string) {
  if (!inspectLocks) return;
  await db.transaction(async (tx) => {
    const [row] = await tx
      .select()
      .from(schema.challenge)
      .where(eq(schema.challenge.providerId, id))
      .for("update", { noWait: true });
    if (!row) throw new Error("Missing challenge");
    const result = await tx.execute(
      sql`select pg_try_advisory_xact_lock(hashtextextended(${row.subject},123)) as available`,
    );
    expect(result.rows[0]?.available).toBe(true);
  });
}
const codes = new Map<string, string>();
const limits = { account: 100, destination: 100, ip: 100, global: 100 };
const voice = fakeVoiceAdapter({ origins: [origin, "https://app.example"], ttlMs: 1000 });
const app = createApp({
  voice: voice.adapter,
  origin,
  db,
  secret,
  edgeHeader: "x-edge-client",
  countries: ["DE"],
  limits,
  screen: async () => false,
  mapFetch: Object.assign(
    async () => new Response("{}", { headers: { "Content-Type": "application/json" } }),
    { preconnect: fetch.preconnect },
  ),
  provider: {
    async start(_phone, chosen) {
      channel = chosen;
      calls++;
      if (failStart) throw new Error("unavailable");
      const id = randomUUID();
      codes.set(id, "123456");
      return id;
    },
    async check(id, code) {
      checks++;
      await assertUnlocked(id);
      await duringCheck?.();
      return codes.get(id) === code;
    },
    async cancel(id) {
      await assertUnlocked(id);
      cancels++;
      return true;
    },
  },
  guest: {
    async resolve(token) {
      if (failGuestResolve) throw new Error("Reservation lookup failed");
      return ["a", "b"].includes(token)
        ? { reservationId: "reservation", phone, channel: "sms" }
        : null;
    },
    async keyBox() {
      if (failKeyBox) throw new Error("Key box unavailable");
      return "mock-box";
    },
    async unitKeyBox() {
      return null;
    },
  },
});
const server = Bun.serve({ hostname: "127.0.0.1", port: 0, ...voiceServer(app) });
let otp: ReturnType<typeof createOTP>, backup: string;
beforeAll(async () => {
  await migrateAuth(db);
});
beforeEach(async () => {
  email = randomUUID() + "@example.test";
  const kit = await staffAuth(db, origin, secret, async () => false).seed(email, password);
  otp = createOTP(base32.decode(z.string().parse(new URL(kit.totpURI).searchParams.get("secret"))));
  backup = z.string().parse(kit.backupCodes[0]);
});
beforeEach(async () => {
  await db.delete(schema.challenge);
  await db.delete(schema.spend);
  await db.delete(schema.loginQuota);
  calls = 0;
  checks = 0;
  cancels = 0;
  Object.assign(limits, { account: 100, destination: 100, ip: 100, global: 100 });
  failStart = false;
  failKeyBox = false;
  duringCheck = undefined;
  inspectLocks = false;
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
  const attributes = res.headers.get("set-cookie")?.split("; ").slice(1).toSorted();
  expect(attributes).toEqual(["HttpOnly", "Path=/", "SameSite=Strict", "Secure"]);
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
  const closed = await check(id);
  expect(closed.status).toBe(401);
  expect(await closed.json()).toEqual({ error: "invalid_factor" });
  expect(checks).toBe(3);
  const next = await challengeId(await start());
  await db
    .update(schema.challenge)
    .set({ expiresAt: new Date(0) })
    .where(eq(schema.challenge.id, next));
  const foreign = await check(next, "123456", "b");
  expect(foreign.status).toBe(401);
  expect(await foreign.json()).toEqual({ error: "invalid_factor" });
  const expired = await check(next);
  expect(expired.status).toBe(401);
  expect(await expired.json()).toEqual({ error: "expired" });
  expect(checks).toBe(3);
});
test("a failed key-box release after a correct code frees the destination", async () => {
  const id = await challengeId(await start());
  failKeyBox = true;
  expect((await check(id)).status).toBe(500);
  failKeyBox = false;
  const retry = await check(id);
  expect(retry.status).toBe(401);
  expect(await retry.json()).toEqual({ error: "invalid_factor" });
  expect(checks).toBe(1);
  expect(await challengeId(await start())).not.toBe(id);
});
test("a staff session that ends during the provider check frees the destination", async () => {
  const userEmail = randomUUID() + "@example.test";
  const kit = await staffAuth(db, origin, secret, async () => false).seed(userEmail, password);
  const signIn = async (code: string) =>
    sessionCookie(
      await post(
        "/auth/verify/backup",
        { code },
        sessionCookie(await post("/auth/login", { email: userEmail, password })),
      ),
    );
  const full = await signIn(z.string().parse(kit.backupCodes[0]));
  const data = { phone, channel: "sms" };
  const id = await challengeId(await post("/auth/enroll/phone", data, full));
  duringCheck = async () => {
    await db.delete(schema.staffSession);
  };
  const oldCode = await serverCode(kit.totpURI);
  const confirm = await post(
    "/auth/enroll/phone/confirm",
    { ...data, id, code: "123456", oldCode },
    full,
  );
  expect(confirm.status).toBe(401);
  duringCheck = undefined;
  const next = await signIn(z.string().parse(kit.backupCodes[1]));
  expect(await challengeId(await post("/auth/enroll/phone", data, next))).not.toBe(id);
});
test("a challenge replaced while its check is in flight stays retired", async () => {
  const id = await challengeId(await start());
  duringCheck = async () => {
    duringCheck = undefined;
    await db
      .update(schema.challenge)
      .set({ expiresAt: new Date(0) })
      .where(eq(schema.challenge.id, id));
    await challengeId(await start());
  };
  const res = await check(id, "000000");
  expect(res.status).toBe(401);
  expect(await res.json()).toEqual({ error: "invalid_factor", attemptsLeft: 0 });
});
test("one active destination and minimum cancel age", async () => {
  const id = await challengeId(await start());
  expect((await start()).status).toBe(409);
  expect(calls).toBe(1);
  expect((await post("/guest/step-up/cancel", { id })).status).toBe(409);
  expect(cancels).toBe(0);
  inspectLocks = true;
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
test("the map proxy is mounted behind the global middleware with its own cache header", async () => {
  const response = await fetch(new URL("/api/map/styles/positron", server.url));
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toBe("public, max-age=86400");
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
    full = sessionCookie(await post("/auth/verify/backup", { code: backup }, pending));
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
  inspectLocks = true;
  const user = await db.query.user.findFirst({ where: eq(schema.user.email, email) });
  if (!user) throw new Error("Missing staff user");
  const owner = eq(schema.twoFactor.userId, user.id);
  await db.update(schema.twoFactor).set({ failedVerificationCount: 9 }).where(owner);
  expect((await post("/auth/verify/phone", { id: challenge, code: "000000" }, next)).status).toBe(
    401,
  );
  expect((await post("/auth/phone/start", {}, other)).status).toBe(403);
  expect((await post("/auth/verify/phone", { id: challenge, code: "123456" }, next)).status).toBe(
    403,
  );
  await db
    .update(schema.twoFactor)
    .set({ lockedUntil: null, failedVerificationCount: 0 })
    .where(owner);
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
  const full = sessionCookie(
    await post(
      "/auth/verify/backup",
      { code: z.string().parse(initial.backupCodes[0]) },
      await open(password),
    ),
  );
  const pending = await open(password);
  const oldCode = await serverCode(initial.totpURI);
  const wrong = (Number(oldCode) + 1).toString().padStart(6, "0").slice(-6);
  expect((await post("/auth/change/totp", { oldCode: wrong }, full)).status).toBe(401);
  const response = await post("/auth/change/totp", { oldCode }, full);
  expect(response.status).toBe(200);
  const kit = z.object({ totpURI: z.string() }).parse(await response.json());
  expect((await protectedRoute(full)).status).toBe(200);
  const other = sessionCookie(
    await post(
      "/auth/verify/backup",
      { code: z.string().parse(initial.backupCodes[1]) },
      await open(password),
    ),
  );
  const confirmed = await post(
    "/auth/change/totp/confirm",
    { code: await serverCode(kit.totpURI) },
    full,
  );
  expect(confirmed.status).toBe(200);
  expect((await protectedRoute(sessionCookie(confirmed))).status).toBe(200);
  for (const cookie of [full, other, pending])
    expect((await protectedRoute(cookie)).status).toBe(401);
});
test("an expired phone enrollment tells its own session to request a new code", async () => {
  const userEmail = randomUUID() + "@example.test";
  const kit = await staffAuth(db, origin, secret, async () => false).seed(userEmail, password);
  const pending = sessionCookie(await post("/auth/login", { email: userEmail, password }));
  const full = sessionCookie(
    await post("/auth/verify/backup", { code: z.string().parse(kit.backupCodes[0]) }, pending),
  );
  const data = { phone, channel: "sms" };
  const id = await challengeId(await post("/auth/enroll/phone", data, full));
  await db
    .update(schema.challenge)
    .set({ expiresAt: new Date(0) })
    .where(eq(schema.challenge.id, id));
  const oldCode = await serverCode(kit.totpURI);
  const confirm = await post(
    "/auth/enroll/phone/confirm",
    { ...data, id, code: "123456", oldCode },
    full,
  );
  expect(confirm.status).toBe(401);
  expect(await confirm.json()).toEqual({ error: "expired" });
  expect(checks).toBe(0);
  const user = await db.query.user.findFirst({ where: eq(schema.user.email, userEmail) });
  if (!user) throw new Error("Missing staff user");
  const factors = await db
    .select()
    .from(schema.phoneFactor)
    .where(eq(schema.phoneFactor.userId, user.id));
  expect(factors).toEqual([]);
});
test("changing a password requires the current password", async () => {
  const full = sessionCookie(await post("/auth/verify/backup", { code: backup }, await login()));
  const body = { oldCode: await otp.totp(), password: randomBytes(24).toString("hex") };
  expect((await post("/auth/change/password", body, full)).status).toBe(422);
  expect(
    (await post("/auth/change/password", { ...body, currentPassword: "incorrect" }, full)).status,
  ).toBe(401);
  expect(
    (await post("/auth/change/password", { ...body, currentPassword: password }, full)).status,
  ).toBe(200);
  expect((await protectedRoute(full)).status).toBe(401);
  expect((await post("/auth/login", { email, password: body.password })).status).toBe(200);
});
test("a locked account cannot change its password even with valid factors", async () => {
  const full = sessionCookie(await post("/auth/verify/backup", { code: backup }, await login()));
  const user = await db.query.user.findFirst({ where: eq(schema.user.email, email) });
  if (!user) throw new Error("Missing staff user");
  await db
    .update(schema.twoFactor)
    .set({ lockedUntil: new Date(Date.now() + 60000) })
    .where(eq(schema.twoFactor.userId, user.id));
  const body = {
    oldCode: await otp.totp(),
    currentPassword: password,
    password: randomBytes(24).toString("hex"),
  };
  const res = await post("/auth/change/password", body, full);
  expect(res.status).toBe(401);
  expect(await res.json()).toEqual({ error: "invalid_factor" });
  expect((await protectedRoute(full)).status).toBe(200);
  expect((await post("/auth/login", { email, password: body.password })).status).toBe(401);
  expect((await post("/auth/login", { email, password })).status).toBe(200);
});
test("logout revokes only the current session and clears its cookie", async () => {
  const signIn = async () =>
    sessionCookie(await post("/auth/verify/totp", { code: await otp.totp() }, await login()));
  const current = sessionCookie(await post("/auth/verify/backup", { code: backup }, await login()));
  const other = await signIn();
  const res = await post("/auth/logout", {}, current);
  expect(res.status).toBe(204);
  expect(res.headers.get("set-cookie")).toMatch(/^__Host-sparekey=;.*Max-Age=0/);
  expect((await protectedRoute(current)).status).toBe(401);
  expect((await post("/auth/logout", {}, current)).status).toBe(401);
  expect((await protectedRoute(other)).status).toBe(200);
});
test("a TOTP step authorizes one operation across sessions", async () => {
  const sessions = await Promise.all([login(), login()]);
  const code = await otp.totp();
  const results = await Promise.all(sessions.map((s) => post("/auth/verify/totp", { code }, s)));
  expect(results.map((r) => r.status).toSorted()).toEqual([200, 401]);
  const full = results.find((r) => r.ok);
  if (!full) throw new Error("Expected one full session");
  expect((await post("/auth/change/totp", { oldCode: code }, sessionCookie(full))).status).toBe(
    401,
  );
});
test("account login allowance is shared across edge addresses", async () => {
  for (let i = 0; i < 10; i++)
    expect((await post("/auth/login", { email, password: "incorrect" })).status).toBe(401);
  expect(
    (await post("/auth/login", { email, password }, "", "a", { "x-edge-client": "192.0.2.7" }))
      .status,
  ).toBe(429);
});
test("failed send keeps spend and permits a new challenge", async () => {
  failStart = true;
  expect((await start()).status).toBe(500);
  failStart = false;
  expect((await start()).status).toBe(200);
  expect(calls).toBe(2);
  expect(
    (await db.query.spend.findFirst({ where: eq(schema.spend.bucket, "global") }))?.count,
  ).toBe(2);
});
for (const bucket of ["account", "destination", "global"] as const) {
  test("SMS cap for " + bucket, async () => {
    limits[bucket] = 1;
    await challengeId(await start());
    expect((await start()).status).toBe(429);
    expect(calls).toBe(1);
  });
}
const send = (ip: string) => post("/guest/step-up/start", {}, "", "a", { "x-edge-client": ip });
test("distinct trusted edge addresses get independent IP quotas", async () => {
  limits.ip = 1;

  await challengeId(await send("192.0.2.1"));
  phone = "+4915123456788";
  expect((await send("192.0.2.2")).status).toBe(200);
});

test("IP login allowance covers separate accounts and renews after expiry", async () => {
  await login();
  await db.update(schema.loginQuota).set({ count: 50 });
  expect(
    (await post("/auth/login", { email: randomUUID() + "@example.test", password })).status,
  ).toBe(429);
  await db.update(schema.loginQuota).set({ expiresAt: new Date(0) });
  expect((await post("/auth/login", { email, password })).status).toBe(200);
});
test("a throttled request completes while password hashes are inaccessible", async () => {
  await login();
  await db.update(schema.loginQuota).set({ count: 50 });
  await db.transaction(async (tx) => {
    await tx.execute(sql`lock table staff_account in access exclusive mode`);
    const response = await fetch(new URL("/auth/login", server.url), {
      method: "POST",
      headers: { Origin: origin, "Content-Type": "application/json" },
      body: JSON.stringify({ email, password }),
      signal: AbortSignal.timeout(2000),
    });
    expect(response.status).toBe(429);
  });
});
test("wide events identify staff and name factor failures, throttles and provider errors", async () => {
  const log = spyOn(console, "info");
  try {
    const full = sessionCookie(await post("/auth/verify/backup", { code: backup }, await login()));
    const { userId } = z
      .object({ userId: z.uuid() })
      .parse(await (await protectedRoute(full)).json());
    await post(
      "/auth/change/password",
      { oldCode: await otp.totp(), password, currentPassword: "incorrect" },
      full,
    );
    await db.update(schema.loginQuota).set({ count: 50 });
    await post("/auth/login", { email, password });
    failStart = true;
    await start();
    const events = log.mock.calls.map(([line]) => JSON.parse(z.string().parse(line)));
    expect(events).toContainEqual(
      expect.objectContaining({ event: "auth.mfa_failed", userId, status: 401 }),
    );
    expect(events).toContainEqual(
      expect.objectContaining({ event: "auth.login_rate_limited", status: 429 }),
    );
    expect(events).toContainEqual(expect.objectContaining({ error_name: "Error", status: 500 }));
  } finally {
    log.mockRestore();
  }
});

// SAFETY: Bun provides the options overload, which the DOM WebSocket type hides.
const BunWebSocket = WebSocket as typeof WebSocket &
  (new (url: URL, options: Bun.WebSocketOptions) => WebSocket);
const voiceProtocol = "sparekey.voice.v1";
const guestProtocols = [voiceProtocol, "reservation.a"];

function voiceUpgrade(
  mode: string,
  headers?: HeadersInit,
  requestOrigin: string | null = voice.origin,
) {
  const requestHeaders = new Headers({
    Connection: "Upgrade",
    Upgrade: "websocket",
    "Sec-WebSocket-Version": "13",
    "Sec-WebSocket-Key": randomBytes(16).toString("base64"),
  });
  if (requestOrigin !== null) requestHeaders.set("Origin", requestOrigin);
  new Headers(headers).forEach((value, name) => requestHeaders.set(name, value));
  return fetch(new URL("/api/voice/" + mode, server.url), { headers: requestHeaders });
}

async function connectVoice(mode: "stt" | "tts", protocols: string[], cookie?: string) {
  const url = new URL("/api/voice/" + mode, server.url);
  url.protocol = "ws:";
  const headers = new Headers({ Origin: cookie ? origin : voice.origin });
  if (cookie) headers.set("Cookie", cookie);
  const socket = new BunWebSocket(url, { protocols, headers: Object.fromEntries(headers) });
  const opened = Promise.withResolvers<void>();
  const closed = Promise.withResolvers<CloseEvent>();
  socket.addEventListener("open", () => opened.resolve(), { once: true });
  socket.addEventListener("error", () => opened.reject(new Error("Voice upgrade failed")), {
    once: true,
  });
  socket.addEventListener("close", (event) => closed.resolve(event), { once: true });
  await opened.promise;
  const wire = voice.wires.at(-1);
  if (!wire) throw new Error("Missing fake upstream");
  return { socket, closed: closed.promise, wire };
}

async function receiveVoice(socket: WebSocket, produce: () => void) {
  const result = Promise.withResolvers<string>();
  socket.addEventListener("message", (event) => result.resolve(z.string().parse(event.data)), {
    once: true,
  });
  produce();
  return JSON.parse(await result.promise);
}

const ready = { type: "ready", sample_rate: 16000, frame_size: 1280 };

async function waitForVoice(condition: () => boolean) {
  const deadline = performance.now() + 500;
  while (!condition() && performance.now() < deadline) await Bun.sleep(5);
  expect(condition()).toBe(true);
}

test("voice keeps a slow client connected while audio fits in the send buffer", async () => {
  const handlers = voiceServer(app);
  const opened = Promise.withResolvers<() => number>();
  using slowServer = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    ...handlers,
    websocket: {
      ...handlers.websocket,
      open(socket) {
        handlers.websocket.open?.(socket);
        opened.resolve(() => socket.getBufferedAmount());
      },
    },
  });
  const upgraded = Promise.withResolvers<Duplex>();
  const request = get(new URL("/api/voice/tts", slowServer.url), {
    headers: {
      Origin: voice.origin,
      Connection: "Upgrade",
      Upgrade: "websocket",
      "Sec-WebSocket-Version": "13",
      "Sec-WebSocket-Key": randomBytes(16).toString("base64"),
      "Sec-WebSocket-Protocol": guestProtocols.join(", "),
    },
  });
  request.once("upgrade", (_response, socket) => {
    socket.pause();
    upgraded.resolve(socket);
  });
  request.once("error", upgraded.reject);
  request.once("response", (response) => {
    response.resume();
    upgraded.reject(new Error(`Voice upgrade returned ${response.statusCode}`));
  });
  const socket = await upgraded.promise;
  try {
    const bufferedAmount = await opened.promise;
    const wire = voice.wires.at(-1);
    if (!wire) throw new Error("Missing fake upstream");
    wire.hooks.opened();
    wire.hooks.message(JSON.stringify({ ...ready, sample_rate: 24000 }));
    const audio = JSON.stringify({
      type: "audio",
      audio: "AAAA".repeat(3000),
      start_s: 0,
      stop_s: 0.08,
    });
    for (let sent = 0; sent < 1024 && !wire.terminated && bufferedAmount() === 0; sent++) {
      wire.hooks.message(audio);
    }
    expect(bufferedAmount()).toBeGreaterThan(0);
    expect(wire.terminated).toBe(false);
    for (let sent = 0; sent < 1024 && !wire.terminated; sent++) {
      wire.hooks.message(audio);
    }
    expect(wire.terminated).toBe(true);
  } finally {
    socket.destroy();
  }
});

test("voice rejects unauthenticated guests, pending staff and unsupported protocols", async () => {
  const pending = await login();
  const before = voice.wires.length;
  expect((await voiceUpgrade("stt")).status).toBe(401);
  expect((await voiceUpgrade("tts", { Cookie: pending }, origin)).status).toBe(401);
  expect(
    (
      await voiceUpgrade("stt", {
        "Sec-WebSocket-Protocol": "unsupported",
      })
    ).status,
  ).toBe(400);
  expect((await voiceUpgrade("invalid")).status).toBe(404);
  expect(voice.wires.length).toBe(before);
});

test("staff voice rejects foreign and omitted origins even with a full session", async () => {
  const verified = await post("/auth/verify/totp", { code: await otp.totp() }, await login());
  const headers = { Cookie: sessionCookie(verified) };
  const before = voice.wires.length;
  expect((await voiceUpgrade("stt", headers, "https://foreign.example")).status).toBe(403);
  expect((await voiceUpgrade("stt", headers, null)).status).toBe(403);
  expect((await voiceUpgrade("stt", headers, voice.origin)).status).toBe(403);
  expect(voice.wires.length).toBe(before);
});

test("voice rejects an invalid reservation token even with a full staff session", async () => {
  const verified = await post("/auth/verify/totp", { code: await otp.totp() }, await login());
  const before = voice.wires.length;
  const response = await voiceUpgrade(
    "stt",
    {
      Cookie: sessionCookie(verified),
      "Sec-WebSocket-Protocol": voiceProtocol + ", reservation.invalid",
    },
    origin,
  );
  expect(response.status).toBe(401);
  expect(voice.wires.length).toBe(before);
});

test("voice logs the mode and error name for a failed upgrade", async () => {
  const log = spyOn(console, "info");
  failGuestResolve = true;
  try {
    const response = await voiceUpgrade("tts", {
      "Sec-WebSocket-Protocol": guestProtocols.join(", "),
    });
    expect(response.status).toBe(500);
    expect(log.mock.calls).toHaveLength(1);
    expect(JSON.parse(z.string().parse(log.mock.calls[0]?.[0]))).toEqual({
      event: "voice.upgrade_rejected",
      route: "/api/voice/:mode",
      mode: "tts",
      status: 500,
      error_name: "Error",
      duration_ms: expect.any(Number),
    });
  } finally {
    failGuestResolve = false;
    log.mockRestore();
  }
});

test("guest voice streams audio and transcript and reserves one slot across modes and tokens", async () => {
  const { socket, wire, closed } = await connectVoice("stt", guestProtocols);
  expect(socket.protocol).toBe(voiceProtocol);
  const competing = await voiceUpgrade("tts", {
    "Sec-WebSocket-Protocol": voiceProtocol + ", reservation.b",
  });
  expect(competing.status).toBe(429);
  wire.hooks.opened();
  expect(wire.mode).toBe("stt");
  expect(await receiveVoice(socket, () => wire.hooks.message(JSON.stringify(ready)))).toEqual(
    ready,
  );
  const audio = JSON.stringify({ type: "audio", audio: "AAAAAA==" });
  socket.send(audio);
  socket.send(JSON.stringify({ type: "end_of_stream" }));
  await waitForVoice(() => wire.frames.length === 3);
  expect(wire.frames.slice(1)).toEqual([audio, JSON.stringify({ type: "end_of_stream" })]);
  const transcript = { type: "text", text: "The shower is cold.", start_s: 0 };
  expect(await receiveVoice(socket, () => wire.hooks.message(JSON.stringify(transcript)))).toEqual(
    transcript,
  );
  const end = { type: "end_of_stream" };
  expect(await receiveVoice(socket, () => wire.hooks.message(JSON.stringify(end)))).toEqual(end);
  expect(await closed).toMatchObject({ code: 1000, reason: "ok" });
  expect(wire.terminated).toBe(true);

  const next = await connectVoice("tts", guestProtocols);
  next.socket.close(1000, "client_done");
  await next.closed;
  await waitForVoice(() => next.wire.terminated);
});

test("full staff can synthesize audio and malformed client data closes the session", async () => {
  const verified = await post("/auth/verify/totp", { code: await otp.totp() }, await login());
  const { socket, wire, closed } = await connectVoice("tts", [], sessionCookie(verified));
  wire.hooks.opened();
  await receiveVoice(socket, () =>
    wire.hooks.message(JSON.stringify({ ...ready, sample_rate: 24000 })),
  );
  const text = JSON.stringify({ type: "text", text: "Let me check the heater." });
  socket.send(text);
  await waitForVoice(() => wire.frames[1] === text);
  const audio = { type: "audio", audio: "AAAAAA==", start_s: 0, stop_s: 0.08 };
  expect(await receiveVoice(socket, () => wire.hooks.message(JSON.stringify(audio)))).toEqual(
    audio,
  );
  socket.send(new Uint8Array([1, 2]));
  expect(await closed).toMatchObject({ code: 1008, reason: "invalid_frame" });
  expect(wire.terminated).toBe(true);
});

test("voice enforces the transport message size limit and returns the slot", async () => {
  const log = spyOn(console, "info");
  try {
    const { socket, wire, closed } = await connectVoice("stt", guestProtocols);
    socket.send("x".repeat(voiceMaxFrameBytes + 1));
    expect((await closed).code).toBe(1009);
    await waitForVoice(() => wire.terminated);
    expect(log.mock.calls).toHaveLength(1);
    expect(JSON.parse(z.string().parse(log.mock.calls[0]?.[0]))).toMatchObject({
      event: "voice.session",
      close_reason: "frame_too_large",
    });
  } finally {
    log.mockRestore();
  }
  const next = await connectVoice("stt", guestProtocols);
  next.socket.close();
  await next.closed;
  await waitForVoice(() => next.wire.terminated);
});

test("voice closes expired sessions and sanitizes upstream failures", async () => {
  const expiring = await connectVoice("stt", guestProtocols);
  expiring.wire.hooks.opened();
  await receiveVoice(expiring.socket, () => expiring.wire.hooks.message(JSON.stringify(ready)));
  expect(await expiring.closed).toMatchObject({ code: 1008, reason: "expired" });
  expect(expiring.wire.terminated).toBe(true);

  const log = spyOn(console, "info");
  try {
    const failing = await connectVoice("stt", guestProtocols);
    failing.wire.hooks.message(JSON.stringify({ type: "error", message: "provider detail" }));
    expect(await failing.closed).toMatchObject({ code: 1011, reason: "upstream_failure" });
    expect(failing.wire.terminated).toBe(true);
    expect(log.mock.calls).toHaveLength(1);
    expect(JSON.parse(z.string().parse(log.mock.calls[0]?.[0]))).toEqual({
      event: "voice.session",
      route: "/api/voice/:mode",
      mode: "stt",
      user_id_hash: expect.stringMatching(/^[a-f0-9]{64}$/u),
      duration_ms: expect.any(Number),
      close_reason: "upstream_failure",
    });
  } finally {
    log.mockRestore();
  }
});

test("mock WhatsApp 2FA routes return 404 when STAFF_2FA_MOCK_CODE is unset", async () => {
  const pending = await login();
  expect((await post("/auth/verify/whatsapp/start", {}, pending)).status).toBe(404);
  expect((await post("/auth/verify/whatsapp", { code: "123456" }, pending)).status).toBe(404);
});

test("mock WhatsApp 2FA verifies with the configured code, counts failures, and rejects replay", async () => {
  const mockCode = "654321";
  const mockApp = createApp({
    origin,
    db,
    secret,
    edgeHeader: "x-edge-client",
    countries: ["DE"],
    limits,
    screen: async () => false,
    staff2faMockCode: mockCode,
    provider: {
      start: async () => randomUUID(),
      check: async () => false,
      cancel: async () => true,
    },
    guest: {
      resolve: async () => null,
      keyBox: async () => null,
      unitKeyBox: async () => null,
    },
  });
  const call = (path: string, body?: Record<string, string>, cookie = "") => {
    const headers = new Headers({ Origin: origin, "x-edge-client": "192.0.2.1" });
    if (cookie) headers.set("Cookie", cookie);
    const init: RequestInit = { method: body === undefined ? "GET" : "POST", headers };
    if (body !== undefined) {
      headers.set("Content-Type", "application/json");
      init.body = JSON.stringify(body);
    }
    return mockApp.request(path, init);
  };

  const loginRes = await call("/auth/login", { email, password });
  expect(loginRes.status).toBe(200);
  const loginBody = z
    .object({ state: z.string(), methods: z.array(z.string()) })
    .parse(await loginRes.json());
  expect(loginBody.state).toBe("mfa_pending");
  expect(loginBody.methods).toContain("whatsapp");
  const pending = sessionCookie(loginRes);

  const sessionRes = await call("/auth/session", undefined, pending);
  expect(sessionRes.status).toBe(200);
  const sessionBody = z
    .object({ state: z.string(), methods: z.array(z.string()) })
    .parse(await sessionRes.json());
  expect(sessionBody.methods).toContain("whatsapp");

  const startRes = await call("/auth/verify/whatsapp/start", {}, pending);
  expect(startRes.status).toBe(200);
  expect(await startRes.json()).toEqual({
    sent: true,
    channel: "whatsapp",
    to: "+49 ••• ••12",
  });

  const log = spyOn(console, "info");
  try {
    const wrong = await call("/auth/verify/whatsapp", { code: "000000" }, pending);
    expect(wrong.status).toBe(401);
    const events = log.mock.calls.map((c) => JSON.parse(z.string().parse(c[0])));
    expect(events.some((e) => e.event === "auth.mfa_failed")).toBe(true);
  } finally {
    log.mockRestore();
  }

  const u = await db.query.user.findFirst({ where: eq(schema.user.email, email) });
  const f = u && (await db.query.twoFactor.findFirst({ where: eq(schema.twoFactor.userId, u.id) }));
  expect(f?.failedVerificationCount).toBe(1);

  const ok = await call("/auth/verify/whatsapp", { code: mockCode }, pending);
  expect(ok.status).toBe(200);
  expect(await ok.json()).toEqual({ state: "full" });
  const full = sessionCookie(ok);

  // Replay with the upgraded full session must return 403.
  const replay = await call("/auth/verify/whatsapp", { code: mockCode }, full);
  expect(replay.status).toBe(403);
});
