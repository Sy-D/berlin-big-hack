import { afterAll, beforeAll, expect, test } from "bun:test";
import { get } from "node:http";
import { randomBytes, randomUUID } from "node:crypto";
import { base32 } from "@better-auth/utils/base32";
import { createOTP } from "@better-auth/utils/otp";
import { connect, eq, schema } from "@spare-key/db";
import { migrateAuth } from "@spare-key/db/migrate";
import { caseEventSchema, type CaseEvent } from "@spare-key/integrations";
import { fakeVoiceAdapter } from "@spare-key/integrations/testing";
import { z } from "zod";
import { createApp } from "./app";
import { runCaseTimers } from "./case-timer";
import { reservationAccess } from "./reservations";
import { seedDemo } from "./seed-demo";
import { staffAuth } from "./staff";
import { voiceServer } from "./voice";

const url = z.url().parse(process.env.AUTH_TEST_DATABASE_URL);
if (!new URL(url).pathname.endsWith("_test"))
  throw new Error("Case tests require a dedicated test database");
const db = connect(url);
const origin = "https://cases.example.test";
const secret = randomBytes(48).toString("hex");
const phones = { a: "+4915123456789", b: "+4915123456790" };
const analytics: CaseEvent[] = [];
const demoBox = String(100000 + Math.floor(Math.random() * 900000));
const sent: { id: string; phone: string }[] = [];
const verifyCode = "123456";
const voice = fakeVoiceAdapter({ origins: [origin] });
const app = createApp({
  voice: voice.adapter,
  db,
  origin,
  secret,
  edgeHeader: "x-edge-client",
  guest: reservationAccess(db, demoBox),
  limits: { account: 5, destination: 5, ip: 20, global: 100 },
  countries: ["DE"],
  screen: async () => false,
  provider: {
    async start(phone) {
      const id = randomUUID();
      sent.push({ id, phone });
      return id;
    },
    async check(id, code) {
      return sent.some((send) => send.id === id) && code === verifyCode;
    },
    async cancel() {
      return false;
    },
  },
  caseEventWriter: {
    enqueue(event) {
      analytics.push(caseEventSchema.parse(event));
      if (event.event_type === "case_opened") throw new Error("Simulated analytics outage");
      return true;
    },
    async close() {},
  },
});
const server = Bun.serve({ hostname: "127.0.0.1", port: 0, ...voiceServer(app) });
const projection = z.strictObject({
  id: z.uuid(),
  status: z.enum(["open", "awaiting_confirmation", "confirmed"]),
  seed: z.literal("demo"),
  updates: z.array(z.strictObject({ text: z.string(), at: z.iso.datetime() })),
});
const card = z.object({
  id: z.uuid(),
  buildingId: z.uuid(),
  scope: z.enum(["reservation", "unit", "multi_unit"]),
  status: z.string(),
  ownerTeam: z.string(),
  waitingOn: z.string(),
  priority: z.string(),
  cases: z.array(z.object({ caseId: z.uuid(), unitLabel: z.string() })),
});
const approvalCard = z.object({
  id: z.uuid(),
  caseId: z.uuid(),
  ticketId: z.uuid().nullable(),
  kind: z.string(),
  because: z.string(),
});
const board = z.object({
  groups: z.object({
    operations: z.array(card),
    technician: z.array(card),
    guest: z.array(card),
    closed: z.array(card),
  }),
  approvals: z.array(approvalCard),
});
let session: string;
let userId: string;

function request(
  path: string,
  {
    token,
    cookie,
    data,
    signal,
  }: {
    token?: string;
    cookie?: string;
    data?: z.core.util.JSONType;
    signal?: AbortSignal;
  } = {},
) {
  const headers = new Headers({ Origin: origin });
  if (token) headers.set("Authorization", "Bearer " + token);
  if (cookie) headers.set("Cookie", cookie);
  if (data !== undefined) headers.set("Content-Type", "application/json");
  return fetch(new URL(path, server.url), {
    headers,
    method: data === undefined ? "GET" : "POST",
    body: data === undefined ? null : JSON.stringify(data),
    signal: signal ?? null,
  });
}
function cookieFrom(response: Response) {
  return z.string().min(1).parse(response.headers.get("Set-Cookie")?.split(";")[0]);
}

