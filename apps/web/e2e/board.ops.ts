import { readFile } from "node:fs/promises";
import { AxeBuilder } from "@axe-core/playwright";
import { base32 } from "@better-auth/utils/base32";
import { createOTP } from "@better-auth/utils/otp";
import { expect, test as base } from "@playwright/test";
import type { APIRequestContext, Locator, Page } from "@playwright/test";
import { z } from "zod";
import { credentialsFile, credentialsSchema, opsOrigin, technicianName } from "../scripts/ops-e2e";
import { csp } from "../scripts/serve";

/** The value shown for a term in a ticket card's description list, such as Scope or Assignee. */
function field(card: Locator, term: string) {
  return card.getByRole("term").filter({ hasText: term }).locator("xpath=following-sibling::dd[1]");
}

const credentials = async () =>
  credentialsSchema.parse(JSON.parse(await readFile(credentialsFile, "utf8")));

async function checkAccessibility(page: Page) {
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(results.violations).toEqual([]);
}

/** Signs in through the real login and TOTP endpoints, so the browser holds the session cookie. */
async function signIn(page: Page) {
  const { email, password, totpSecret } = await credentials();
  const code = await createOTP(base32.decode(totpSecret)).totp();
  const statuses = await page.evaluate(
    async (body) => {
      const headers = { "Content-Type": "application/json" };
      const login = await fetch("/auth/login", {
        method: "POST",
        headers,
        body: JSON.stringify({ email: body.email, password: body.password }),
      });
      const totp = await fetch("/auth/verify/totp", {
        method: "POST",
        headers,
        body: JSON.stringify({ code: body.code }),
      });
      return [login.status, totp.status];
    },
    { email, password, code },
  );
  expect(statuses).toEqual([200, 200]);
}

const caseProjection = z.object({ id: z.uuid() });

/** A guest reports a problem the way the guest app does: bearer token, same origin. */
async function report(request: APIRequestContext, token: string, message: string) {
  const response = await request.post("/api/guest/cases", {
    headers: { Authorization: `Bearer ${token}`, Origin: opsOrigin },
    data: { message },
  });
  expect(response.status()).toBe(201);
  return caseProjection.parse(await response.json()).id;
}

const test = base.extend<{ allowedFailures: string[] }>({
  allowedFailures: [[], { option: true }],
  page: async ({ page, allowedFailures }, use) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("console", (message) => {
      if (message.type() !== "error") return;
      const { pathname } = new URL(message.location().url || opsOrigin);
      if (!allowedFailures.includes(pathname)) errors.push(message.text());
    });
    page.on("response", (response) => {
      const { pathname } = new URL(response.url());
      if (response.status() >= 400 && !allowedFailures.includes(pathname)) {
        errors.push(`${response.status()} ${pathname}`);
      }
    });
    await page.addInitScript(() => {
      // Keep the 10 % vitals sample out of the run so every request is one the test expects.
      Math.random = () => 0.5;
      document.addEventListener("securitypolicyviolation", (event) => {
        document.documentElement.dataset.cspViolation = event.violatedDirective;
      });
    });
    await use(page);
    await expect(page.locator("[data-csp-violation]")).toHaveCount(0);
    expect(errors).toEqual([]);
  },
});

test.describe("without a session", () => {
  test.use({ allowedFailures: ["/auth/protected"] });

  test("the board redirects to sign-in", async ({ page }) => {
    await page.goto("/ops");
    await expect(page).toHaveURL(`${opsOrigin}/sign-in`);
  });
});

