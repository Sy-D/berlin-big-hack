import { afterAll, beforeAll, beforeEach, expect, spyOn, test } from "bun:test";
import { randomBytes, randomUUID } from "node:crypto";
import { base32 } from "@better-auth/utils/base32";
import { createOTP } from "@better-auth/utils/otp";
import { connect, eq, schema } from "@spare-key/db";
import { migrateAuth } from "@spare-key/db/migrate";
import { z } from "zod";
import { createApp } from "./app";
import { reservationAccess } from "./reservations";
import { seedDemo } from "./seed-demo";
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
let phoneSuffix = 10;
// Distinct German mobile numbers keep the one-active-request-per-number rule out of the way.
const phonePair = () => ({
  a: "+491512345" + String(phoneSuffix++).padStart(4, "0"),
  b: "+491512345" + String(phoneSuffix++).padStart(4, "0"),
});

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

test("the guest picks the channel but the code always goes to the booked phone", async () => {
  const phones = phonePair();
  const { a, b } = await seedDemo(db, phones);
  const chosen = await request("/guest/step-up/start", {
    token: a.token,
    data: { channel: "whatsapp" },
  });
  expect(chosen.status).toBe(200);
  const { id } = z.object({ id: z.uuid() }).parse(await chosen.json());
  expect(sent.at(-1)).toEqual({ id: expect.any(String), phone: phones.a, channel: "whatsapp" });
  const booked = await request("/guest/step-up/start", { token: b.token, data: {} });
  expect(booked.status).toBe(200);
  expect(sent.at(-1)).toMatchObject({ phone: phones.b, channel: "whatsapp" });
  const wrong = await request("/guest/verify/key-box", {
    token: a.token,
    data: { id, code: "000000" },
  });
  expect(wrong.status).toBe(401);
  expect(await wrong.json()).toEqual({ error: "invalid_factor", attemptsLeft: 2 });
  const right = await request("/guest/verify/key-box", {
    token: a.token,
    data: { id, code: verifyCode },
  });
  expect(right.status).toBe(200);
  expect(await right.json()).toEqual({ keyBoxCode: demoBox });
});

test("the third wrong guest code reports no attempts left and closes the request", async () => {
  const { a } = await seedDemo(db, phonePair());
  const started = await request("/guest/step-up/start", { token: a.token, data: {} });
  const { id } = z.object({ id: z.uuid() }).parse(await started.json());
  const attempt = (code: string) =>
    request("/guest/verify/key-box", { token: a.token, data: { id, code } });
  const left = [];
  for (let i = 0; i < 3; i++)
    left.push(
      z.object({ attemptsLeft: z.number() }).parse(await (await attempt("000000")).json())
        .attemptsLeft,
    );
  expect(left).toEqual([2, 1, 0]);
  const closed = await attempt(verifyCode);
  expect(closed.status).toBe(401);
  expect(await closed.json()).toEqual({ error: "invalid_factor" });
});

test("a channel outside the enum or a guest-supplied phone never reaches the provider", async () => {
  const { a } = await seedDemo(db, phonePair());
  const count = sent.length;
  for (const data of [{ channel: "voice" }, { channel: "sms", phone: "+4915199999999" }]) {
    expect((await request("/guest/step-up/start", { token: a.token, data })).status).toBe(422);
  }
  expect(sent.length).toBe(count);
});

test("the masked phone never contains the booked digits", async () => {
  const phones = phonePair();
  const { a, b } = await seedDemo(db, phones);
  const hint = z.strictObject({ phoneHint: z.string(), channel: z.enum(["sms", "whatsapp"]) });
  const first = hint.parse(await (await request("/guest/step-up", { token: a.token })).json());
  expect(first).toEqual({ phoneHint: "+49 •••• " + phones.a.slice(-3), channel: "sms" });
  const second = hint.parse(await (await request("/guest/step-up", { token: b.token })).json());
  expect(second.channel).toBe("whatsapp");
  for (const [{ phoneHint }, phone] of [
    [first, phones.a],
    [second, phones.b],
  ] as const) {
    const national = phone.slice(3);
    expect(phoneHint).not.toContain(phone);
    expect(phoneHint).not.toContain(national);
    expect(phoneHint.replace(/\D/g, "")).toBe("49" + phone.slice(-3));
  }
  expect((await request("/guest/step-up")).status).toBe(401);
});

test("an expired guest token gets neither the phone hint nor a code", async () => {
  const { a } = await seedDemo(db, phonePair());
  await db
    .update(schema.reservations)
    .set({ guestTokenExpiresAt: new Date(Date.now() - 1000) })
    .where(eq(schema.reservations.id, a.id));
  const count = sent.length;
  expect((await request("/guest/step-up", { token: a.token })).status).toBe(401);
  expect((await request("/guest/step-up/start", { token: a.token, data: {} })).status).toBe(401);
  expect(sent.length).toBe(count);
});

async function assignedTicket(assignee: { userId: string; cookie: string }) {
  const { a, b, buildingId } = await seedDemo(db, phonePair());
  const report = await request("/api/guest/cases", {
    token: a.token,
    data: { message: "No hot water" },
  });
  expect(report.status).toBe(201);
  const ticket = await db.query.tickets.findFirst({
    where: eq(schema.tickets.buildingId, buildingId),
  });
  if (!ticket) throw new Error("Expected a ticket for the report");
  const assignment = await request("/api/ops/tickets/" + ticket.id + "/assignment", {
    cookie: assignee.cookie,
    data: { assigneeId: assignee.userId },
  });
  expect(assignment.status).toBe(200);
  const unitOf = async (id: string) =>
    z
      .uuid()
      .parse(
        (await db.query.reservations.findFirst({ where: eq(schema.reservations.id, id) }))?.unitId,
      );
  return {
    path: "/api/tech/tickets/" + ticket.id + "/key-box",
    ticketId: ticket.id,
    unitId: await unitOf(a.id),
    otherUnitId: await unitOf(b.id),
  };
}

