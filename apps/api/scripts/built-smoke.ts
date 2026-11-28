import { strict as assert } from "node:assert";
import { randomBytes, randomUUID } from "node:crypto";
import { connect } from "@spare-key/db";
import { migrateAuth } from "@spare-key/db/migrate";
import { z } from "zod";

const databaseUrl = z.url().parse(process.env.AUTH_TEST_DATABASE_URL);
assert(new URL(databaseUrl).pathname.endsWith("_test"), "Use a dedicated test database");
const db = connect(databaseUrl);
try {
  await migrateAuth(db);
} finally {
  await db.$client.end();
}

const origin = "https://built.example.test";
const server = Bun.spawn([process.execPath, "dist/index.js"], {
  env: {
    DATABASE_URL: databaseUrl,
    PORT: "0",
    AUTH_ORIGIN: origin,
    AUTH_SECRET: randomBytes(48).toString("hex"),
    EDGE_IP_HEADER: "x-edge-client",
    VONAGE_APPLICATION_ID: randomUUID(),
    VONAGE_PRIVATE_KEY: "fixture",
  },
  stdout: "pipe",
  stderr: "inherit",
});
const deadline = setTimeout(() => server.kill("SIGKILL"), 10_000);
const output = server.stdout.getReader();
try {
  const decoder = new TextDecoder();
  let startup = "";
  let port: string | undefined;
  while (!port) {
    const chunk = await output.read();
    assert(!chunk.done, "The built API exited before it started listening");
    startup += decoder.decode(chunk.value, { stream: true });
    port = /http:\/\/[^\s/]+:(\d+)\/?\r?\n/.exec(startup)?.[1];
  }

  const seed = Bun.spawn([process.execPath, "run", "seed:demo"], {
    env: {
      DATABASE_URL: databaseUrl,
      DEMO_GUEST_A_PHONE: "+4915123456789",
      DEMO_GUEST_B_PHONE: "+4915123456790",
    },
    stdout: "pipe",
    stderr: "inherit",
  });
  const seeded = await new Response(seed.stdout).json();
  assert.equal(await seed.exited, 0, "Demo seed must succeed");
  const { unit4 } = z.object({ unit4: z.string().min(1) }).parse(seeded);

  const base = "http://127.0.0.1:" + port;
  const intake = await fetch(base + "/api/guest/cases", {
    method: "POST",
    headers: {
      Origin: origin,
      Authorization: "Bearer " + unit4,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ message: "No hot water" }),
    signal: AbortSignal.timeout(3000),
  });
  assert.equal(intake.status, 201, "Seeded guest must be able to report a case");
  z.object({ id: z.uuid(), status: z.literal("open") }).parse(await intake.json());
  const board = await fetch(base + "/api/ops/board", { signal: AbortSignal.timeout(3000) });
  assert.equal(board.status, 401, "The staff board must require a session");
  await board.body?.cancel();

  server.kill("SIGTERM");
  assert.equal(await server.exited, 0, "The API must shut down cleanly on SIGTERM");
  console.info("Built API smoke passed");
} finally {
  clearTimeout(deadline);
  server.kill("SIGKILL");
  await server.exited;
  await output.cancel();
}
