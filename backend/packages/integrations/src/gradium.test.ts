import assert from "node:assert/strict";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { createGradiumVoiceAdapter, isAllowedVoiceOrigin } from "./gradium.js";
import type { VoiceCloseReason, VoiceEvent, VoiceOpenRequest } from "./gradium.js";
import { fakeVoiceAdapter } from "./testing.js";
import type { WideEvent } from "./transport.js";

const ready = '{"type":"ready","sample_rate":16000,"frame_size":1280}';
const end = '{"type":"end_of_stream"}';
const audio = '{"type":"audio","audio":"AAEC"}';

function callbacks(origin: string) {
  const received: VoiceEvent[] = [];
  const reasons: VoiceCloseReason[] = [];
  const request: VoiceOpenRequest = {
    userId: "private-user",
    origin,
    mode: "stt",
    onEvent(event) {
      received.push(event);
      return true;
    },
    onClose(reason) {
      reasons.push(reason);
    },
  };
  return { request, received, reasons };
}

test("Gradium gates STT on ready and releases the slot on end of stream", () => {
  const events: WideEvent[] = [];
  const { adapter, origin, wires } = fakeVoiceAdapter({ logger: (entry) => events.push(entry) });
  const { request, received, reasons } = callbacks(origin);
  const opened = adapter.open(request);
  assert.equal(opened.kind, "session");
  const wire = wires[0];
  assert.ok(wire);
  assert.equal(opened.session.send(audio), false);
  assert.deepEqual(adapter.open({ ...request, mode: "tts" }), {
    kind: "rejected",
    reason: "rate_limit",
  });
  wire.hooks.opened();
  assert.match(wire.frames[0] ?? "", /"input_format":"pcm_16000"/);
  wire.hooks.message(ready);
  assert.equal(opened.session.send(audio), true);
  assert.equal(opened.session.send('{"type":"flush","flush_id":1}'), true);
  assert.equal(opened.session.send('{"type":"text","text":"Unexpected"}'), false);
  assert.equal(opened.session.send(end), true);
  assert.equal(opened.session.send(audio), false);
  wire.hooks.message('{"type":"text","text":"Private transcript","start_s":0}');
  wire.hooks.message(end);
  assert.deepEqual(
    received.map(({ type }) => type),
    ["ready", "text", "end_of_stream"],
  );
  assert.deepEqual(reasons, ["ok"]);
  assert.equal(wire.terminated, true);
  assert.doesNotMatch(JSON.stringify(events), /Private transcript|private-user/);
  const next = adapter.open(request);
  assert.equal(next.kind, "session");
  next.session.close();
});

test("Gradium sends text and delivers TTS audio", () => {
  const { adapter, origin, wires } = fakeVoiceAdapter();
  const { request, received } = callbacks(origin);
  const opened = adapter.open({ ...request, mode: "tts" });
  assert.equal(opened.kind, "session");
  const wire = wires[0];
  assert.ok(wire);
  wire.hooks.opened();
  assert.match(wire.frames[0] ?? "", /"output_format":"pcm_24000"/);
  wire.hooks.message(ready);
  assert.equal(opened.session.send('{"type":"text","text":"Hello"}'), true);
  assert.equal(opened.session.send(audio), false);
  wire.hooks.message('{"type":"audio","audio":"AAEC","start_s":0,"stop_s":0.08}');
  assert.deepEqual(
    received.map(({ type }) => type),
    ["ready", "audio"],
  );
  opened.session.close();
});

test("Gradium refuses absent and unlisted browser origins before dialing", () => {
  const { adapter, origin, wires } = fakeVoiceAdapter();
  const { request } = callbacks(origin);
  assert.equal(isAllowedVoiceOrigin(origin, [origin]), true);
  for (const badOrigin of [
    null,
    "null",
    "http://app.example",
    "https://app.example/",
    "https://other.example",
  ]) {
    assert.deepEqual(adapter.open({ ...request, origin: badOrigin }), {
      kind: "rejected",
      reason: "origin",
    });
  }
  assert.equal(wires.length, 0);
  assert.throws(() => createGradiumVoiceAdapter({}), /Invalid configuration/);
});

test("Gradium allows only explicitly enabled and listed HTTP loopback origins with ports", () => {
  const env = { GRADIUM_API_KEY: "fixture", GRADIUM_VOICE_ID: "fixture-voice" };
  const localOrigins = ["http://localhost:5173", "http://127.0.0.1:5173"];
  for (const origin of localOrigins) {
    const config = { ...env, GRADIUM_BROWSER_ORIGINS: origin };
    assert.throws(() => createGradiumVoiceAdapter(config), /Invalid configuration/);
    const adapter = createGradiumVoiceAdapter({ ...config, GRADIUM_ALLOW_LOCAL_HTTP: "true" });
    assert.equal(isAllowedVoiceOrigin(origin, localOrigins), false);
    assert.equal(isAllowedVoiceOrigin(origin, localOrigins, true), true);
    assert.deepEqual(adapter.open(callbacks("http://localhost:5174").request), {
      kind: "rejected",
      reason: "origin",
    });
  }
  for (const configured of ["http://localhost:80", "http://127.0.0.1:80"]) {
    const browserOrigin = configured.replace(":80", "");
    assert.doesNotThrow(() =>
      createGradiumVoiceAdapter({
        ...env,
        GRADIUM_ALLOW_LOCAL_HTTP: "true",
        GRADIUM_BROWSER_ORIGINS: configured,
      }),
    );
    assert.equal(isAllowedVoiceOrigin(browserOrigin, [configured], true), true);
    assert.equal(isAllowedVoiceOrigin(configured, [browserOrigin], true), true);
    assert.equal(isAllowedVoiceOrigin(browserOrigin, [configured]), false);
  }
  for (const origin of [
    "http://localhost:65536",
    "http://localhost:5173/",
    "http://localhost:5173?query",
    "http://localhost.example:5173",
    "http://127.0.0.2:5173",
  ]) {
    assert.equal(isAllowedVoiceOrigin(origin, [origin], true), false);
    assert.throws(
      () =>
        createGradiumVoiceAdapter({
          ...env,
          GRADIUM_ALLOW_LOCAL_HTTP: "true",
          GRADIUM_BROWSER_ORIGINS: origin,
        }),
      /Invalid configuration/,
    );
  }
});

test("Gradium caps both frame directions in bytes", () => {
  const { adapter, origin, wires } = fakeVoiceAdapter();
  const { request, reasons } = callbacks(origin);
  const first = adapter.open(request);
  assert.equal(first.kind, "session");
  assert.equal(first.session.send("é".repeat(9000)), false);
  assert.equal(wires[0]?.terminated, true);
  const second = adapter.open(request);
  assert.equal(second.kind, "session");
  wires[1]?.hooks.message("é".repeat(9000));
  assert.equal(wires[1]?.terminated, true);
  assert.deepEqual(reasons, ["frame_too_large", "frame_too_large"]);
});

test("Gradium closes a stalled handshake and expires a ready session", async () => {
  const { adapter, origin, wires } = fakeVoiceAdapter({ readyTimeoutMs: 10, ttlMs: 30 });
  const { request, reasons } = callbacks(origin);
  assert.equal(adapter.open(request).kind, "session");
  await delay(20);
  assert.deepEqual(reasons, ["timeout"]);
  assert.equal(wires[0]?.terminated, true);
  assert.equal(adapter.open(request).kind, "session");
  wires[1]?.hooks.message(ready);
  await delay(50);
  assert.deepEqual(reasons, ["timeout", "expired"]);
  assert.equal(wires[1]?.terminated, true);
});
