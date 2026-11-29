import { expect, test } from "bun:test";
import { serverEvents } from "./sse";

function body(...chunks: string[]) {
  const encoder = new TextEncoder();
  return new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
      controller.close();
    },
  });
}

async function collect(stream: ReadableStream<Uint8Array>) {
  const events = [];
  for await (const event of serverEvents(stream)) events.push(event);
  return events;
}

test("events split across chunks arrive whole, and keepalives are skipped", async () => {
  const events = await collect(
    body(
      'event: board\ndata: {"groups"',
      ":{}}\n\n: keepalive\n\nevent: scope_wid",
      'ened\ndata: {"ticketId":"t1"}\n\n',
    ),
  );
  expect(events).toEqual([
    { event: "board", data: '{"groups":{}}' },
    { event: "scope_widened", data: '{"ticketId":"t1"}' },
  ]);
});

test("CRLF line endings, multi-line data and unnamed events follow the event-stream format", async () => {
  const events = await collect(body("data: first\r\ndata: second\r", "\n\r\nevent: x\r\n\r\n"));
  expect(events).toEqual([{ event: "message", data: "first\nsecond" }]);
});

test("a final event without the trailing blank line is still delivered", async () => {
  expect(await collect(body("event: ticket_linked\ndata: {}"))).toEqual([
    { event: "ticket_linked", data: "{}" },
  ]);
});