beforeAll(async () => {
  await migrateAuth(db);
  const auth = staffAuth(db, origin, secret, async () => false);
  const email = randomUUID() + "@example.test";
  const password = randomBytes(24).toString("hex");
  const { totpURI } = await auth.seed(email, password);
  const otp = createOTP(
    base32.decode(z.string().parse(new URL(totpURI).searchParams.get("secret"))),
  );
  const response = await request("/auth/login", { data: { email, password } });
  const pending = cookieFrom(response);
  expect((await request("/api/ops/stream", { cookie: pending })).status).toBe(403);
  const mfa = await request("/auth/verify/totp", {
    cookie: pending,
    data: { code: await otp.totp() },
  });
  session = cookieFrom(mfa);
  const protectedResponse = await request("/auth/protected", { cookie: session });
  userId = z.object({ userId: z.string() }).parse(await protectedResponse.json()).userId;
});
afterAll(async () => {
  await server.stop(true);
  await db.$client.end();
});

async function snapshot() {
  const response = await request("/api/ops/board", { cookie: session });
  expect(response.status).toBe(200);
  return board.parse(await response.json());
}
async function open(token: string, message: string) {
  const response = await request("/api/guest/cases", { token, data: { message } });
  expect(response.status).toBe(201);
  return projection.parse(await response.json());
}
async function tracker(token: string, id: string) {
  const response = await request("/api/guest/cases/" + id, { token });
  expect(response.status).toBe(200);
  return projection.parse(await response.json());
}

async function waitForWidening(reader: ReadableStreamDefaultReader<Uint8Array>, id: string) {
  const decoder = new TextDecoder();
  let data = "";
  while (true) {
    const chunk = await reader.read();
    if (chunk.done) throw new Error("Stream ended before scope widening");
    data += decoder.decode(chunk.value, { stream: true });
    const frames = data.split("\n\n");
    data = frames.pop() ?? "";
    const event = frames.find(
      (frame) => frame.includes("event: scope_widened") && frame.includes(id),
    );
    if (event) return frames;
  }
}

test("two reservations share one widened ticket and confirm independently", async () => {
  const { a, b, buildingId } = await seedDemo(db, phones);
  const alpha = await open(a.token, "No hot water");
  const afterAlpha = await snapshot();
  const unitTicket = card.parse(
    afterAlpha.groups.operations.find((job) => job.buildingId === buildingId),
  );
  expect(unitTicket.scope).toBe("unit");
  expect(unitTicket.cases).toEqual([{ caseId: alpha.id, unitLabel: "4" }]);
  const beta = await open(b.token, "The shower is cold");
  const afterBeta = await snapshot();
  const proposal = approvalCard.parse(afterBeta.approvals.find(({ caseId }) => caseId === beta.id));
  expect(proposal.ticketId).toBe(unitTicket.id);
  expect(proposal.because).toContain("Two units");
  expect(afterBeta.groups.operations.filter((job) => job.buildingId === buildingId)).toHaveLength(
    1,
  );

  const unauthorized = await request("/api/guest/cases/" + alpha.id, { token: b.token });
  expect(unauthorized.status).toBe(403);
  const unauthorizedMutation = await request("/api/guest/cases/" + alpha.id + "/confirmation", {
    token: b.token,
    data: { fixed: false },
  });
  expect(unauthorizedMutation.status).toBe(403);

  const abort = new AbortController();
  const stream = await request("/api/ops/stream", {
    cookie: session,
    signal: AbortSignal.any([abort.signal, AbortSignal.timeout(6000)]),
  });
  expect(stream.headers.get("content-type")).toContain("text/event-stream");
  const reader = stream.body?.getReader();
  if (!reader) throw new Error("Missing board stream");
  try {
    const result = await request("/api/ops/approvals/" + proposal.id + "/decision", {
      cookie: session,
      data: { decision: "approve" },
    });
    expect(result.status).toBe(200);
    expect(await result.json()).toEqual({ id: proposal.id, status: "approved" });
    const frames = await waitForWidening(reader, unitTicket.id);
    expect(frames.join("\n")).not.toContain(a.token);
  } finally {
    abort.abort();
    await reader.cancel().catch(() => {});
  }

  const afterApproval = await snapshot();
  const [widened, ...other] = afterApproval.groups.operations.filter(
    (job) => job.buildingId === buildingId,
  );
  expect(other).toHaveLength(0);
  expect(widened?.id).toBe(unitTicket.id);
  expect(widened?.scope).toBe("multi_unit");
  expect(widened?.cases).toEqual(
    expect.arrayContaining([
      { caseId: alpha.id, unitLabel: "4" },
      { caseId: beta.id, unitLabel: "7" },
    ]),
  );
  expect((await tracker(a.token, alpha.id)).updates.map(({ text }) => text)).toEqual([
    "We received your report.",
    "The maintenance team has updated its plan and is working on your report.",
  ]);
  expect((await tracker(b.token, beta.id)).updates.map(({ text }) => text)).toEqual([
    "We received your report.",
    "The maintenance team is looking into your report.",
  ]);

  const jobPath = "/api/tech/tickets/" + unitTicket.id + "/report";
  const assignmentPath = "/api/ops/tickets/" + unitTicket.id + "/assignment";
  expect((await request(jobPath, { cookie: session, data: { status: "done" } })).status).toBe(403);
  expect(
    (await request(assignmentPath, { cookie: session, data: { assigneeId: userId } })).status,
  ).toBe(200);
  expect((await snapshot()).groups.technician.find(({ id }) => id === unitTicket.id)).toBeDefined();
  expect((await request(jobPath, { cookie: session, data: { status: "blocked" } })).status).toBe(
    200,
  );
  expect((await snapshot()).groups.operations.find(({ id }) => id === unitTicket.id)?.status).toBe(
    "blocked",
  );
  expect((await request(jobPath, { cookie: session, data: { status: "done" } })).status).toBe(200);
  expect((await snapshot()).groups.guest.find(({ id }) => id === unitTicket.id)?.status).toBe(
    "done",
  );
  expect((await tracker(a.token, alpha.id)).status).toBe("awaiting_confirmation");
  expect((await tracker(b.token, beta.id)).status).toBe("awaiting_confirmation");
  const yes = await request("/api/guest/cases/" + alpha.id + "/confirmation", {
    token: a.token,
    data: { fixed: true },
  });
  const no = await request("/api/guest/cases/" + beta.id + "/confirmation", {
    token: b.token,
    data: { fixed: false },
  });
  expect(projection.parse(await yes.json()).status).toBe("confirmed");
  expect(projection.parse(await no.json()).status).toBe("open");
  expect((await tracker(a.token, alpha.id)).status).toBe("confirmed");
  const reopened = (await snapshot()).groups.operations.find(({ id }) => id === unitTicket.id);
  expect(reopened).toMatchObject({ ownerTeam: "maintenance", scope: "multi_unit", status: "open" });

  const events = await db.query.caseEvents.findMany({
    where: eq(schema.caseEvents.ticketId, unitTicket.id),
  });
  expect(
    events.some(
      ({ because, actorId }) =>
        because === "The technician reported the work complete." && actorId === userId,
    ),
  ).toBe(true);
  expect(events.find(({ kind }) => kind === "case_reopened")).toMatchObject({
    caseId: beta.id,
    causedBy: expect.any(String),
  });
  expect(analytics.filter(({ case_id }) => case_id === alpha.id || case_id === beta.id)).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ case_id: alpha.id, event_type: "case_opened" }),
      expect.objectContaining({
        case_id: beta.id,
        ticket_id: unitTicket.id,
        event_type: "scope_widened",
        scope: "multi_unit",
      }),
      expect.objectContaining({ case_id: beta.id, event_type: "case_reopened" }),
    ]),
  );
}, 12_000);

