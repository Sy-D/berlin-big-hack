import type { Page } from "@playwright/test";

declare global {
  interface Window {
    reportCspViolation?: (directive: string) => void;
  }
}

// The built app is served with the production CSP from deploy/gcp-vm/host/Caddyfile (scripts/serve.ts).
export async function watchConsole(page: Page) {
  const problems: string[] = [];
  page.on("console", (message) => {
    if (message.text().includes("Content Security Policy")) problems.push(message.text());
  });
  page.on("pageerror", (error) => problems.push(error.message));
  // A violation the page catches (zod's `new Function` probe) logs no CSP text, so the page reports every one itself,
  // as in scaffold.pw.ts.
  await page.exposeBinding("reportCspViolation", (_source, directive: string) => {
    problems.push(`CSP violation: ${directive}`);
  });
  await page.addInitScript(() => {
    document.addEventListener("securitypolicyviolation", (event) => {
      window.reportCspViolation?.(event.violatedDirective);
    });
  });
  return problems;
}
