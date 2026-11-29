import { expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { createSmtpMailTransport } from "./mail";

const envSchema = z.object({
  SMTP_HOST: z.literal("127.0.0.1"),
  SMTP_FROM: z.email(),
  ON_CALL_EMAIL: z.email(),
  MAILPIT_URL: z.url({ protocol: /^http$/, hostname: /^127\.0\.0\.1$/ }),
});
const searchResult = z.object({ messages: z.array(z.object({ ID: z.string() })) });
const receivedMessage = z.object({
  Subject: z.string(),
  From: z.object({ Address: z.string() }),
  To: z.array(z.object({ Address: z.string() })),
  Text: z.string(),
});

async function getJson(url: URL) {
  const response = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(2000) });
  expect(response.status).toBe(200);
  return response.json();
}

test("SMTP mail reaches the on-call recipient in Mailpit", async () => {
  const env = envSchema.parse(process.env);
  const subject = `Spare Key mail check ${randomUUID()}`;
  const message = { to: env.ON_CALL_EMAIL, subject, text: "Local mail delivery check." };
  await createSmtpMailTransport().send(message);

  const search = new URL("/api/v1/search", env.MAILPIT_URL);
  search.searchParams.set("query", `subject:"${subject}"`);
  const { messages } = searchResult.parse(await getJson(search));
  expect(messages).toHaveLength(1);
  const id = z.string().parse(messages[0]?.ID);
  const url = new URL(`/api/v1/message/${encodeURIComponent(id)}`, env.MAILPIT_URL);
  const received = receivedMessage.parse(await getJson(url));
  expect(received.Subject).toBe(subject);
  expect(received.From.Address).toBe(env.SMTP_FROM);
  expect(received.To.map(({ Address }) => Address)).toEqual([message.to]);
  expect(received.Text.trim()).toBe(message.text);
}, 20_000);