test("the assigned technician releases the key-box code with a fresh TOTP and the log omits it", async () => {
  const tech = await enrolled();
  const job = await assignedTicket(tech);
  const log = spyOn(console, "info");
  try {
    const released = await request(job.path, {
      cookie: tech.cookie,
      data: { unitId: job.unitId, code: await tech.otp.totp() },
    });
    expect(released.status).toBe(200);
    expect(await released.json()).toEqual({ keyBoxCode: demoBox, expiresInSeconds: 60 });
    const lines = log.mock.calls.map(([line]) => z.string().parse(line));
    for (const line of lines) expect(line).not.toContain(demoBox);
    const events = lines.map((line) => z.record(z.string(), z.unknown()).parse(JSON.parse(line)));
    const release = events.find(({ event }) => event === "keybox.released");
    expect(release).toEqual({
      event: "keybox.released",
      userId: tech.userId,
      ticket_id: job.ticketId,
      route: "/api/tech/tickets/:id/key-box",
      status: 200,
      duration_ms: expect.any(Number),
    });
  } finally {
    log.mockRestore();
  }
});

test("a TOTP step spent on sign-in or a release cannot release the key box again", async () => {
  const tech = await enrolled();
  const job = await assignedTicket(tech);
  const pending = (await login(tech.email)).cookie;
  const spent = await tech.otp.totp();
  expect(
    (await request("/auth/verify/totp", { cookie: pending, data: { code: spent } })).status,
  ).toBe(200);
  const release = (code: string) =>
    request(job.path, { cookie: tech.cookie, data: { unitId: job.unitId, code } });
  const log = spyOn(console, "info");
  try {
    const replayed = await release(spent);
    expect(replayed.status).toBe(401);
    const events = log.mock.calls.map(([line]) =>
      z.record(z.string(), z.unknown()).parse(JSON.parse(z.string().parse(line))),
    );
    expect(events).toContainEqual(
      expect.objectContaining({ event: "auth.mfa_failed", ticket_id: job.ticketId, status: 401 }),
    );
  } finally {
    log.mockRestore();
  }
  const fresh = await tech.otp.hotp(step() + 1);
  expect((await release(fresh)).status).toBe(200);
  expect((await release(fresh)).status).toBe(401);
});

test("one TOTP step sent from two sessions at once releases the key box once", async () => {
  const tech = await enrolled();
  const job = await assignedTicket(tech);
  const data = { unitId: job.unitId, code: await tech.otp.totp() };
  const cookies = [tech.cookie, await tech.full()];
  const statuses = await Promise.all(
    cookies.map(async (cookie) => (await request(job.path, { cookie, data })).status),
  );
  expect(statuses.toSorted()).toEqual([200, 401]);
});

test("only the assignee with a full session can release, and only for a unit on the ticket", async () => {
  const tech = await enrolled();
  const job = await assignedTicket(tech);
  const stranger = await enrolled();
  const data = { unitId: job.unitId, code: await stranger.otp.totp() };
  expect((await request(job.path, { cookie: stranger.cookie, data })).status).toBe(403);
  // The refused request did not spend the stranger's TOTP step.
  const strangerPending = (await login(stranger.email)).cookie;
  expect(
    (await request("/auth/verify/totp", { cookie: strangerPending, data: { code: data.code } }))
      .status,
  ).toBe(200);
  const techPending = (await login(tech.email)).cookie;
  const code = await tech.otp.totp();
  expect(
    (await request(job.path, { cookie: techPending, data: { unitId: job.unitId, code } })).status,
  ).toBe(403);
  expect(
    (await request(job.path, { cookie: tech.cookie, data: { unitId: job.otherUnitId, code } }))
      .status,
  ).toBe(404);
  expect((await request(job.path, { data: { unitId: job.unitId, code } })).status).toBe(401);
});

test("a unit without a key box is refused without spending the TOTP step", async () => {
  const tech = await enrolled();
  const job = await assignedTicket(tech);
  const unit = eq(schema.units.id, job.unitId);
  const data = { unitId: job.unitId, code: await tech.otp.totp() };
  await db.update(schema.units).set({ seed: null }).where(unit);
  expect((await request(job.path, { cookie: tech.cookie, data })).status).toBe(404);
  await db.update(schema.units).set({ seed: "demo" }).where(unit);
  const released = await request(job.path, { cookie: tech.cookie, data });
  expect(released.status).toBe(200);
  expect(await released.json()).toEqual({ keyBoxCode: demoBox, expiresInSeconds: 60 });
});

const beacon = (route: string) =>
  request("/api/vitals", { data: { name: "LCP", value: 1200, route, release: "local" } });
test("vitals accept the planned route templates and reject concrete paths", async () => {
  for (const route of ["/ops", "/sign-in", "/g/$token", "/tech", "/tech/$ticketId"])
    expect((await beacon(route)).status).toBe(204);
  for (const route of ["/g/" + randomBytes(32).toString("base64url"), "/tech/" + randomUUID()])
    expect((await beacon(route)).status).toBe(422);
});
