import assert from "node:assert/strict";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { createTavilyWebLookup, tavilyWebLookup } from "./tavily.js";
import { fakeWebLookup } from "./testing.js";
import type { WideEvent } from "./transport.js";

const config = { TAVILY_API_KEY: "fixture", TAVILY_TIMEOUT_MS: 1000 };
const silent = () => {};

test("Tavily search returns only validated untrusted HTTPS sources with nullable dates", async () => {
  const lookup = tavilyWebLookup(config, silent, async (url, init) => {
    assert.equal(String(url), "https://api.tavily.com/search");
    assert.equal(init?.method, "POST");
    assert.equal(init?.redirect, "error");
    assert.equal(new Headers(init?.headers).get("Authorization"), "Bearer fixture");
    assert.match(String(init?.body), /"include_published_date":true/);
    return Response.json({
      results: [
        {
          url: "https://status.example",
          title: "Status",
          content: "Incident",
          published_date: "Sat, 28 Nov 2026 12:00:00 GMT",
        },
        { url: "https://docs.example", title: "Docs", content: "Manual" },
        { url: "http://status.example", title: "Legacy", content: "Incident" },
      ],
    });
  });
  const results = await lookup.search(" outage ");
  assert.equal(results.length, 2);
  assert.deepEqual(results[0], {
    url: "https://status.example",
    title: "Status",
    content: "Incident",
    publishedAt: "2026-11-28T12:00:00.000Z",
    trust: "untrusted",
  });
  assert.equal(results[1]?.publishedAt, null);
  const fake = fakeWebLookup(new Map([["outage", results]]));
  assert.deepEqual(await fake.search("outage"), results);
});

test("Tavily aborts an overlarge streamed body before decoding", async () => {
  let cancelled = false;
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      controller.enqueue(new Uint8Array(80 * 1024));
    },
    cancel() {
      cancelled = true;
    },
  });
  const lookup = tavilyWebLookup(config, silent, async () => new Response(body));
  await assert.rejects(lookup.search("outage"), { code: "response_too_large" });
  assert.equal(cancelled, true);
});

test("Tavily never follows a redirect and sanitizes logged errors", async () => {
  const events: WideEvent[] = [];
  let calls = 0;
  const lookup = tavilyWebLookup(
    config,
    (event) => events.push(event),
    async () => {
      calls++;
      return Response.redirect("https://other.example", 307);
    },
  );
  await assert.rejects(lookup.search("private query"), { code: "upstream_failure" });
  assert.equal(calls, 1);
  assert.equal(events.length, 1);
  assert.doesNotMatch(JSON.stringify(events), /private query|other\.example|fixture/);
});

test("Tavily stops a stalled response and rejects malformed vendor data", async () => {
  const timeout = tavilyWebLookup({ ...config, TAVILY_TIMEOUT_MS: 10 }, silent, async (_, init) => {
    await delay(100, undefined, { signal: init?.signal ?? undefined });
    return Response.json({});
  });
  await assert.rejects(timeout.search("outage"), { code: "timeout" });
  const malformed = tavilyWebLookup(config, silent, async () => Response.json({ results: [{}] }));
  await assert.rejects(malformed.search("outage"), { code: "invalid_response" });
  assert.throws(() => createTavilyWebLookup({}), /Invalid configuration/);
});
