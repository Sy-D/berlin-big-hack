import { readFile } from "node:fs/promises";
import { parseEnv } from "node:util";
import { createGradiumVoiceAdapter } from "@spare-key/integrations";
import type { VoiceAdapter, VoiceCloseReason, VoiceSession } from "@spare-key/integrations";

const origin = "https://voice-smoke.example";
const phrase = "The spare key is ready.";
const end = JSON.stringify({ type: "end_of_stream" });

function send(session: VoiceSession, frames: readonly string[]) {
  return frames.every((frame) => session.send(frame));
}

async function stream(adapter: VoiceAdapter, mode: "stt" | "tts", frames: readonly string[]) {
  const audio: Buffer[] = [];
  let textBytes = 0;
  const started = performance.now();
  const { promise, resolve } = Promise.withResolvers<VoiceCloseReason>();
  const result = adapter.open({
    userId: "voice-smoke",
    origin,
    mode,
    onEvent(event) {
      switch (event.type) {
        case "ready":
          return result.kind === "session" && send(result.session, frames);
        case "audio":
          audio.push(Buffer.from(event.audio, "base64"));
          break;
        case "text":
          textBytes += Buffer.byteLength(event.text.trim());
          break;
      }
      return true;
    },
    onClose: resolve,
  });
  const status = result.kind === "rejected" ? result.reason : await promise;
  const pcm = Buffer.concat(audio);
  const outputBytes = mode === "tts" ? pcm.length : textBytes;
  const ok = status === "ok" && outputBytes > 0;
  console.info(
    JSON.stringify({
      mode,
      status: status === "ok" && !ok ? "empty_output" : status,
      latency_ms: Math.round(performance.now() - started),
      output_bytes: outputBytes,
    }),
  );
  return { ok, pcm };
}

function sttFrames(pcm24k: Buffer): string[] {
  const samples = Math.floor(pcm24k.length / 6);
  const pcm16k = Buffer.alloc(samples * 4);
  // Resample the synthetic clip from 24 to 16 kHz in groups of three samples.
  for (let group = 0; group < samples; group++) {
    const first = pcm24k.readInt16LE(group * 6);
    const middle = pcm24k.readInt16LE(group * 6 + 2);
    const last = pcm24k.readInt16LE(group * 6 + 4);
    pcm16k.writeInt16LE(Math.round((2 * first + middle) / 3), group * 4);
    pcm16k.writeInt16LE(Math.round((middle + 2 * last) / 3), group * 4 + 2);
  }
  const frames: string[] = [];
  const chunkBytes = 2560; // 80 ms of mono PCM16 at 16 kHz.
  for (let offset = 0; offset < pcm16k.length; offset += chunkBytes) {
    const audio = pcm16k.subarray(offset, offset + chunkBytes).toString("base64");
    frames.push(JSON.stringify({ type: "audio", audio }));
  }
  return [...frames, end];
}

try {
  const env = parseEnv(await readFile(Bun.argv[2] ?? ".env", "utf8"));
  const adapter = createGradiumVoiceAdapter(
    {
      GRADIUM_API_KEY: env.GRADIUM_API_KEY,
      GRADIUM_VOICE_ID: env.GRADIUM_VOICE_ID ?? "Bla6SbVMczYnOhfK",
      GRADIUM_BROWSER_ORIGINS: origin,
    },
    () => {},
  );
  const tts = await stream(adapter, "tts", [JSON.stringify({ type: "text", text: phrase }), end]);
  if (!tts.ok || !(await stream(adapter, "stt", sttFrames(tts.pcm))).ok) process.exitCode = 1;
} catch {
  console.info(JSON.stringify({ status: "smoke_failed" }));
  process.exitCode = 1;
}
