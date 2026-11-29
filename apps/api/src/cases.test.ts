import { afterAll, beforeAll, expect, spyOn, test } from "bun:test";
import { get } from "node:http";
import { randomBytes, randomUUID } from "node:crypto";
import { base32 } from "@better-auth/utils/base32";
import { createOTP } from "@better-auth/utils/otp";
import { connect, eq, schema, sql } from "@spare-key/db";
import { migrateAuth } from "@spare-key/db/migrate";
import { caseEventSchema, type CaseEvent } from "@spare-key/integrations";
import { fakeCaseEventWriter, fakeVoiceAdapter } from "@spare-key/integrations/testing";
import { z } from "zod";
import { createApp } from "./app";
import { runCaseTimers } from "./case-timer";
import { reservationAccess } from "./reservations";
import { seedDemo } from "./seed-demo";
import { digest, issue, staffAuth } from "./staff";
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
const config = {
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
} satisfies Parameters<typeof createApp>[0];
const server = Bun.serve({ hostname: "127.0.0.1", port: 0, ...voiceServer(createApp(config)) });
const projection = z.strictObject({
  id: z.uuid(),
  status: z.enum(["open", "awaiting_confirmation", "confirmed"]),
  seed: z.literal("demo"),
  updates: z.array(z.strictObject({ text: z.string(), at: z.iso.datetime() })),
});
const card = z.object({
  id: z.uuid(),
  buildingId: z.uuid(),
  title: z.string(),
  because: z.string(),
  acknowledgedAt: z.iso.datetime().nullable(),
  ackDueAt: z.iso.datetime(),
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

async function* streamFrames(reader: ReadableStreamDefaultReader<Uint8Array>) {
  const decoder = new TextDecoder();
  let data = "";
  while (true) {
    const chunk = await reader.read();
    if (chunk.done) return;
    data += decoder.decode(chunk.value, { stream: true });
    const complete = data.split("\n\n");
    data = complete.pop() ?? "";
    yield* complete;
  }
}

async function waitForWidening(reader: ReadableStreamDefaultReader<Uint8Array>, id: string) {
  const frames: string[] = [];
  for await (const frame of streamFrames(reader)) {
    frames.push(frame);
    if (frame.includes("event: scope_widened") && frame.includes(id)) return frames;
  }
  throw new Error("Stream ended before scope widening");
}

async function readBoardFrame(frames: AsyncGenerator<string>) {
  for (let result = await frames.next(); !result.done; result = await frames.next()) {
    const { value: frame } = result;
    if (/^event: board$/m.test(frame)) {
      const json = z.string().parse(frame.match(/^data: (.+)$/m)?.[1]);
      return board.parse(JSON.parse(json));
    }
  }
  throw new Error("Stream ended before the board frame");
}

test("two reservations share one widened ticket and confirm independently", async () => {
  const { a, b, buildingId } = await seedDemo(db, phones);
  const units = await db.query.units.findMany({ where: eq(schema.units.buildingId, buildingId) });
  expect(units.map(({ label }) => label).toSorted()).toEqual([
    "1",
    "2",
    "3",
    "4",
    "5",
    "6",
    "7",
    "8",
    "9",
  ]);
  const riser = units.find(({ label }) => label === "4")?.riserId;
  expect(riser).toEqual(expect.any(String));
  expect(
    units
      .filter(({ riserId }) => riserId === riser)
      .map(({ label }) => label)
      .toSorted(),
  ).toEqual(["1", "4", "7"]);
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
  expect(proposal.because).toBe(
    "Two units in the same building reported the same category within 1 minute.",
  );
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
    expect(frames[0]).toContain("event: board");
    for (const frame of frames) {
      expect(frame).not.toContain(a.token);
      expect(frame).not.toContain(b.token);
    }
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
    "We linked your report to a known issue in your building.",
  ]);
  expect((await tracker(b.token, beta.id)).updates.map(({ text }) => text)).toEqual([
    "We received your report.",
    "Your report is with our maintenance team.",
  ]);

  const jobPath = "/api/tech/tickets/" + unitTicket.id + "/report";
  const assignmentPath = "/api/ops/tickets/" + unitTicket.id + "/assignment";
  expect((await request(jobPath, { cookie: session, data: { status: "done" } })).status).toBe(403);
  expect(
    (await request(assignmentPath, { cookie: session, data: { assigneeId: userId } })).status,
  ).toBe(200);
  const assigned = card.parse(
    (await snapshot()).groups.technician.find(({ id }) => id === unitTicket.id),
  );
  expect(assigned.acknowledgedAt).toEqual(expect.any(String));
  expect(
    (await request(assignmentPath, { cookie: session, data: { assigneeId: userId } })).status,
  ).toBe(200);
  expect(
    (await snapshot()).groups.technician.find(({ id }) => id === unitTicket.id)?.acknowledgedAt,
  ).toBe(assigned.acknowledgedAt);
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
  const stillCold = projection.parse(await no.json());
  expect(stillCold.status).toBe("open");
  expect((await tracker(a.token, alpha.id)).status).toBe("confirmed");
  const reopened = card.parse(
    (await snapshot()).groups.operations.find(({ id }) => id === unitTicket.id),
  );
  expect(reopened).toMatchObject({ ownerTeam: "maintenance", scope: "multi_unit", status: "open" });

  const reopenedAt = Date.parse(z.iso.datetime().parse(stillCold.updates.at(-1)?.at));
  const due = Date.parse(reopened.ackDueAt);
  expect(reopened.acknowledgedAt).toBeNull();
  expect(due).toBe(reopenedAt + 30 * 60_000);
  await db
    .update(schema.tickets)
    .set({ dueAt: new Date(reopenedAt) })
    .where(eq(schema.tickets.id, unitTicket.id));
  await runCaseTimers(db, new Date(due - 1));
  expect(
    (await snapshot()).groups.operations.find(({ id }) => id === unitTicket.id)?.ownerTeam,
  ).toBe("maintenance");
  await runCaseTimers(db, new Date(due + 60_000));

  const events = await db.query.caseEvents.findMany({
    where: eq(schema.caseEvents.ticketId, unitTicket.id),
  });
  expect(
    events
      .filter(
        ({ kind, because, actorId }) =>
          kind === "ticket_updated" &&
          because === "The technician reported the work complete." &&
          actorId === userId,
      )
      .map(({ caseId }) => caseId)
      .toSorted(),
  ).toEqual([alpha.id, beta.id].toSorted());
  expect(events.filter(({ kind }) => kind === "ticket_escalated")).toEqual([
    expect.objectContaining({ stepId: "hw.no_ack", caseId: beta.id }),
  ]);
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

test("the staff list offers only accounts with a second factor, without contact details", async () => {
  const auth = staffAuth(db, origin, secret, async () => false);
  const invited = await auth.invite(
    randomUUID() + "@example.test",
    randomBytes(24).toString("hex"),
  );
  expect((await request("/api/ops/staff")).status).toBe(401);
  const response = await request("/api/ops/staff", { cookie: session });
  expect(response.status).toBe(200);
  const body = z
    .strictObject({ staff: z.array(z.strictObject({ id: z.string(), name: z.string() })) })
    .parse(await response.json());
  const ids = body.staff.map(({ id }) => id);
  expect(ids).toContain(userId);
  expect(ids).not.toContain(invited.userId);
});

test("a reopened ticket starts a new acknowledgment cycle", async () => {
  const { a, buildingId } = await seedDemo(db, phones);
  const report = await open(a.token, "No hot water");
  const job = card.parse(
    (await snapshot()).groups.operations.find((row) => row.buildingId === buildingId),
  );
  const escalations = async () =>
    (await db.query.caseEvents.findMany({ where: eq(schema.caseEvents.ticketId, job.id) }))
      .filter(({ kind }) => kind === "ticket_escalated")
      .map(({ stepId }) => stepId);

  await runCaseTimers(db, new Date(job.ackDueAt));
  expect(await escalations()).toEqual(["hw.no_ack"]);
  expect(
    (
      await request("/api/ops/tickets/" + job.id + "/assignment", {
        cookie: session,
        data: { assigneeId: userId },
      })
    ).status,
  ).toBe(200);
  expect(
    (
      await request("/api/tech/tickets/" + job.id + "/report", {
        cookie: session,
        data: { status: "done" },
      })
    ).status,
  ).toBe(200);
  const response = await request("/api/guest/cases/" + report.id + "/confirmation", {
    token: a.token,
    data: { fixed: false },
  });
  expect(projection.parse(await response.json()).status).toBe("open");
  const reopened = card.parse((await snapshot()).groups.operations.find(({ id }) => id === job.id));
  const due = Date.parse(reopened.ackDueAt);
  await runCaseTimers(db, new Date(due - 1));
  expect(await escalations()).toEqual(["hw.no_ack"]);
  await runCaseTimers(db, new Date(due));
  expect(await escalations()).toEqual(["hw.no_ack", "hw.no_ack"]);
});

test("analytics delivery falls back to a null city for unsupported names", async () => {
  const { a, buildingId } = await seedDemo(db, phones);
  await db
    .update(schema.buildings)
    .set({ city: "Frankfurt (Oder)" })
    .where(eq(schema.buildings.id, buildingId));
  const { writer, rows } = fakeCaseEventWriter();
  const app = createApp({ ...config, caseEventWriter: writer });
  try {
    const response = await app.request(origin + "/api/guest/cases", {
      method: "POST",
      headers: {
        Origin: origin,
        Authorization: "Bearer " + a.token,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ message: "No hot water" }),
    });
    expect(response.status).toBe(201);
    const { id } = projection.parse(await response.json());
    await writer.close();
    expect(rows).toContainEqual(
      expect.objectContaining({
        case_id: id,
        building_id: buildingId,
        event_type: "case_opened",
        city: null,
      }),
    );
  } finally {
    await writer.close();
  }
});

test("an emergency creates an operations ticket and skips the hot-water playbook", async () => {
  const { a, buildingId } = await seedDemo(db, phones);
  const report = await open(a.token, "No hot water and I smell gas near the heater.");
  expect(report.updates.map(({ text }) => text)).toEqual([
    "Move to a safe place if you can. If anyone is in danger, call 112 now and do not wait for our reply. Your report is marked as an emergency for our team.",
  ]);
  expect(report.updates.some(({ text }) => /on-call|alerting|paged/i.test(text))).toBe(false);
  const jobs = (await snapshot()).groups.operations.filter((job) => job.buildingId === buildingId);
  expect(jobs).toHaveLength(1);
  expect(jobs[0]).toMatchObject({
    title: "Emergency report",
    priority: "emergency",
    ownerTeam: "ops_lead",
    scope: "reservation",
  });
  expect(
    analytics.filter(({ case_id }) => case_id === report.id).map(({ event_type }) => event_type),
  ).toEqual(["case_opened", "guest_updated", "ticket_linked", "safety_paged"]);
});

test("a possible hazard gives the guest one update and queues urgent review", async () => {
  const { a, buildingId } = await seedDemo(db, phones);
  const report = await open(a.token, "The smoke alarm is beeping");
  expect(report.updates.map(({ text }) => text)).toEqual([
    "We received your report and marked it as urgent for our team. If anyone is in danger, move to a safe place and call 112.",
  ]);
  expect(
    (await snapshot()).groups.operations.filter((job) => job.buildingId === buildingId),
  ).toEqual([expect.objectContaining({ ownerTeam: "operations", priority: "urgent" })]);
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
  expect(jobs.find(({ id }) => id === scopeProposal.ticketId)?.because).toBe(
    "Playbook step hw.ticket was selected.",
  );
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

test("key-box release requires a reservation link still valid after provider verification", async () => {
  const { a } = await seedDemo(db, { ...phones, a: "+4915123456792" });
  const app = createApp({
    ...config,
    provider: {
      ...config.provider,
      async check(id, code) {
        const verified = await config.provider.check(id, code);
        await db
          .update(schema.reservations)
          .set({ guestTokenExpiresAt: new Date(0) })
          .where(eq(schema.reservations.id, a.id));
        return verified;
      },
    },
  });
  const post = (path: string, data: z.core.util.JSONType) =>
    app.request(origin + path, {
      method: "POST",
      headers: {
        Origin: origin,
        Authorization: "Bearer " + a.token,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(data),
    });
  const start = await post("/guest/step-up/start", {});
  expect(start.status).toBe(200);
  const { id } = z.object({ id: z.uuid() }).parse(await start.json());
  const response = await post("/guest/verify/key-box", { id, code: verifyCode });
  expect(response.status).toBe(401);
  // The provider accepted the code, so the request is closed even though nothing is released.
  expect(await response.json()).toEqual({ error: "invalid_factor", attemptsLeft: 0 });
  expect(await db.query.challenge.findFirst({ where: eq(schema.challenge.id, id) })).toMatchObject({
    active: false,
    busy: false,
  });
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

test("a missing key-box code consumes the successful verification", async () => {
  const otherPhones = { ...phones, a: "+4915123456791" };
  const { a } = await seedDemo(db, otherPhones);
  using unconfigured = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch: createApp({ ...config, guest: reservationAccess(db) }).fetch,
  });
  const post = (path: string, data: z.core.util.JSONType) =>
    fetch(new URL(path, unconfigured.url), {
      method: "POST",
      headers: {
        Origin: origin,
        Authorization: "Bearer " + a.token,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(data),
    });
  const start = await post("/guest/step-up/start", {});
  expect(start.status).toBe(200);
  const { id } = z.object({ id: z.uuid() }).parse(await start.json());
  expect((await post("/guest/verify/key-box", { id, code: verifyCode })).status).toBe(404);
  expect(await db.query.challenge.findFirst({ where: eq(schema.challenge.id, id) })).toMatchObject({
    active: false,
    busy: false,
  });
});

test("timers skip acknowledged work and isolate errors by ticket", async () => {
  const [broken, acknowledged, healthy] = await Promise.all([
    seedDemo(db, phones),
    seedDemo(db, phones),
    seedDemo(db, phones),
  ]);
  const brokenCase = await open(broken.a.token, "No hot water");
  const acknowledgedCase = await open(acknowledged.a.token, "No hot water");
  const healthyCase = await open(healthy.a.token, "No hot water");
  const cards = (await snapshot()).groups.operations;
  const badJob = card.parse(cards.find(({ buildingId }) => buildingId === broken.buildingId));
  const acknowledgedJob = card.parse(
    cards.find(({ buildingId }) => buildingId === acknowledged.buildingId),
  );
  expect(
    (
      await request("/api/ops/tickets/" + acknowledgedJob.id + "/assignment", {
        cookie: session,
        data: { assigneeId: userId },
      })
    ).status,
  ).toBe(200);
  const log = spyOn(console, "info");
  try {
    for (const row of [brokenCase, acknowledgedCase]) {
      await db
        .update(schema.cases)
        .set({ reportedAt: new Date(-1000) })
        .where(eq(schema.cases.id, row.id));
    }
    await runCaseTimers(db, new Date(Date.now() + 31 * 60_000));
    const events = await db.query.caseEvents.findMany({
      where: eq(schema.caseEvents.caseId, healthyCase.id),
    });
    expect(events).toContainEqual(
      expect.objectContaining({ kind: "ticket_escalated", stepId: "hw.no_ack" }),
    );
    const errors = log.mock.calls
      .flat()
      .filter((message) => String(message).includes('"event":"case.timer"'));
    expect(errors).toEqual([
      JSON.stringify({ event: "case.timer", ticket_id: badJob.id, status: "error" }),
    ]);
  } finally {
    log.mockRestore();
    for (const row of [brokenCase, acknowledgedCase]) {
      await db
        .update(schema.cases)
        .set({ reportedAt: new Date() })
        .where(eq(schema.cases.id, row.id));
    }
  }
});

test.each(["board", "stream"] as const)(
  "%s sees a consistent snapshot during a concurrent ticket change",
  async (route) => {
    const { a, buildingId } = await seedDemo(db, phones);
    const opened = await open(a.token, "No hot water");
    const job = card.parse(
      (await snapshot()).groups.operations.find((ticket) => ticket.buildingId === buildingId),
    );
    const signal = AbortSignal.timeout(4000);
    const response = Promise.withResolvers<Response>();
    await db.transaction(async (tx) => {
      await tx.execute(sql`lock table ${schema.caseTickets} in access exclusive mode`);
      response.resolve(request("/api/ops/" + route, { cookie: session, signal }));
      const deadline = performance.now() + 2000;
      while (true) {
        await tx.execute(sql`select pg_stat_clear_snapshot()`);
        const { rows } = await tx.execute(sql`
        select pid from pg_stat_activity
        where query like '%case_tickets%'
          and pg_backend_pid() = any(pg_blocking_pids(pid))
      `);
        if (rows.length) break;
        if (performance.now() >= deadline)
          throw new Error("Snapshot did not reach the blocked join");
        await Bun.sleep(5);
      }
      await tx
        .update(schema.tickets)
        .set({ title: "Updated ticket" })
        .where(eq(schema.tickets.id, job.id));
      await tx.insert(schema.caseEvents).values({
        caseId: opened.id,
        ticketId: job.id,
        kind: "ticket_updated",
        because: "The ticket changed during the snapshot.",
        occurredAt: new Date(),
      });
    });
    const reply = await response.promise;
    expect(reply.status).toBe(200);
    const reader = route === "stream" ? reply.body?.getReader() : undefined;
    try {
      const payload = reader
        ? await readBoardFrame(streamFrames(reader))
        : board.parse(await reply.json());
      expect(payload.groups.operations.find(({ id }) => id === job.id)).toEqual(job);
    } finally {
      await reader?.cancel();
    }
  },
);

test("an open board stream ends when its staff session is revoked", async () => {
  const token = await db.transaction((tx) => issue(tx, userId, "full"));
  const signal = AbortSignal.timeout(4000);
  const stream = await request("/api/ops/stream", {
    cookie: "__Host-sparekey=" + token,
    signal,
  });
  expect(stream.status).toBe(200);
  const reader = stream.body?.getReader();
  if (!reader) throw new Error("Missing board stream");
  try {
    const frames = streamFrames(reader);
    await readBoardFrame(frames);
    await db.delete(schema.staffSession).where(eq(schema.staffSession.id, digest(token)));
    await Array.fromAsync(frames);
    expect(signal.aborted).toBe(false);
  } finally {
    await reader.cancel();
  }
});
