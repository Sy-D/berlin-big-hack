import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Agent, createServer, get } from "node:http";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { z } from "zod";
import {
  capInsertResponses,
  createClickHouseCaseEventWriter,
  queuedCaseEventWriter,
} from "./clickhouse.js";
import type { CaseEvent } from "./clickhouse.js";
import { fakeCaseEventWriter } from "./testing.js";
import type { WideEvent } from "./transport.js";

function event(): CaseEvent {
  return {
    event_id: randomUUID(),
    case_id: randomUUID(),
    ticket_id: null,
    building_id: null,
    city: null,
    event_type: "case_opened",
    scope: "reservation",
    occurred_at: "2026-11-28T12:00:00.000Z",
  };
}

test("ClickHouse accepts bounded metadata while unavailable and resumes after recovery", async () => {
  const events: WideEvent[] = [];
  const { writer, rows, setReachable } = fakeCaseEventWriter({
    capacity: 2,
    logger: (entry) => events.push(entry),
  });
  const invalid = { ...event(), transcript: "Private guest message" };
  assert.equal(writer.enqueue(invalid), false);
  assert.equal(writer.enqueue({ ...event(), city: "Berlin, unit 123" }), false);
  setReachable(false);
  assert.equal(writer.enqueue(event()), true);
  assert.equal(writer.enqueue(event()), true);
  assert.equal(writer.enqueue(event()), false);
  await delay(0);
  assert.deepEqual(rows, []);
  setReachable(true);
  const recovered = { ...event(), city: "München" };
  assert.equal(writer.enqueue(recovered), true);
  await writer.close();
  assert.deepEqual(rows, [recovered]);
  assert.equal(writer.enqueue(event()), false);
  assert.deepEqual(
    events.map(({ status, rows: count }) => [status, count]),
    [
      ["queue_full", 1],
      ["upstream_failure", 2],
      ["ok", 1],
    ],
  );
  assert.doesNotMatch(JSON.stringify(events), /Private guest message|simulated outage/);
});

test("ClickHouse counts in-flight rows against capacity, aborts slow inserts and closes", async () => {
  const events: WideEvent[] = [];
  const started = Promise.withResolvers<AbortSignal>();
  let closed = false;
  const writer = queuedCaseEventWriter({
    capacity: 1,
    timeoutMs: 20,
    logger: (entry) => events.push(entry),
    sink: {
      async insert(_, signal) {
        started.resolve(signal);
        await delay(1000, undefined, { signal });
      },
      async close() {
        closed = true;
      },
    },
  });
  assert.equal(writer.enqueue(event()), true);
  const signal = await started.promise;
  assert.equal(writer.enqueue(event()), false);
  await writer.close();
  assert.equal(signal.aborted, true);
  assert.equal(closed, true);
  assert.deepEqual(
    events.map(({ status }) => status),
    ["queue_full", "timeout"],
  );
});

test("ClickHouse drops remaining batches after one shutdown deadline", async () => {
  const attempted: number[] = [];
  const events: WideEvent[] = [];
  const writer = queuedCaseEventWriter({
    capacity: 96,
    timeoutMs: 20,
    logger: (entry) => events.push(entry),
    sink: {
      async insert(rows, signal) {
        attempted.push(rows.length);
        await delay(1000, undefined, { signal });
      },
      async close() {},
    },
  });
  for (let index = 0; index < 96; index++) {
    assert.equal(writer.enqueue(event()), true);
  }
  const closed = writer.close();
  assert.equal(writer.close(), closed);
  await closed;
  assert.deepEqual(attempted, [32]);
  assert.ok(
    events.some(
      (entry) =>
        entry.event === "clickhouse.drop" && entry.status === "timeout" && entry.rows === 64,
    ),
  );
});

test("ClickHouse HTTP agent cuts off oversized success and error responses", async () => {
  const server = createServer((request, response) => {
    if (request.url === "/declared") {
      response.writeHead(500, { "Content-Length": 10_000 });
      response.end("x".repeat(10_000));
      return;
    }
    response.writeHead(200);
    response.write("x".repeat(128));
    response.end("y".repeat(128));
  });
  const listening = Promise.withResolvers<void>();
  server.listen(0, "127.0.0.1", listening.resolve);
  await listening.promise;
  const address = z.object({ port: z.number() }).parse(server.address());
  const agent = capInsertResponses(new Agent(), 192);
  try {
    for (const path of ["/declared", "/chunked"]) {
      const finished = new Promise<void>((resolve, reject) => {
        const request = get({ host: "127.0.0.1", port: address.port, path, agent }, (response) => {
          response.once("end", resolve);
          response.once("error", reject);
          response.resume();
        });
        request.once("error", reject);
      });
      await assert.rejects(finished, { code: "response_too_large" }, path);
    }
  } finally {
    agent.destroy();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test("ClickHouse rejects connection strings with options or credentials", () => {
  const common = { CLICKHOUSE_USERNAME: "writer", CLICKHOUSE_PASSWORD: "fixture" };
  for (const url of [
    "http://warehouse.example",
    "https://another-user@warehouse.example",
    "https://warehouse.example?database=untrusted",
  ]) {
    assert.throws(
      () => createClickHouseCaseEventWriter({ ...common, CLICKHOUSE_URL: url }),
      /Invalid configuration/,
    );
  }
});
