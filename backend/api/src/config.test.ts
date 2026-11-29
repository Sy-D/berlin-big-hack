import { expect, test } from "bun:test";
import { randomUUID, randomBytes } from "node:crypto";
import { configSchema } from "./config";
test("the server validates the trusted edge header and daily quotas at startup", () => {
  const env = {
    DATABASE_URL: "postgresql://localhost/example",
    AUTH_ORIGIN: "https://example.test",
    AUTH_SECRET: randomBytes(32).toString("hex"),
    EDGE_IP_HEADER: "x-edge-client",
    VONAGE_APPLICATION_ID: randomUUID(),
    VONAGE_PRIVATE_KEY: "fixture",
  };
  expect(configSchema.parse(env).SMS_GLOBAL_CAP).toBe(100);
  for (const header of ["forwarded", "x-forwarded-for", "x-client,xff"])
    expect(configSchema.safeParse({ ...env, EDGE_IP_HEADER: header }).success).toBe(false);
  expect(configSchema.safeParse({ ...env, SMS_GLOBAL_CAP: "0" }).success).toBe(false);
  expect(configSchema.parse({ ...env, STAFF_2FA_MOCK_CODE: "123456" }).STAFF_2FA_MOCK_CODE).toBe(
    "123456",
  );
  for (const bad of ["12345", "1234567", "abcdef", ""])
    expect(configSchema.safeParse({ ...env, STAFF_2FA_MOCK_CODE: bad }).success).toBe(false);
});
