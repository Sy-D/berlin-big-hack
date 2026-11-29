import type { Fetch } from "@google/genai";
import { z } from "zod";

type Failure = "timeout" | "response_too_large" | "invalid_response" | "upstream_failure";
type Operation =
  | "vertex.generate"
  | "tavily.search"
  | "clickhouse.insert"
  | "gradium.stt"
  | "gradium.tts";
export type WideEvent = {
  event: Operation | "clickhouse.drop" | "gradium.rejected";
  status:
    | "ok"
    | Failure
    | "expired"
    | "closed"
    | "frame_too_large"
    | "rate_limit"
    | "origin"
    | "queue_full";
  duration_ms: number;
  rows?: number;
};
export type IntegrationLogger = (event: WideEvent) => void;

export const jsonLogger: IntegrationLogger = (event) => console.info(JSON.stringify(event));

export function emit(logger: IntegrationLogger, event: WideEvent): void {
  try {
    logger(event);
  } catch {
    // Telemetry must not change the outcome of a provider call.
  }
}

export class IntegrationError extends Error {
  constructor(readonly code: Failure) {
    super(code);
    this.name = "IntegrationError";
  }
}

export type Env = Readonly<Record<string, string | undefined>>;
export const milliseconds = (fallback: number, max: number) =>
  z.coerce.number().int().min(1).max(max).default(fallback);

export const httpsUrl = z
  .url({ protocol: /^https$/ })
  .max(2048)
  .refine((value) => {
    const url = URL.parse(value);
    return (
      value.startsWith("https://") &&
      value === value.trim() &&
      !/\s|\\/u.test(value) &&
      url !== null &&
      !url.username &&
      !url.password
    );
  });

export function readConfig<T extends z.ZodType>(
  provider: string,
  schema: T,
  env: Env,
): z.output<T> {
  const config = schema.safeParse(env);
  if (!config.success) throw new Error(`Invalid configuration for ${provider}`);
  return config.data;
}

export function parseJson(text: string): z.core.util.JSONType {
  try {
    return z.json().parse(JSON.parse(text));
  } catch {
    throw new IntegrationError("invalid_response");
  }
}

export function parseResult<T extends z.ZodType>(
  schema: T,
  value: z.core.util.JSONType,
): z.output<T> {
  const result = schema.safeParse(value);
  if (!result.success) throw new IntegrationError("invalid_response");
  return result.data;
}

export async function beforeAbort<T>(signal: AbortSignal, start: () => Promise<T>): Promise<T> {
  signal.throwIfAborted();
  const { promise: aborted, reject } = Promise.withResolvers<never>();
  const onAbort = () => reject(new IntegrationError("timeout"));
  signal.addEventListener("abort", onAbort, { once: true });
  try {
    return await Promise.race([aborted, start()]);
  } finally {
    signal.removeEventListener("abort", onAbort);
  }
}

export async function observe<T>(options: {
  event: Operation;
  logger: IntegrationLogger;
  timeoutMs: number;
  signal?: AbortSignal;
  rows?: number;
  run: (signal: AbortSignal) => Promise<T>;
}): Promise<T> {
  const { event, logger, timeoutMs, rows, run } = options;
  const start = performance.now();
  const deadline = AbortSignal.timeout(timeoutMs);
  const signal = options.signal ? AbortSignal.any([deadline, options.signal]) : deadline;
  let status: WideEvent["status"] = "ok";
  try {
    return await beforeAbort(signal, () => run(signal));
  } catch (error) {
    status = signal.aborted
      ? "timeout"
      : error instanceof IntegrationError
        ? error.code
        : "upstream_failure";
    throw new IntegrationError(status);
  } finally {
    const record: WideEvent = { event, status, duration_ms: Math.round(performance.now() - start) };
    if (rows !== undefined) record.rows = rows;
    emit(logger, record);
  }
}

// Read before returning the response to the SDK, whose JSON decoder buffers the body.
export function boundedFetch(origin: string, maxBytes: number, fetcher: Fetch = fetch): Fetch {
  return async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input);
    if (url.origin !== origin || url.username || url.password) {
      throw new IntegrationError("upstream_failure");
    }
    const response = await fetcher(input, { ...init, redirect: "error" });
    if (response.status >= 300 && response.status < 400) {
      await response.body?.cancel();
      throw new IntegrationError("upstream_failure");
    }
    if (!response.body) return response;
    const reader = response.body.getReader();
    if (Number(response.headers.get("content-length")) > maxBytes) {
      await reader.cancel();
      throw new IntegrationError("response_too_large");
    }
    const buffer = new Uint8Array(maxBytes);
    let length = 0;
    try {
      while (true) {
        const chunk = await reader.read();
        if (chunk.done) break;
        if (length + chunk.value.byteLength > maxBytes) {
          await reader.cancel();
          throw new IntegrationError("response_too_large");
        }
        buffer.set(chunk.value, length);
        length += chunk.value.byteLength;
      }
    } finally {
      reader.releaseLock();
    }
    return new Response(buffer.subarray(0, length), {
      status: response.status,
      statusText: response.statusText,
      headers: response.headers,
    });
  };
}
