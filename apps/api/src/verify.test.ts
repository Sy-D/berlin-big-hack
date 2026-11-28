import { expect, spyOn, test } from "bun:test";
import { generateKeyPairSync, randomUUID } from "node:crypto";
import { vonage } from "./verify";

test("Vonage aborts a stalled verification request", async () => {
  const { privateKey } = generateKeyPairSync("rsa", {
    modulusLength: 2048,
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
    publicKeyEncoding: { type: "spki", format: "pem" },
  });
  const stalledRequest = (
    _url: Parameters<typeof fetch>[0],
    options?: Parameters<typeof fetch>[1],
  ) => {
    const signal = options?.signal;
    if (!signal) throw new Error("Missing cancellation signal");
    return new Promise<Response>((_resolve, reject) =>
      signal.addEventListener("abort", () => reject(new Error("verification timed out")), {
        once: true,
      }),
    );
  };
  const network = spyOn(globalThis, "fetch").mockImplementation(
    Object.assign(stalledRequest, { preconnect: fetch.preconnect }),
  );
  try {
    await expect(vonage(randomUUID(), privateKey).check(randomUUID(), "123456")).rejects.toThrow(
      "verification timed out",
    );
  } finally {
    network.mockRestore();
  }
}, 8000);