test("an emergency pages operations and skips the hot-water playbook", async () => {
  const { a, buildingId } = await seedDemo(db, phones);
  const report = await open(a.token, "No hot water and I smell gas near the heater.");
  expect(report.updates.map(({ text }) => text)).toEqual([
    expect.stringContaining("immediate danger"),
  ]);
  const jobs = (await snapshot()).groups.operations.filter((job) => job.buildingId === buildingId);
  expect(jobs).toHaveLength(1);
  expect(jobs[0]).toMatchObject({
    priority: "emergency",
    ownerTeam: "ops_lead",
    scope: "reservation",
  });
  expect(
    analytics.filter(({ case_id }) => case_id === report.id).map(({ event_type }) => event_type),
  ).toEqual(["case_opened", "guest_updated", "ticket_linked", "safety_paged"]);
});

test("approval decline creates separate work and an action approval assigns follow-up", async () => {
  const { a, b, buildingId } = await seedDemo(db, phones);
  await open(a.token, "No hot water");
  const beta = await open(b.token, "Shower is cold");
  const heater = await open(a.token, "Could I get a temporary heater?");
  const { approvals } = await snapshot();
  const scopeProposal = approvalCard.parse(approvals.find(({ caseId }) => caseId === beta.id));
  const action = approvalCard.parse(approvals.find(({ caseId }) => caseId === heater.id));
  expect(scopeProposal.kind).toBe("scope");
  expect(action.kind).toBe("action");
  const declinePath = "/api/ops/approvals/" + scopeProposal.id + "/decision";
  expect(
    (await request(declinePath, { cookie: session, data: { decision: "decline" } })).status,
  ).toBe(200);
  expect(
    (await request(declinePath, { cookie: session, data: { decision: "approve" } })).status,
  ).toBe(409);
  expect(
    (
      await request("/api/ops/approvals/" + action.id + "/decision", {
        cookie: session,
        data: { decision: "approve" },
      })
    ).status,
  ).toBe(200);
  const jobs = (await snapshot()).groups.operations.filter((job) => job.buildingId === buildingId);
  expect(jobs.filter(({ scope }) => scope === "unit")).toHaveLength(2);
  expect(jobs.find(({ scope }) => scope === "reservation")?.ownerTeam).toBe("guest_support");
  expect((await tracker(a.token, heater.id)).updates.at(-1)?.text).toContain("temporary heater");
});