test("an operator sees reports arrive live, approves the widening and the scope persists", async ({
  page,
  request,
}) => {
  const { guestA, guestB } = await credentials();
  await page.goto("/");
  await signIn(page);
  const response = await page.goto("/ops");
  expect(response?.headers()["content-security-policy"]).toBe(csp);
  await expect(page.getByRole("heading", { name: "Operator board", level: 1 })).toBeVisible();
  await expect(page.getByRole("status").filter({ hasText: "Live" })).toBeVisible();

  const operations = page.getByRole("region", { name: /^Needs operations/ });
  const approvals = page.getByRole("region", { name: /^Approvals/ });
  await expect(operations.getByText("Nothing is waiting on operations.")).toBeVisible();
  await expect(approvals.getByText("No proposals are waiting for a decision.")).toBeVisible();

  // Guest A (unit 4) reports. The card appears without a reload, scoped to the unit.
  await report(request, guestA, "No hot water in the shower since this morning");
  const card = operations.getByRole("article");
  await expect(card).toHaveCount(1);
  await expect(field(card, "Scope")).toHaveText("Unit 4");
  await expect(
    card.getByText("Unit 4: No hot water in the shower since this morning"),
  ).toBeVisible();
  // Reasons are plain text: no playbook step IDs or scope enums reach the operator.
  await expect(card.getByText(/^because: /)).toHaveText(
    "because: The playbook chose to open a maintenance ticket.",
  );
  await expect(field(card, "Owner")).toHaveText("maintenance");
  const building = page.getByRole("img", { name: "Illustrative cutaway of the demo building" });
  await expect(building).toHaveAccessibleDescription(/Unit 4 reported the problem\..*not in scope/);
  await checkAccessibility(page);

  // Guest B (unit 7) reports the same category. The ticket does not widen on its own: the
  // system proposes it and waits for the operator.
  await report(request, guestB, "The water is cold");
  const proposal = approvals.getByRole("article", {
    name: "Treat this as one problem in 2 units",
  });
  await expect(proposal).toBeVisible();
  await expect(proposal.getByText(/^because: /)).toHaveText(
    "because: Two units in the same building reported the same category within 1 minute.",
  );
  await expect(proposal.getByText("The water is cold")).toBeVisible();
  await expect(field(card, "Scope")).toHaveText("Unit 4");
  await checkAccessibility(page);

  // On a narrow screen the pending decision comes before the ticket columns.
  await page.setViewportSize({ width: 390, height: 844 });
  const proposalBox = await proposal.boundingBox();
  const columnBox = await operations.boundingBox();
  expect(proposalBox?.y).toBeLessThan(columnBox?.y ?? 0);
  await page.setViewportSize({ width: 1440, height: 1000 });

  const decision = page.waitForResponse(
    (result) => result.url().endsWith("/decision") && result.request().method() === "POST",
  );
  await proposal.getByRole("button", { name: "Approve" }).click();
  expect((await decision).status()).toBe(200);
  await expect(proposal).toHaveCount(0);
  await expect(field(card, "Scope")).toHaveText("Units 4 and 7");
  await expect(building).toHaveAccessibleDescription(
    "Units 4 and 7 reported the problem. The shared riser serving units 1, 4 and 7 is in scope. Illustrative layout of the demo building, not to scale.",
  );
  await checkAccessibility(page);

  // The decision is stored, not just shown: a reload rebuilds the same board from the API.
  await page.reload();
  await expect(field(card, "Scope")).toHaveText("Units 4 and 7");
  await expect(approvals.getByText("No proposals are waiting for a decision.")).toBeVisible();

  // The operator hands the job to the technician: the card moves to the technician column and
  // names them as the assignee.
  await expect(card.getByRole("button", { name: "Assign to me" })).toBeVisible();
  await card.getByRole("button", { name: `Assign to ${technicianName}` }).click();
  const technician = page.getByRole("region", { name: /^With technician/ });
  const assigned = technician.getByRole("article");
  await expect(assigned).toHaveCount(1);
  await expect(field(assigned, "Assignee")).toHaveText(technicianName);
  await expect(field(assigned, "Scope")).toHaveText("Units 4 and 7");
  await expect(assigned.getByRole("button", { name: `Assign to ${technicianName}` })).toHaveCount(
    0,
  );
  await expect(operations.getByRole("article")).toHaveCount(0);
  await checkAccessibility(page);
});
