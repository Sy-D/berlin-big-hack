import { queuedCaseEventWriter } from "./clickhouse.js";
import type { CaseEvent } from "./clickhouse.js";
import { structuredGenerator } from "./gemini.js";
import type { GenerateText } from "./gemini.js";
import { voiceAdapter } from "./gradium.js";
import type { DialVoice } from "./gradium.js";
import { webSourceSchema } from "./tavily.js";
import type { WebLookup, WebSource } from "./tavily.js";
import type { IntegrationLogger } from "./transport.js";

export function fakeStructuredGenerator(
  generateText: GenerateText,
  { timeoutMs = 1000, logger = () => {} }: { timeoutMs?: number; logger?: IntegrationLogger } = {},
) {
  return structuredGenerator({
    generateText,
    model: "fake",
    maxOutputTokens: 1024,
    timeoutMs,
    logger,
  });
}

export function fakeWebLookup(results: ReadonlyMap<string, readonly WebSource[]>): WebLookup {
  return {
    async search(query) {
      return webSourceSchema.array().parse(results.get(query.trim()) ?? []);
    },
  };
}

export function fakeCaseEventWriter({
  capacity = 256,
  logger = () => {},
}: { capacity?: number; logger?: IntegrationLogger } = {}) {
  const rows: CaseEvent[] = [];
  let reachable = true;
  const writer = queuedCaseEventWriter({
    capacity,
    timeoutMs: 1000,
    logger,
    sink: {
      async insert(batch) {
        if (!reachable) throw new Error("simulated outage");
        rows.push(...batch);
      },
      async close() {},
    },
  });
  return {
    writer,
    rows,
    setReachable(value: boolean) {
      reachable = value;
    },
  };
}

export function fakeVoiceAdapter(
  options: {
    origins?: string[];
    readyTimeoutMs?: number;
    ttlMs?: number;
    logger?: IntegrationLogger;
  } = {},
) {
  const origin = "https://app.example";
  const wires: Array<{
    mode: Parameters<DialVoice>[0];
    hooks: Parameters<DialVoice>[1];
    frames: string[];
    terminated: boolean;
  }> = [];
  const adapter = voiceAdapter({
    origins: options.origins ?? [origin],
    voiceId: "fake-voice",
    maxPerUser: 1,
    maxTotal: 2,
    readyTimeoutMs: options.readyTimeoutMs ?? 1000,
    ttlMs: options.ttlMs ?? 5000,
    logger: options.logger ?? (() => {}),
    dial(mode, hooks) {
      const wire = { mode, hooks, frames: new Array<string>(), terminated: false };
      wires.push(wire);
      return {
        send(frame) {
          if (wire.terminated) return false;
          wire.frames.push(frame);
          return true;
        },
        terminate() {
          wire.terminated = true;
        },
      };
    },
  });
  return { adapter, origin, wires };
}
