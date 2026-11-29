import type { Server, ServerWebSocket, WebSocketHandler } from "bun";
import type { Context, Hono } from "hono";
import { z } from "zod";
import type { ApiEnvironment } from "./app";
import {
  voiceMaxFrameBytes,
  type VoiceAdapter,
  type VoiceCloseReason,
} from "@spare-key/integrations";

export const voiceRoute = "/api/voice/:mode";
const voiceMode = z.enum(["stt", "tts"]);
const protocol = "spare-key.voice.v1";
const guestProtocol = z
  .string()
  .max(2048)
  .regex(/^reservation\.[A-Za-z0-9._~+-]+$/u)
  .transform((value) => value.slice("reservation.".length))
  .optional();
const textFrame = z.string();
const upgradeHeaders = z.object({
  upgrade: z.string().toLowerCase().pipe(z.literal("websocket")),
  "sec-websocket-version": z.literal("13"),
  "sec-websocket-key": z.base64().length(24).endsWith("=="),
  connection: z.string().regex(/(?:^|,)\s*upgrade\s*(?:,|$)/iu),
});

type CloseReason = VoiceCloseReason | "invalid_frame" | "backpressure" | "transport_closed";
const closeCodes = {
  ok: 1000,
  closed: 1000,
  expired: 1008,
  timeout: 1013,
  frame_too_large: 1009,
  invalid_response: 1011,
  upstream_failure: 1011,
  invalid_frame: 1008,
  backpressure: 1013,
  transport_closed: 1011,
} satisfies Record<CloseReason, number>;

interface VoiceSocket {
  connect(socket: ServerWebSocket<VoiceSocket>): void;
  message(message: string | Buffer): void;
  disconnect(code: number, reason: string): void;
}

export type VoiceEnvironment = {
  Bindings: { upgradeVoice?: (data: VoiceSocket, headers: Headers) => boolean };
  Variables: { voiceMode: z.infer<typeof voiceMode>; voiceSubject: string; voiceUpgraded: boolean };
};

export function voiceServer<E extends VoiceEnvironment>(app: Hono<E>) {
  const websocket: WebSocketHandler<VoiceSocket> = {
    maxPayloadLength: voiceMaxFrameBytes,
    backpressureLimit: voiceMaxFrameBytes * 4,
    perMessageDeflate: false,
    open(ws) {
      ws.data.connect(ws);
    },
    message(ws, message) {
      ws.data.message(message);
    },
    close(ws, code, reason) {
      ws.data.disconnect(code, reason);
    },
  };
  return {
    websocket,
    async fetch(request: Request, server: Server<VoiceSocket>) {
      let upgraded = false;
      const response = await app.fetch(request, {
        upgradeVoice(data: VoiceSocket, headers: Headers) {
          upgraded = server.upgrade(request, { data, headers });
          return upgraded;
        },
      });
      if (!upgraded) return response;
    },
  };
}

export async function upgradeVoice(
  c: Context<ApiEnvironment, typeof voiceRoute>,
  adapter: VoiceAdapter | undefined,
  authenticate: (token: string | undefined) => Promise<string>,
): Promise<Response> {
  const parsedMode = voiceMode.safeParse(c.req.param("mode"));
  if (!parsedMode.success) return c.body(null, 404);
  const mode = parsedMode.data;
  c.set("voiceMode", mode);
  if (c.req.method !== "GET" || !upgradeHeaders.safeParse(c.req.header()).success) {
    return c.body(null, 426, { Upgrade: "websocket" });
  }
  if (!adapter || !c.env?.upgradeVoice) return c.body(null, 503);

  const origin = c.req.header("Origin") ?? null;
  if (!adapter.allowsOrigin(origin)) return c.body(null, 403);

  const offered = c.req.header("Sec-WebSocket-Protocol");
  const [selected, credential, ...extra] = offered?.split(",").map((part) => part.trim()) ?? [];
  if (offered !== undefined && (selected !== protocol || extra.length)) return c.body(null, 400);
  const guest = guestProtocol.safeParse(credential);
  if (!guest.success) return c.body(null, 401);

  const userId = await authenticate(guest.data);
  c.set("voiceSubject", userId);
  const started = performance.now();
  let socket: ServerWebSocket<VoiceSocket> | undefined;
  let reason: CloseReason | undefined;
  let browserReason: CloseReason | undefined;
  function finish(closeReason: CloseReason) {
    reason = browserReason ?? closeReason;
    if (!socket) return;
    console.info(
      JSON.stringify({
        event: "voice.session",
        route: voiceRoute,
        mode,
        user_id_hash: userId,
        duration_ms: Math.round(performance.now() - started),
        close_reason: reason,
      }),
    );
    if (socket.readyState === WebSocket.OPEN) socket.close(closeCodes[reason], reason);
    socket = undefined;
  }

  const result = adapter.open({
    userId,
    origin,
    mode,
    onEvent(event) {
      if (socket && socket.sendText(JSON.stringify(event)) !== 0) return true;
      browserReason = "backpressure";
      return false;
    },
    onClose: finish,
  });
  if (result.kind === "rejected") {
    if (result.reason === "rate_limit") return c.body(null, 429);
    if (result.reason === "origin") return c.body(null, 403);
    return c.body(null, 502);
  }
  if (reason) return c.body(null, 502);

  const { session } = result;
  const headers = new Headers({ "Cache-Control": "no-store" });
  if (selected) headers.set("Sec-WebSocket-Protocol", selected);
  if (
    !c.env.upgradeVoice(
      {
        connect(ws) {
          socket = ws;
          if (reason) finish(reason);
        },
        message(message) {
          const frame = textFrame.safeParse(message);
          if (frame.success && session.send(frame.data)) return;
          browserReason = "invalid_frame";
          session.close();
        },
        disconnect(code, closeMessage) {
          if (code === 1009 || (code === 1006 && closeMessage === "Received too big message"))
            browserReason = "frame_too_large";
          else if (code === 1006) browserReason = "transport_closed";
          session.close();
        },
      },
      headers,
    )
  ) {
    session.close();
    return c.body(null, 400);
  }
  c.set("voiceUpgraded", true);
  return c.body(null, 204);
}
