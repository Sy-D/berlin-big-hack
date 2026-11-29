export type ServerEvent = { event: string; data: string };

/**
 * Splits a `text/event-stream` body into events. Comment lines (keepalives) are skipped, multi-line
 * `data:` fields are joined with newlines and an event without a name is named `message`, as in the
 * HTML specification. The board uses `fetch` instead of `EventSource` so that it can tell a missing
 * session (401/403) apart from a dropped connection.
 */
export async function* serverEvents(body: ReadableStream<Uint8Array>): AsyncGenerator<ServerEvent> {
  const decoder = new TextDecoder();
  const reader = body.getReader();
  let buffer = "";
  try {
    while (true) {
      const chunk = await reader.read();
      // Normalise the whole buffer so a CRLF split across two chunks is still recognised.
      buffer = (buffer + decoder.decode(chunk.value, { stream: !chunk.done })).replaceAll(
        "\r\n",
        "\n",
      );
      const blocks = buffer.split("\n\n");
      buffer = chunk.done ? "" : (blocks.pop() ?? "");
      for (const block of blocks) {
        const parsed = parseBlock(block);
        if (parsed) yield parsed;
      }
      if (chunk.done) return;
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
}

function parseBlock(block: string): ServerEvent | undefined {
  let event = "message";
  const data: string[] = [];
  for (const line of block.split("\n")) {
    if (line === "" || line.startsWith(":")) continue;
    const colon = line.indexOf(":");
    const field = colon === -1 ? line : line.slice(0, colon);
    const value = colon === -1 ? "" : line.slice(colon + 1).replace(/^ /, "");
    if (field === "event") event = value;
    else if (field === "data") data.push(value);
  }
  return data.length === 0 ? undefined : { event, data: data.join("\n") };
}
