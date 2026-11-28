import { WebSocket } from "ws";
import { z } from "zod";
import { emit, httpsUrl, jsonLogger, milliseconds, readConfig } from "./transport.js";
import type { Env, IntegrationLogger } from "./transport.js";

const httpsOrigin = httpsUrl.refine((origin) => URL.parse(origin)?.origin === origin);
// Browsers serialize the default port away ("http://localhost:80" → "http://localhost"),
// so loopback origins are compared in their canonical URL.origin form.
const localHttpOrigin = z
  .string()
  .regex(/^http:\/\/(?:localhost|127\.0\.0\.1)(?::[1-9][0-9]{0,4})?$/u)
  .refine((origin) => URL.parse(origin) !== null)
  .transform((origin) => URL.parse(origin)?.origin ?? origin);
const devOrigin = z.union([httpsOrigin, localHttpOrigin]);
const voiceId = z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/u);
const configSchema = z
  .object({
    GRADIUM_API_KEY: z.string().min(1).max(512).regex(/^\S+$/u),
    GRADIUM_VOICE_ID: voiceId,
    GRADIUM_BROWSER_ORIGINS: z
      .string()
      .max(4096)
      .transform((value) => value.split(",").map((origin) => origin.trim()))
      .pipe(z.array(devOrigin).min(1).max(10)),
    GRADIUM_ALLOW_LOCAL_HTTP: z.enum(["true", "false"]).default("false"),
    GRADIUM_CONNECT_TIMEOUT_MS: milliseconds(5000, 15000),
    GRADIUM_SESSION_TTL_MS: milliseconds(120000, 300000),
    GRADIUM_MAX_SOCKETS_PER_USER: z.coerce.number().int().min(1).max(4).default(2),
    GRADIUM_MAX_SOCKETS: z.coerce.number().int().min(1).max(512).default(64),
  })
  .refine(
    (config) =>
      config.GRADIUM_ALLOW_LOCAL_HTTP === "true" ||
      config.GRADIUM_BROWSER_ORIGINS.every((origin) => httpsOrigin.safeParse(origin).success),
  );
const openInput = z.object({
  userId: z.string().min(1).max(128),
  origin: z.string().nullable(),
  mode: z.enum(["stt", "tts"]),
});

export const voiceMaxFrameBytes = 16 * 1024;
const base64 = z.base64().min(1);
const eos = z.strictObject({ type: z.literal("end_of_stream") });
const clientFrame = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("text"), text: z.string().min(1).max(4000) }),
  z.strictObject({ type: z.literal("audio"), audio: base64 }),
  z.strictObject({ type: z.literal("flush"), flush_id: z.number().int().nonnegative() }),
  eos,
]);
const seconds = z.number().nonnegative();
const streamId = z.number().int().nonnegative().optional();
const serverFrame = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("ready"),
    sample_rate: z.number().int().positive(),
    frame_size: z.number().int().positive(),
  }),
  z.object({
    type: z.literal("text"),
    text: z.string(),
    start_s: seconds,
    stop_s: seconds.optional(),
    stream_id: streamId,
  }),
  z.object({
    type: z.literal("audio"),
    audio: base64,
    start_s: seconds,
    stop_s: seconds,
    stream_id: streamId,
  }),
  z.object({ type: z.literal("end_text"), stop_s: seconds, stream_id: streamId }),
  z.object({
    type: z.enum(["step", "vad"]),
    vad: z.array(z.object({ horizon_s: seconds, inactivity_prob: z.number().min(0).max(1) })),
    step_idx: z.number().int().nonnegative(),
    step_duration_s: seconds,
    total_duration_s: seconds,
  }),
  z.object({ type: z.literal("flushed"), flush_id: z.number().int().nonnegative() }),
  z.object({ type: z.literal("error") }),
  z.object({ type: z.literal("end_of_stream") }),
]);

type Mode = z.output<typeof openInput>["mode"];
export type VoiceEvent = Exclude<z.infer<typeof serverFrame>, { type: "error" }>;
export type VoiceCloseReason =
  | "ok"
  | "closed"
  | "expired"
  | "timeout"
  | "frame_too_large"
  | "invalid_response"
  | "upstream_failure";
