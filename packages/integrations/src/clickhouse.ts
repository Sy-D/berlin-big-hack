import { ClickHouseLogLevel, createClient } from "@clickhouse/client";
import type { Agent, ClientRequest, IncomingMessage, RequestOptions } from "node:http";
import { Agent as HttpsAgent } from "node:https";
import { z } from "zod";
import {
  emit,
  httpsUrl,
  IntegrationError,
  jsonLogger,
  milliseconds,
  observe,
  readConfig,
} from "./transport.js";
import type { Env, IntegrationLogger } from "./transport.js";

const identifiers = z.string().regex(/^[a-zA-Z_][a-zA-Z0-9_]{0,62}$/u);
const configSchema = z.object({
  CLICKHOUSE_URL: httpsUrl.refine((value) => {
    const endpoint = URL.parse(value);
    return endpoint?.pathname === "/" && !endpoint.search && !endpoint.hash;
  }),
  CLICKHOUSE_DATABASE: identifiers.default("default"),
  CLICKHOUSE_USERNAME: identifiers,
  CLICKHOUSE_PASSWORD: z.string().min(1).max(512),
  CLICKHOUSE_TIMEOUT_MS: milliseconds(2000, 10000),
  CLICKHOUSE_QUEUE_CAPACITY: z.coerce.number().int().min(1).max(4096).default(256),
});

export const caseEventCitySchema = z
  .string()
  .regex(/^[\p{L} .'-]{1,64}$/u)
  .nullable();

export const caseEventSchema = z.strictObject({
  event_id: z.uuid(),
  case_id: z.uuid(),
  ticket_id: z.uuid().nullable(),
  building_id: z.uuid().nullable(),
  city: caseEventCitySchema,
  event_type: z.enum([
    "case_opened",
    "case_resolved",
    "case_reopened",
    "ticket_linked",
    "scope_widened",
    "playbook_step_completed",
    "guest_updated",
    "approval_requested",
    "approval_decided",
    "ticket_updated",
    "confirmation_requested",
    "confirmation_received",
    "staff_handover",
    "safety_paged",
    "action_queued",
    "ticket_escalated",
    "timer_elapsed",
  ]),
  scope: z.enum(["reservation", "unit", "multi_unit"]).nullable(),
  occurred_at: z.iso.datetime(),
});
export type CaseEvent = z.infer<typeof caseEventSchema>;

export interface CaseEventWriter {
  enqueue(event: CaseEvent): boolean;
  close(): Promise<void>;
}

interface CaseEventSink {
  insert(rows: readonly CaseEvent[], signal: AbortSignal): Promise<void>;
  close(): Promise<void>;
}

export function queuedCaseEventWriter(options: {
  sink: CaseEventSink;
  logger: IntegrationLogger;
  capacity: number;
  timeoutMs: number;
}): CaseEventWriter {
  const { sink, logger, capacity, timeoutMs } = options;
  const queue: CaseEvent[] = [];
  const shutdownAbort = new AbortController();
  const stopDraining = () => shutdownAbort.abort();
  let accepting = true;
  let inFlight = 0;
  let worker: Promise<void> | undefined;
  let shutdown: Promise<void> | undefined;

  async function drain(): Promise<void> {
    while (queue.length > 0 && !shutdownAbort.signal.aborted) {
      const rows = queue.splice(0, 32);
      inFlight = rows.length;
      try {
        await observe({
          event: "clickhouse.insert",
          logger,
          timeoutMs,
          signal: shutdownAbort.signal,
          rows: rows.length,
          run: (signal) => sink.insert(rows, signal),
        });
      } catch {
        // Drop the batch on failure. A timed-out insert may already have been committed.
      } finally {
        inFlight = 0;
      }
    }
    worker = undefined;
  }

  return {
    enqueue(event) {
      const row = caseEventSchema.safeParse(event);
      if (!row.success || !accepting) return false;
      if (queue.length + inFlight >= capacity) {
        emit(logger, { event: "clickhouse.drop", status: "queue_full", duration_ms: 0, rows: 1 });
        return false;
      }
      queue.push(row.data);
      worker ??= Promise.resolve().then(drain);
      return true;
    },
    close() {
      accepting = false;
      shutdown ??= (async () => {
        const deadline = AbortSignal.timeout(timeoutMs);
        deadline.addEventListener("abort", stopDraining, { once: true });
        try {
          await worker;
        } finally {
          deadline.removeEventListener("abort", stopDraining);
        }
        if (queue.length > 0) {
          const rows = queue.length;
          queue.length = 0;
          emit(logger, {
            event: "clickhouse.drop",
            status: "timeout",
            duration_ms: timeoutMs,
            rows,
          });
        }
        await sink.close();
      })();
      return shutdown;
    },
  };
}

type RequestAgent = Agent & {
  addRequest(request: ClientRequest, options: RequestOptions): void;
};

export function capInsertResponses(agent: Agent, maxBytes: number): Agent {
  // SAFETY: Bun and Node's HTTP clients call the inherited Agent.addRequest method to register each ClientRequest.
  const requestAgent = agent as RequestAgent;
  const addRequest = requestAgent.addRequest.bind(requestAgent);
  requestAgent.addRequest = (request, options) => {
    request.prependOnceListener("response", (response: IncomingMessage) => {
      const encoding = response.headers["content-encoding"];
      if (encoding && encoding !== "identity") {
        response.destroy(new IntegrationError("invalid_response"));
        return;
      }
      if (Number(response.headers["content-length"]) > maxBytes) {
        response.destroy(new IntegrationError("response_too_large"));
        return;
      }
      let received = 0;
      response.on("data", (chunk: Buffer) => {
        received += chunk.length;
        if (received > maxBytes) response.destroy(new IntegrationError("response_too_large"));
      });
    });
    addRequest(request, options);
  };
  return requestAgent;
}

export function createClickHouseCaseEventWriter(
  env: Env = process.env,
  logger: IntegrationLogger = jsonLogger,
): CaseEventWriter {
  const config = readConfig("ClickHouse", configSchema, env);
  const client = createClient({
    url: config.CLICKHOUSE_URL,
    database: config.CLICKHOUSE_DATABASE,
    username: config.CLICKHOUSE_USERNAME,
    password: config.CLICKHOUSE_PASSWORD,
    request_timeout: config.CLICKHOUSE_TIMEOUT_MS,
    http_agent: capInsertResponses(new HttpsAgent({ keepAlive: true, maxSockets: 1 }), 16 * 1024),
    http_headers: { "Accept-Encoding": "identity" },
    compression: { response: false, request: false },
    log: { level: ClickHouseLogLevel.OFF },
  });
  return queuedCaseEventWriter({
    capacity: config.CLICKHOUSE_QUEUE_CAPACITY,
    timeoutMs: config.CLICKHOUSE_TIMEOUT_MS,
    logger,
    sink: {
      async insert(rows, signal) {
        // The Node client uses HTTPS directly and does not follow HTTP redirects.
        await client.insert({
          table: "case_events",
          values: [...rows],
          format: "JSONEachRow",
          clickhouse_settings: { date_time_input_format: "best_effort" },
          abort_signal: signal,
        });
      },
      close: () => client.close(),
    },
  });
}
