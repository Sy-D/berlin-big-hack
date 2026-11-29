import { expect, test } from "@playwright/test";
import type { Browser, Page } from "@playwright/test";
import { renderers } from "../playwright.measure.config";

function percentile(values: number[], fraction: number) {
  const ordered = values.toSorted((left, right) => left - right);
  return Math.round(ordered[Math.ceil(ordered.length * fraction) - 1] ?? 0);
}

function captureTimings() {
  Math.random = () => 0.5;
  const timings: Window["timings"] = {
    ready: 0,
    lcp: 0,
    navigation: 0,
    inputs: [],
    results: [],
  };
  window.timings = timings;
  let navigationStart: number | undefined;
  let pendingInput: { start: number; previousStatus: string | null | undefined } | undefined;
  const statusSelector = '[role="status"]';
  const status = () => document.querySelector(statusSelector)?.textContent;

  new PerformanceObserver((list) => {
    const entry = list.getEntries().at(-1);
    if (entry instanceof LargestContentfulPaint && entry.element?.tagName === "IMG") {
      timings.lcp = entry.startTime;
    }
  }).observe({ type: "largest-contentful-paint", buffered: true });

  document.addEventListener(
    "click",
    (event) => {
      if (event.target instanceof Element && event.target.closest('a[href="/units"]')) {
        navigationStart = event.timeStamp;
      }
    },
    true,
  );
  document.addEventListener(
    "input",
    (event) => {
      const start = event.timeStamp;
      pendingInput = { start, previousStatus: status() };
      requestAnimationFrame(() => timings.inputs.push(performance.now() - start));
    },
    true,
  );
  new MutationObserver(() => {
    if (!timings.ready && document.querySelector("main h1")) {
      requestAnimationFrame((frame) => {
        timings.ready ||= frame;
      });
    }
    if (navigationStart !== undefined && status() === "Showing 1–50 of 2000 units") {
      const start = navigationStart;
      navigationStart = undefined;
      requestAnimationFrame(() => {
        timings.navigation = performance.now() - start;
      });
    }
    if (pendingInput && status() !== pendingInput.previousStatus) {
      const { start } = pendingInput;
      pendingInput = undefined;
      requestAnimationFrame(() => timings.results.push(performance.now() - start));
    }
  }).observe(document, { subtree: true, childList: true, characterData: true });
}

async function withColdPage<T>(
  browser: Browser,
  renderer: (typeof renderers)[number],
  run: (page: Page) => Promise<T>,
) {
  const context = await browser.newContext({ baseURL: `http://127.0.0.1:${renderer.port}` });
  try {
    const page = await context.newPage();
    const cdp = await context.newCDPSession(page);
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
    await page.addInitScript(captureTimings);
    return await run(page);
  } finally {
    await context.close();
  }
}

const edits = [
  { value: "0", status: "Showing 1–50 of 1271 units" },
  { value: "00", status: "Showing 1–50 of 128 units" },
  { value: "000", status: "Showing 1–11 of 11 units" },
  { value: "0001", status: "Showing 1–1 of 1 units" },
];

async function sample(browser: Browser, renderer: (typeof renderers)[number]) {
  const overview = await withColdPage(browser, renderer, async (page) => {
    const route = page.waitForResponse((response) =>
      /\/assets\/units\.index-/.test(response.url()),
    );
    const fixtures = page.waitForResponse((response) => /\/assets\/fixtures-/.test(response.url()));
    await page.goto("/app");
    await expect(page.locator("[data-renderer]")).toHaveAttribute("data-renderer", renderer.name);
    const link = page.getByRole("link", { name: "Browse units" });
    await page.waitForFunction(() => window.timings.ready > 0 && window.timings.lcp > 0);
    await link.hover();
    const [routeResponse, fixturesResponse] = await Promise.all([route, fixtures]);
    expect(routeResponse.ok()).toBe(true);
    expect(fixturesResponse.ok()).toBe(true);
    await Promise.all([routeResponse.finished(), fixturesResponse.finished()]);
    await link.click();
    await page.waitForFunction(() => window.timings.navigation > 0);
    return page.evaluate(() => window.timings);
  });

  const units = await withColdPage(browser, renderer, async (page) => {
    await page.goto("/units");
    const filter = page.getByRole("searchbox", { name: "Filter units" });
    const status = page.getByRole("status");
    await expect(status).toHaveText("Showing 1–50 of 2000 units");
    for (const [index, edit] of edits.entries()) {
      await filter.fill(edit.value);
      await expect(status).toHaveText(edit.status);
      await page.waitForFunction(
        (count) =>
          window.timings.inputs.length === count && window.timings.results.length === count,
        index + 1,
      );
    }
    return page.evaluate(() => window.timings);
  });
  return { overview, units };
}

test("@measure renderer timings", async ({ browser }) => {
  test.setTimeout(120_000);
  type Sample = Awaited<ReturnType<typeof sample>>;
  const reactDom: Sample[] = [];
  const redact: Sample[] = [];
  const measured = { "react-dom": reactDom, redact };

  for (let run = 0; run < 14; run++) {
    const order = run % 2 === 0 ? renderers : renderers.toReversed();
    for (const renderer of order) {
      const result = await sample(browser, renderer);
      if (run >= 2) measured[renderer.name].push(result);
    }
  }

  for (const { name } of renderers) {
    const runs = measured[name];
    const overview = runs.map((run) => run.overview.ready);
    const overviewLcp = runs.map((run) => run.overview.lcp);
    const units = runs.map((run) => run.units.ready);
    const warm = runs.map((run) => run.overview.navigation);
    const input = runs.flatMap((run) => run.units.inputs);
    const results = runs.flatMap((run) => run.units.results);
    expect(
      [...overview, ...overviewLcp, ...units, ...warm, ...input, ...results].every((ms) => ms > 0),
    ).toBe(true);
    process.stdout.write(
      `${JSON.stringify({
        renderer: name,
        overviewMedian: percentile(overview, 0.5),
        overviewLcpMedian: percentile(overviewLcp, 0.5),
        unitsMedian: percentile(units, 0.5),
        warmP75: percentile(warm, 0.75),
        inputP75: percentile(input, 0.75),
        resultsP75: percentile(results, 0.75),
      })}\n`,
    );
  }
});

declare global {
  interface Window {
    timings: {
      ready: number;
      lcp: number;
      navigation: number;
      inputs: number[];
      results: number[];
    };
  }
}