export type VoiceOpenRequest = z.infer<typeof openInput> & {
  onEvent(event: VoiceEvent): boolean;
  onClose(reason: VoiceCloseReason): void;
};
export interface VoiceSession {
  send(frame: string): boolean;
  close(): void;
}
export type VoiceOpenResult =
  | { kind: "session"; session: VoiceSession }
  | { kind: "rejected"; reason: "origin" | "rate_limit" | "invalid_request" | "upstream_failure" };
export interface VoiceAdapter {
  allowsOrigin(origin: string | null): boolean;
  open(request: VoiceOpenRequest): VoiceOpenResult;
}

export function isAllowedVoiceOrigin(
  origin: string | null,
  allowed: readonly string[],
  allowLocalHttp = false,
): boolean {
  const schema = allowLocalHttp ? devOrigin : httpsOrigin;
  const parsed = schema.safeParse(origin);
  const allowedCanonical = allowed.flatMap((entry) => {
    const result = schema.safeParse(entry);
    return result.success ? [result.data] : [];
  });
  return parsed.success && allowedCanonical.includes(parsed.data);
}

type VoiceWire = { send(frame: string): boolean; terminate(): void };
export type DialVoice = (
  mode: Mode,
  hooks: {
    opened(): void;
    message(frame: string): void;
    failed(reason: VoiceCloseReason): void;
  },
) => VoiceWire;

export function voiceAdapter(options: {
  origins: readonly string[];
  allowLocalHttp?: boolean;
  voiceId: string;
  maxPerUser: number;
  maxTotal: number;
  readyTimeoutMs: number;
  ttlMs: number;
  logger: IntegrationLogger;
  dial: DialVoice;
}): VoiceAdapter {
  const active = new Map<string, number>();
  const allowsOrigin = (origin: string | null) =>
    isAllowedVoiceOrigin(origin, options.origins, options.allowLocalHttp);
  let total = 0;
  return {
    allowsOrigin,
    open(request) {
      const input = openInput.safeParse(request);
      if (!input.success) return { kind: "rejected", reason: "invalid_request" };
      const { origin, userId, mode } = input.data;
      if (!allowsOrigin(origin)) {
        emit(options.logger, { event: "gradium.rejected", status: "origin", duration_ms: 0 });
        return { kind: "rejected", reason: "origin" };
      }
      const userCount = active.get(userId) ?? 0;
      if (userCount >= options.maxPerUser || total >= options.maxTotal) {
        emit(options.logger, { event: "gradium.rejected", status: "rate_limit", duration_ms: 0 });
        return { kind: "rejected", reason: "rate_limit" };
      }
      active.set(userId, userCount + 1);
      total++;
      const started = performance.now();
      const deadline = AbortSignal.timeout(options.readyTimeoutMs);
      const ttl = AbortSignal.timeout(options.ttlMs);
      let wire: VoiceWire | undefined;
      let state: "connecting" | "ready" | "finishing" | "closed" = "connecting";

      function finish(reason: VoiceCloseReason): void {
        if (state === "closed") return;
        state = "closed";
        deadline.removeEventListener("abort", onReadyTimeout);
        ttl.removeEventListener("abort", onExpiry);
        wire?.terminate();
        const count = active.get(userId) ?? 1;
        if (count === 1) active.delete(userId);
        else active.set(userId, count - 1);
        total--;
        emit(options.logger, {
          event: `gradium.${mode}`,
          status: reason,
          duration_ms: Math.round(performance.now() - started),
        });
        try {
          request.onClose(reason);
        } catch {
          // The proxy callback cannot change session cleanup.
        }
      }
      const onReadyTimeout = () => finish("timeout");
      const onExpiry = () => finish("expired");
      deadline.addEventListener("abort", onReadyTimeout, { once: true });
      ttl.addEventListener("abort", onExpiry, { once: true });
      try {
        wire = options.dial(mode, {
          opened() {
            const setup =
              mode === "stt"
                ? {
                    type: "setup",
                    model_name: "default",
                    input_format: "pcm_16000",
                    json_config: { language: "any" },
                  }
                : {
                    type: "setup",
                    model_name: "default",
                    output_format: "pcm_24000",
                    voice_id: options.voiceId,
                  };
            if (!wire?.send(JSON.stringify(setup))) finish("upstream_failure");
          },
          message(frame) {
            if (state === "closed") return;
            if (Buffer.byteLength(frame) > voiceMaxFrameBytes) {
              finish("frame_too_large");
              return;
            }
            try {
              const message = serverFrame.safeParse(JSON.parse(frame));
              if (!message.success) return finish("invalid_response");
              const event = message.data;
              if (event.type === "error") return finish("upstream_failure");
              if (event.type === "ready") {
                if (state !== "connecting") return finish("invalid_response");
                state = "ready";
                deadline.removeEventListener("abort", onReadyTimeout);
              } else if (state === "connecting" || (event.type === "audio" && mode !== "tts")) {
                return finish("invalid_response");
              }
              if (!request.onEvent(event)) return finish("closed");
              if (event.type === "end_of_stream") finish("ok");
            } catch {
              finish("invalid_response");
            }
          },
          failed: finish,
        });
      } catch {
        finish("upstream_failure");
        return { kind: "rejected", reason: "upstream_failure" };
      }
      return {
        kind: "session",
        session: {
          send(frame) {
            if (state === "closed") return false;
            if (Buffer.byteLength(frame) > voiceMaxFrameBytes) {
              finish("frame_too_large");
              return false;
            }
            if (state !== "ready") return false;
            try {
              const parsed = clientFrame.safeParse(JSON.parse(frame));
              if (!parsed.success) return false;
              const message = parsed.data;
              if (
                mode === "stt"
                  ? message.type === "text"
                  : message.type === "audio" || message.type === "flush"
              ) {
                return false;
              }
              if (message.type === "end_of_stream") state = "finishing";
              if (wire?.send(JSON.stringify(message))) return true;
            } catch {
              return false;
            }
            finish("upstream_failure");
            return false;
          },
          close: () => finish("closed"),
        },
      };
    },
  };
}

