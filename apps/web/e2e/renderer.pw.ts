import { expect, test } from "@playwright/test";

function percentile(values: number[], fraction: number) {
  const ordered = values.toSorted((left, right) => left - right);
  return Math.round(ordered[Math.ceil(ordered.length * fraction) - 1] ?? 0);
}

test("@measure renderer timings", async ({ browser, baseURL }) => {
  test.setTimeout(120_000);
  const overview: number[] = [];
  const units: number[] = [];
  const input: number[] = [];
  const warm: number[] = [];
  if (!baseURL) throw new Error("Missing benchmark base URL");
  for (let run = 0; run < 12; run++) {
    const context = await browser.newContext({ baseURL });
    try {
      const page = await context.newPage();
      const cdp = await context.newCDPSession(page);
      await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
      await page.addInitScript(() => {
        Math.random = () => 0.5;
        const timings: Window["timings"] = { ready: 0, navigation: 0, inputs: [] };
        window.timings = timings;
        let requestedAt = 0;
        document.addEventListener(
          "click",
          (event) => {
            if (event.target instanceof Element && event.target.closest('a[href="/units"]')) {
              requestedAt = event.timeStamp;
            }
          },
          true,
        );
        document.addEventListener(
          "input",
          (event) => {
            const start = event.timeStamp;
            requestAnimationFrame(() => timings.inputs.push(performance.now() - start));
          },
          true,
        );
        const observer = new MutationObserver(() => {
          if (!document.querySelector("main h1")) return;
          if (timings.ready && !requestedAt) return;
          if (requestedAt && document.querySelector("main h1")?.textContent !== "Units") return;
          const clickStart = requestedAt;
          requestedAt = 0;
          requestAnimationFrame(() => {
            if (!timings.ready) timings.ready = performance.now();
            if (clickStart) timings.navigation = performance.now() - clickStart;
          });
        });
        observer.observe(document, { subtree: true, childList: true });
      });

      await page.goto("/");
      await expect(page.getByRole("heading", { name: "Spare Key" })).toBeVisible();
      overview.push(await page.evaluate(() => window.timings.ready));

      const link = page.getByRole("link", { name: "Browse units" });
      const preload = page.waitForResponse((response) =>
        /\/assets\/units\.index-/.test(response.url()),
      );
      await link.hover();
      expect((await preload).ok()).toBe(true);
      await expect(page.getByRole("heading", { name: "Spare Key" })).toBeVisible();
      await link.click();
      await expect(page.getByRole("status")).toHaveText("Showing 1–50 of 2000 units");
      warm.push(await page.evaluate(() => window.timings.navigation));

      await cdp.send("Network.enable");
      await cdp.send("Network.setCacheDisabled", { cacheDisabled: true });
      await page.goto("/units");
      const filter = page.getByRole("searchbox", { name: "Filter units" });
      await expect(filter).toBeVisible();
      await expect(page.getByRole("status")).toHaveText("Showing 1–50 of 2000 units");
      units.push(await page.evaluate(() => window.timings.ready));
      await filter.pressSequentially("Apartment 1999", { delay: 30 });
      await expect(page.getByRole("status")).toHaveText("Showing 1–1 of 1 units");
      const samples = await page.evaluate(() => window.timings.inputs);
      expect(samples).toHaveLength("Apartment 1999".length);
      input.push(...samples);
    } finally {
      await context.close();
    }
  }

  expect([...overview, ...units, ...input, ...warm].every((value) => value > 0)).toBe(true);
  process.stdout.write(
    `${JSON.stringify({
      overviewMedian: percentile(overview, 0.5),
      unitsMedian: percentile(units, 0.5),
      warmP75: percentile(warm, 0.75),
      inputP75: percentile(input, 0.75),
    })}\n`,
  );
});

declare global {
  interface Window {
    timings: { ready: number; navigation: number; inputs: number[] };
  }
}