test("intake deduplicates concurrent retries and rejects expired bearer links", async () => {
  const { a, b, buildingId } = await seedDemo(db, phones);
  const data = { message: "No hot water", requestId: randomUUID() };
  const replies = await Promise.all([
    request("/api/guest/cases", { token: a.token, data }),
    request("/api/guest/cases", { token: a.token, data }),
  ]);
  expect(replies.map(({ status }) => status).toSorted()).toEqual([200, 201]);
  const ids = await Promise.all(replies.map(async (res) => projection.parse(await res.json()).id));
  expect(new Set(ids).size).toBe(1);
  expect(
    (await snapshot()).groups.operations.filter((job) => job.buildingId === buildingId),
  ).toHaveLength(1);
  await db
    .update(schema.reservations)
    .set({ guestTokenExpiresAt: new Date(0) })
    .where(eq(schema.reservations.id, b.id));
  expect((await request("/api/guest/cases", { token: b.token, data })).status).toBe(401);
  expect((await request("/api/ops/board", { token: a.token })).status).toBe(401);
  expect((await request("/api/ops/stream")).status).toBe(401);
});

test("overdue maintenance work escalates once across timer workers", async () => {
  const { a, buildingId } = await seedDemo(db, phones);
  const report = await open(a.token, "No hot water");
  const ticket = (await snapshot()).groups.operations.find((job) => job.buildingId === buildingId);
  expect(ticket?.ownerTeam).toBe("maintenance");
  const at = new Date(Date.now() + 31 * 60_000);
  await Promise.all([runCaseTimers(db, at), runCaseTimers(db, at)]);
  expect(
    (await snapshot()).groups.operations.find((job) => job.buildingId === buildingId)?.ownerTeam,
  ).toBe("ops_lead");
  const rows = await db.query.caseEvents.findMany({
    where: eq(schema.caseEvents.caseId, report.id),
  });
  expect(rows.filter(({ kind }) => kind === "ticket_escalated")).toHaveLength(1);
});

test("the seeded reservation binds Vonage step-up to its booked phone and accepts a proof once", async () => {
  const { a, b } = await seedDemo(db, phones);
  const verify = "/guest/verify/key-box";
  const start = await request("/guest/step-up/start", { token: a.token, data: {} });
  expect(start.status).toBe(200);
  expect(sent.at(-1)?.phone).toBe(phones.a);
  const { id } = z.object({ id: z.uuid() }).parse(await start.json());
  const data = { id, code: verifyCode };
  expect((await request(verify, { token: b.token, data })).status).toBe(401);
  const proof = await request(verify, { token: a.token, data });
  expect(proof.status).toBe(200);
  expect(await proof.json()).toEqual({ keyBoxCode: demoBox });
  expect((await request(verify, { token: a.token, data })).status).toBe(401);
});

function upgradeGuestVoice(token: string) {
  const result = Promise.withResolvers<number | undefined>();
  const handshake = get(new URL("/api/voice/stt", server.url), {
    headers: {
      Origin: origin,
      Connection: "Upgrade",
      Upgrade: "websocket",
      "Sec-WebSocket-Version": "13",
      "Sec-WebSocket-Key": randomBytes(16).toString("base64"),
      "Sec-WebSocket-Protocol": "spare-key.voice.v1, reservation." + token,
    },
  });
  handshake.once("response", (response) => {
    response.resume();
    result.resolve(response.statusCode);
  });
  handshake.once("upgrade", (response, socket) => {
    socket.destroy();
    result.resolve(response.statusCode);
  });
  handshake.once("error", result.reject);
  return result.promise;
}

test("a seeded reservation token opens an STT session", async () => {
  const { a } = await seedDemo(db, phones);
  const before = voice.wires.length;
  expect(await upgradeGuestVoice(a.token)).toBe(101);
  expect(voice.wires).toHaveLength(before + 1);
});

test("expired reservation tokens cannot open an STT session", async () => {
  const { a } = await seedDemo(db, phones);
  await db
    .update(schema.reservations)
    .set({ guestTokenExpiresAt: new Date(0) })
    .where(eq(schema.reservations.id, a.id));
  const before = voice.wires.length;
  expect(await upgradeGuestVoice(a.token)).toBe(401);
  expect(voice.wires).toHaveLength(before);
});
