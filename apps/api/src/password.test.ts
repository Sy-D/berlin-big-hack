import { expect, test } from "bun:test";
import { createHash, randomUUID } from "node:crypto";
import { compromised } from "./password";

test("breach screening sends only the hash prefix and ignores zero-count padding", async () => {
  const candidate = randomUUID(),
    hash = createHash("sha1").update(candidate).digest("hex").toUpperCase();
  for (const count of [0, 3]) {
    const result = await compromised(candidate, async (url, options) => {
      expect(url).toBe("https://api.pwnedpasswords.com/range/" + hash.slice(0, 5));
      expect(new Headers(options.headers).get("Add-Padding")).toBe("true");
      expect(options.signal).toBeInstanceOf(AbortSignal);
      return new Response(hash.slice(5) + ":" + count);
    });
    expect(result).toBe(count > 0);
  }
});
test("breach screening fails open when HIBP is unavailable", async () => {
  expect(await compromised(randomUUID(), async () => new Response(null, { status: 503 }))).toBe(
    false,
  );
});
