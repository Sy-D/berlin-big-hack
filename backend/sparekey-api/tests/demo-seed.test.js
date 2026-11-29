import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import { openDatabase } from "../server/database.js";
import { createAuth } from "../server/auth.js";
import { createSpareKeyOps } from "../server/sparekey-ops.js";
import { createSpareKeyPublic } from "../server/sparekey-public.js";
import { createCalls } from "../server/calls.js";
import { DEMO_WORKER, seedDemo } from "../server/demo-seed.js";

// Presentation slide 05: Anna's heating report lands as a task in Klaus Becker's worker app.
test("after the demo seed, a guest's heating report is a task for Klaus in the worker app", async () => {
  const db = openDatabase({ DB_PATH: ":memory:" });
  let server;
  try {
    const env = { SPAREKEY_OFFICE_EMAIL: "office@sparekey.test" };
    const auth = await createAuth(db, env);
    const hooks = {};
    const ops = await createSpareKeyOps(db, auth, env, hooks);
    const publicAgent = await createSpareKeyPublic(db, { enabled: false }, env, hooks);
    const calls = await createCalls(db, auth);
    await seedDemo(db, env);
    await seedDemo(db, env); // running it again changes nothing
    const app = express();
    app.use(express.json());
    app.use("/api/auth", auth.router);
    app.use("/api", calls.router);
    app.use("/api/sparekey", ops);
    app.use("/api/sparekey-public", publicAgent);
    server = app.listen(0, "127.0.0.1");
    await new Promise((resolve) => server.once("listening", resolve));
    const base = `http://127.0.0.1:${server.address().port}`;
    const post = async (path, body) => {
      const response = await fetch(base + path, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      return {
        status: response.status,
        data: await response.json(),
        cookie: response.headers.get("set-cookie")?.split(";")[0],
      };
    };

    const report = await post("/api/sparekey-public/cases", {
      propertyCode: "LST-7304",
      guestName: "Anna",
      problem: "The heating is off again, the boiler shows F.28.",
    });
    assert.equal(report.status, 201);
    assert.equal(report.data.officeConnected, true);
    assert.equal(report.data.role, "Heating & HVAC");

    // Klaus signs in with the on-screen code (development) and sees the task as his.
    const started = await post("/api/auth/email/start", { email: DEMO_WORKER.email });
    const verified = await post("/api/auth/email/verify", {
      email: DEMO_WORKER.email,
      code: started.data.devCode,
    });
    assert.equal(verified.status, 200);
    const snapshot = await fetch(base + "/api/sparekey/snapshot?scope=worker", {
      headers: { cookie: verified.cookie },
    });
    const { issues } = await snapshot.json();
    const task = issues.find((issue) => issue.propertyCode === "LST-7304");
    assert.ok(task, "the report is in the worker app");
    assert.equal(task.workerHandle, DEMO_WORKER.handle);

    await assert.rejects(seedDemo(db, { ...env, NODE_ENV: "production" }), /local stacks only/);
  } finally {
    server?.close();
    db.close();
  }
});
