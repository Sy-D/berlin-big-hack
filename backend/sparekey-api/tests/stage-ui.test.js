import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createApp } from "../server/app.js";
import { openDatabase } from "../server/database.js";

const PAGES = [
  "sparekey-app.html",
  "sparekey-guest.html",
  "sparekey-staff.html",
  "sparekey.html",
  "sparekey-office-login.html",
];
const read = (file) => readFileSync(new URL("../public/" + file, import.meta.url), "utf8");

// The production CSP sets style-src-attr 'none' and allows only hashed or same-origin stylesheets.
test("every Poppy page renders under the production CSP and loads the Arbio tokens first", async () => {
  const { app, automation, db } = await createApp(
    { DB_PATH: ":memory:" },
    { serverless: true, openDatabase },
  );
  const http = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => http.once("listening", resolve));
  try {
    const base = "http://127.0.0.1:" + http.address().port;
    const assets = new Set();
    for (const page of PAGES) {
      const html = read(page);
      assert.ok(!/<style[\s>]/i.test(html), `${page} has an inline <style> block`);
      assert.ok(!/\sstyle\s*=/i.test(html), `${page} has an inline style attribute`);
      const sheets = [...html.matchAll(/<link rel="stylesheet" href="([^"]+)"/g)].map(
        (match) => match[1],
      );
      assert.deepEqual(
        sheets.slice(0, 2),
        ["/sparekey-app.css", "/sparekey-ui.css"],
        `${page} must load tokens, then shared components`,
      );
      for (const match of html.matchAll(/(?:href|src)="(\/[^"?#]+\.(?:css|js|svg|webmanifest))"/g))
        assets.add(match[1]);
    }
    for (const match of read("sparekey-app.css").matchAll(/url\("(\/fonts\/[^"]+)"\)/g))
      assets.add(match[1]);
    assert.ok(
      [...assets].some((path) => path.endsWith(".woff2")),
      "fonts are self-hosted",
    );
    for (const path of assets) {
      const response = await fetch(base + path);
      assert.equal(response.status, 200, `${path} is served`);
    }
    for (const file of [
      "sparekey-app.js",
      "sparekey-staff.js",
      "sparekey-guest.js",
      "sparekey-crm.js",
      "sparekey-calendar.js",
      "sparekey-voice-ring.js",
      "sparekey-worker-map.js",
      "sparekey-office-login.js",
    ]) {
      assert.ok(
        !/\sstyle\s*=\s*["'`]|setAttribute\(\s*['"]style/.test(read(file)),
        `${file} renders an inline style attribute`,
      );
    }
  } finally {
    automation.stop();
    await new Promise((resolve) => http.close(resolve));
    db.close();
  }
});