export function createGradiumVoiceAdapter(
  env: Env = process.env,
  logger: IntegrationLogger = jsonLogger,
): VoiceAdapter {
  const config = readConfig("Gradium", configSchema, env);
  return voiceAdapter({
    origins: config.GRADIUM_BROWSER_ORIGINS,
    allowLocalHttp: config.GRADIUM_ALLOW_LOCAL_HTTP === "true",
    voiceId: config.GRADIUM_VOICE_ID,
    maxPerUser: config.GRADIUM_MAX_SOCKETS_PER_USER,
    maxTotal: config.GRADIUM_MAX_SOCKETS,
    readyTimeoutMs: config.GRADIUM_CONNECT_TIMEOUT_MS,
    ttlMs: config.GRADIUM_SESSION_TTL_MS,
    logger,
    dial(mode, hooks) {
      const path = mode === "stt" ? "asr" : "tts";
      const socket = new WebSocket(`wss://api.gradium.ai/api/speech/${path}`, {
        headers: { "x-api-key": config.GRADIUM_API_KEY },
        followRedirects: false,
        maxPayload: voiceMaxFrameBytes,
        perMessageDeflate: false,
      });
      socket.on("open", hooks.opened);
      socket.on("message", (payload, isBinary) => {
        if (isBinary || !Buffer.isBuffer(payload)) hooks.failed("invalid_response");
        else hooks.message(payload.toString("utf8"));
      });
      socket.on("error", (error) => {
        const tooLarge = "code" in error && error.code === "WS_ERR_UNSUPPORTED_MESSAGE_LENGTH";
        hooks.failed(tooLarge ? "frame_too_large" : "upstream_failure");
      });
      socket.on("close", () => hooks.failed("upstream_failure"));
      return {
        send(frame) {
          if (
            socket.readyState !== WebSocket.OPEN ||
            socket.bufferedAmount + Buffer.byteLength(frame) > voiceMaxFrameBytes * 4
          )
            return false;
          socket.send(frame, (error) => {
            if (error) hooks.failed("upstream_failure");
          });
          return true;
        },
        terminate: () => socket.terminate(),
      };
    },
  });
}
