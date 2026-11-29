import { readFile } from "node:fs/promises";
import { base32 } from "@better-auth/utils/base32";
import { createOTP } from "@better-auth/utils/otp";
import { expect } from "@playwright/test";
import { z } from "zod";
import type { Page } from "@playwright/test";
import { authOrigin, credentialsFile, credentialsSchema, guestCode } from "../scripts/auth-e2e";
import { checkAccessibility, test } from "./auth-fixture";

const credentials = async () =>
  credentialsSchema.parse(JSON.parse(await readFile(credentialsFile, "utf8")));

// The API accepts each 30-second step once per account and tolerates one step of drift either
// way. The current and the next step are handed out; the previous one could fall out of the
// window while the request is on its way. A third code in one window waits for the next.
const lastStep = new Map<string, number>();
const now = () => Math.floor(Date.now() / 30_000);
async function freshCode(totpSecret: string) {
  const step = Math.max(now(), (lastStep.get(totpSecret) ?? 0) + 1);
  while (step > now() + 1) await new Promise((resolve) => setTimeout(resolve, 500));
  lastStep.set(totpSecret, step);
  return createOTP(base32.decode(totpSecret)).hotp(step);
}

const sessionState = (page: Page) =>
  page.evaluate(async () => {
    const response = await fetch("/auth/session");
    return response.ok ? response.json() : response.status;
  });

async function enterPassword(page: Page, account: { email: string; password: string }) {
  await page.getByLabel("Email").fill(account.email);
  await page.getByLabel("Password").fill(account.password);
  await page.getByRole("button", { name: "Continue" }).click();
}

async function signIn(
  page: Page,
  account: { email: string; password: string; totpSecret: string },
) {
  await enterPassword(page, account);
  await expect(page.getByRole("heading", { name: "Enter your code" })).toBeVisible();
  await page.getByLabel("Authenticator code").fill(await freshCode(account.totpSecret));
  await page.getByRole("button", { name: "Verify" }).click();
}

// A signed-out visit asks for the session and gets a 401; that is the expected answer.
test.use({ allowedFailures: ["/auth/session"] });

test("staff sign in with password and authenticator code and land on the redirect target", async ({
  page,
}) => {
  const { staff } = await credentials();
  await page.goto("/sign-in?redirect=/units");
  await expect(page.getByRole("heading", { name: "Log in" })).toBeVisible();
  await expect(page.getByLabel("Email")).toBeFocused();
  await checkAccessibility(page);

  await enterPassword(page, staff);
  const code = page.getByLabel("Authenticator code");
  await expect(code).toBeFocused();
  await expect(code).toHaveAttribute("inputmode", "numeric");
  await expect(code).toHaveAttribute("autocomplete", "one-time-code");
  expect(await sessionState(page)).toEqual({ state: "mfa_pending" });
  await checkAccessibility(page);

  // A pasted code with a space is accepted as its six digits.
  const digits = await freshCode(staff.totpSecret);
  await code.fill(`${digits.slice(0, 3)} ${digits.slice(3)}`);
  await expect(code).toHaveValue(digits);
  await page.getByRole("button", { name: "Verify" }).click();

  await expect(page).toHaveURL(`${authOrigin}/units`);
  await expect(page.getByRole("heading", { name: "Units" })).toBeVisible();
  expect(await sessionState(page)).toEqual({ state: "full" });

  // Already signed in: the sign-in page passes straight through, with the same redirect check.
  await page.goto("/sign-in?redirect=/units/unit-1");
  await expect(page).toHaveURL(`${authOrigin}/units/unit-1`);
  await page.goto(`/sign-in?redirect=${encodeURIComponent("https://evil.example/")}`);
  await expect(page).toHaveURL(`${authOrigin}/ops`);
});

for (const target of ["https://evil.example/ops", "//evil.example/ops"]) {
  test(`an open-redirect target is rejected after sign-in: ${target}`, async ({ page }) => {
    const { staff } = await credentials();
    const requests: string[] = [];
    page.on("request", (request) => requests.push(new URL(request.url()).origin));
    await page.goto(`/sign-in?redirect=${encodeURIComponent(target)}`);
    await signIn(page, staff);
    // The default target, on this origin. No request ever left for the other host.
    await expect(page).toHaveURL(`${authOrigin}/ops`);
    expect(await sessionState(page)).toEqual({ state: "full" });
    expect(new Set(requests)).toEqual(new Set([authOrigin]));
  });
}

test.describe("refused sign-ins", () => {
  test.use({ allowedFailures: ["/auth/session", "/auth/login", "/auth/verify/totp"] });

  test("a wrong password shows an error at the field and no session is opened", async ({
    page,
  }) => {
    const { staff } = await credentials();
    await page.goto("/sign-in");
    await enterPassword(page, { email: staff.email, password: "not-the-password" });
    await expect(page.getByRole("alert")).toHaveText(/email and password don't match/);
    await expect(page.getByLabel("Password")).toHaveAttribute("aria-invalid", "true");
    await expect(page).toHaveURL(`${authOrigin}/sign-in`);
    expect(await sessionState(page)).toBe(401);
    await checkAccessibility(page);
  });

  test("a wrong authenticator code stays on the code step with an error", async ({ page }) => {
    const { staff } = await credentials();
    await page.goto("/sign-in?redirect=/units");
    await enterPassword(page, staff);
    const code = page.getByLabel("Authenticator code");
    const right = await freshCode(staff.totpSecret);
    await code.fill(right === "000000" ? "111111" : "000000");
    await page.getByRole("button", { name: "Verify" }).click();

    await expect(page.getByRole("alert")).toHaveText(/That code didn't work/);
    await expect(page.getByRole("heading", { name: "Enter your code" })).toBeVisible();
    await expect(code).toHaveValue("");
    await expect(code).toBeFocused();
    await expect(code).toHaveAttribute("aria-invalid", "true");
    await expect(page).toHaveURL(`${authOrigin}/sign-in?redirect=/units`);
    expect(await sessionState(page)).toEqual({ state: "mfa_pending" });
    await checkAccessibility(page);

    // The step still works: the right code completes the sign-in.
    await code.fill(right);
    await page.getByRole("button", { name: "Verify" }).click();
    await expect(page).toHaveURL(`${authOrigin}/units`);
  });
});

test.describe("without the script", () => {
  // The static test server has no handler for the form post and answers 404.
  test.use({ allowedFailures: ["/auth/session", "/sign-in"] });

  test("a native form submit, as before hydration, keeps the credentials out of the URL", async ({
    page,
  }) => {
    const { staff } = await credentials();
    await page.goto("/sign-in?redirect=/units");
    await page.getByLabel("Email").fill(staff.email);
    await page.getByLabel("Password").fill(staff.password);
    const submitted = page.waitForRequest((request) => request.isNavigationRequest());
    // form.submit() skips the submit handler: this is what the browser does when the script
    // has not attached yet.
    await page.locator("form").evaluate((form: HTMLFormElement) => form.submit());
    const request = await submitted;

    expect(request.method()).toBe("POST");
    expect(request.postData()).toContain("password=");
    for (const url of [request.url(), page.url()]) {
      expect(url).not.toContain(staff.password);
      expect(url).not.toContain(encodeURIComponent(staff.email));
      expect(url).not.toMatch(/password|email/);
    }
  });
});

test("an account without an authenticator sets one up at first sign-in", async ({ page }) => {
  const { invited } = await credentials();
  await page.goto("/sign-in?redirect=/units");
  await enterPassword(page, invited);
  await expect(page.getByRole("heading", { name: "Set up your authenticator" })).toBeVisible();
  await expect(page.getByRole("img", { name: "QR code for your authenticator app" })).toBeVisible();
  await checkAccessibility(page);

  await page.getByText("Can't scan? Enter the key by hand").click();
  const totpSecret = await page.locator("details p").innerText();
  await page.getByLabel("Authenticator code").fill(await freshCode(totpSecret));
  await page.getByRole("button", { name: "Turn on" }).click();

  await expect(page.getByRole("heading", { name: "Save your backup codes" })).toBeVisible();
  await expect(page.getByRole("list", { name: "Backup codes" }).getByRole("listitem")).toHaveCount(
    10,
  );
  await checkAccessibility(page);
  await page.getByRole("button", { name: "I saved them, continue" }).click();
  await expect(page).toHaveURL(`${authOrigin}/units`);
  expect(await sessionState(page)).toEqual({ state: "full" });

  // The new authenticator is what the next sign-in asks for.
  await page.evaluate(() => fetch("/auth/logout", { method: "POST", body: "{}" }));
  await page.goto("/sign-in?redirect=/units");
  await signIn(page, { ...invited, totpSecret });
  await expect(page).toHaveURL(`${authOrigin}/units`);
});

test.describe("key box step-up", () => {
  test.use({ allowedFailures: ["/auth/session", "/api/tech/tickets/:id/key-box"] });

  test("a fresh code shows the key box code for 60 seconds, then hides it and restores focus", async ({
    page,
  }) => {
    const { technician, ticketId, unitId, keyBoxCode } = await credentials();
    await page.clock.install();
    await page.goto("/sign-in?redirect=/units");
    await signIn(page, technician);
    await expect(page).toHaveURL(`${authOrigin}/units`);

    await page.goto(`/proto/auth/key-box?ticket=${ticketId}&unit=${unitId}`);
    const trigger = page.getByRole("button", { name: "Show key box code" });
    await trigger.click();
    const dialog = page.getByRole("dialog", { name: "Confirm it's you" });
    const code = dialog.getByLabel("Authenticator code");
    await expect(code).toBeFocused();
    await checkAccessibility(page);

    await code.fill("000000");
    await dialog.getByRole("button", { name: "Show key box code" }).click();
    await expect(dialog.getByRole("alert")).toHaveText(/That code didn't work/);
    await expect(page.getByText(keyBoxCode)).toHaveCount(0);

    await code.fill(await freshCode(technician.totpSecret));
    await dialog.getByRole("button", { name: "Show key box code" }).click();
    const released = page.getByRole("dialog", { name: "Key box, Unit 4" });
    await expect(released.getByText(keyBoxCode, { exact: true })).toBeVisible();
    await expect(released.getByRole("timer")).toHaveText(/Hides in 0:(60|5\d)|Hides in 1:00/);
    await checkAccessibility(page);

    await page.clock.fastForward(45_000);
    await expect(released.getByRole("timer")).toHaveText(/Hides in 0:1\d/);
    await expect(released.getByText(keyBoxCode, { exact: true })).toBeVisible();
    await page.clock.fastForward(16_000);

    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.getByText(keyBoxCode)).toHaveCount(0);
    await expect(trigger).toBeFocused();
    await expect(page.getByRole("status")).toHaveText(/The code is hidden again/);
  });
});

test.describe("guest verification", () => {
  test.use({ allowedFailures: ["/auth/session", "/guest/verify/key-box"] });

  test("a guest picks WhatsApp, mistypes once and gets the key box code", async ({ page }) => {
    const { guestToken, keyBoxCode } = await credentials();
    await page.goto(`/proto/auth/guest?guest=${guestToken}`);
    await expect(page.getByRole("heading", { name: "Confirm it's you" })).toBeVisible();
    await expect(page.getByText("+49 •••• 007")).toBeVisible();
    // The booking's own channel is preselected; the guest may switch.
    await expect(page.getByRole("radio", { name: "WhatsApp" })).toBeChecked();
    await page.getByRole("radio", { name: "SMS" }).check();
    await page.getByRole("radio", { name: "WhatsApp" }).check();
    await checkAccessibility(page);
    await page.getByRole("button", { name: "Send code" }).click();

    await expect(page.getByText(/We sent it by WhatsApp/)).toBeVisible();
    const code = page.getByLabel("Code", { exact: true });
    await expect(code).toHaveAttribute("autocomplete", "one-time-code");
    await expect(page.getByRole("button", { name: /Send a new code in 0:\d\d/ })).toBeDisabled();
    await checkAccessibility(page);
    await code.fill("000000");
    await page.getByRole("button", { name: "Verify" }).click();
    await expect(page.getByRole("alert")).toHaveText(/You have 2 tries left/);

    await code.fill(guestCode);
    await page.getByRole("button", { name: "Verify" }).click();
    await expect(page.getByRole("heading", { name: "Your key box code" })).toBeVisible();
    await expect(page.getByText(keyBoxCode, { exact: true })).toBeVisible();
    await checkAccessibility(page);
  });

  test("a new code can be requested after 30 seconds, and cancel returns to the channel choice", async ({
    page,
  }) => {
    // Demo data: the API only cancels a code that is 30 real seconds old.
    await page.clock.install();
    await page.goto("/proto/auth/guest");
    await page.getByRole("button", { name: "Send code" }).click();
    await page.clock.fastForward(1000);
    const resend = page.getByRole("button", { name: /Send a new code/ });
    await expect(resend).toBeDisabled();
    await page.clock.fastForward(31_000);
    await expect(resend).toHaveText("Send a new code");
    await resend.click();
    await page.clock.fastForward(1000);
    await expect(page.getByRole("status")).toHaveText("New code sent by SMS.");
    await expect(page.getByRole("button", { name: /Send a new code in 0:\d\d/ })).toBeDisabled();

    await page.getByRole("button", { name: "Cancel" }).click();
    await expect(page.getByRole("heading", { name: "Confirm it's you" })).toBeVisible();
    await expect(page.getByRole("radio", { name: "SMS" })).toBeChecked();
  });
});

test.describe("guest cancel", () => {
  // The refused cancel answers 409.
  test.use({ allowedFailures: ["/auth/session", "/guest/step-up/cancel"] });

  test("Cancel is refused in a code's first 30 seconds, the code still works, and Cancel works after them", async ({
    page,
  }) => {
    const { guestToken, keyBoxCode } = await credentials();
    const started = z.object({ id: z.uuid() });
    async function sendCode() {
      const response = page.waitForResponse((r) => r.url().endsWith("/guest/step-up/start"));
      await page.getByRole("button", { name: "Send code" }).click();
      return started.parse(await (await response).json()).id;
    }
    const cancelStatus = (id: string) =>
      page.evaluate(
        async (input) => {
          const response = await fetch("/guest/step-up/cancel", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${input.token}`,
            },
            body: JSON.stringify({ id: input.id }),
          });
          return response.status;
        },
        { id, token: guestToken },
      );

    await page.goto(`/proto/auth/guest?guest=${guestToken}`);
    const first = await sendCode();
    const cancel = page.getByRole("button", { name: "Cancel" });
    // The server refuses, so the button does not offer it: leaving now would strand the guest.
    await expect(cancel).toBeDisabled();
    expect(await cancelStatus(first)).toBe(409);

    // 30 real seconds: the server's clock decides, not the page's.
    await expect(cancel).toBeEnabled({ timeout: 40_000 });
    await cancel.click();
    await expect(page.getByRole("heading", { name: "Confirm it's you" })).toBeVisible();

    // The old code is really gone: a new one can be sent at once.
    const second = await sendCode();
    await expect(page.getByRole("heading", { name: "Enter the code" })).toBeVisible();
    await expect(page.getByRole("alert")).toHaveCount(0);
    expect(await cancelStatus(second)).toBe(409);
    // A refused cancel leaves the code usable.
    await page.getByLabel("Code", { exact: true }).fill(guestCode);
    await page.getByRole("button", { name: "Verify" }).click();
    await expect(page.getByText(keyBoxCode, { exact: true })).toBeVisible();
  });
});

test.describe("dialog behaviour", () => {
  test.use({ allowedFailures: ["/auth/session"], viewport: { width: 1280, height: 800 } });

  test("Escape closes the sign-in dialog and leaves the landing chat behind it open", async ({
    page,
  }) => {
    await page.goto("/");
    await page.getByRole("button", { name: "No hot water anywhere in the building" }).click();
    const closeChat = page.getByRole("button", { name: "Close the chat" });
    await expect(closeChat).toBeVisible();

    await page.getByRole("button", { name: "Log in" }).click();
    const dialog = page.getByRole("dialog", { name: "Log in" });
    await expect(dialog.getByLabel("Email")).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(closeChat).toBeVisible();

    // With no dialog in the way, Escape still ends the chat.
    await page.keyboard.press("Escape");
    await expect(closeChat).toHaveCount(0);
  });

  test("a drag from the form to the backdrop keeps the dialog; a click on the backdrop closes it", async ({
    page,
  }) => {
    await page.goto("/proto/auth");
    await page.getByRole("button", { name: "Log in" }).click();
    const dialog = page.getByRole("dialog", { name: "Log in" });
    const heading = await dialog.getByRole("heading", { name: "Log in" }).boundingBox();
    if (!heading) throw new Error("The dialog heading must be visible");
    await page.mouse.move(heading.x + 5, heading.y + 5);
    await page.mouse.down();
    await page.mouse.move(8, 400, { steps: 5 });
    await page.mouse.up();
    await expect(dialog).toBeVisible();

    await page.mouse.click(8, 400);
    await expect(dialog).toHaveCount(0);
  });

  test("a key box answer that arrives after the dialog was closed is dropped", async ({ page }) => {
    // Demo data: its release answers after 400 ms.
    await page.goto("/proto/auth/key-box");
    const trigger = page.getByRole("button", { name: "Show key box code" });
    await trigger.click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Authenticator code").fill("123456");
    await dialog.getByRole("button", { name: "Show key box code" }).click();
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);

    await trigger.click();
    await expect(page.getByRole("dialog", { name: "Confirm it's you" })).toBeVisible();
    // Past the pending answer: the new opening still asks for a code and shows none.
    await page.waitForTimeout(1000);
    await expect(page.getByRole("dialog", { name: "Confirm it's you" })).toBeVisible();
    await expect(page.getByRole("timer")).toHaveCount(0);
    await expect(dialog.getByLabel("Authenticator code")).toHaveValue("");
  });
});

test.describe("sign-in dialog", () => {
  test.use({ allowedFailures: ["/auth/session"], viewport: { width: 1280, height: 800 } });

  test("the Log in button in the landing header opens the dialog, which signs staff in and goes to the board", async ({
    page,
  }) => {
    const { operator } = await credentials();
    await page.goto("/");
    const button = page.locator("[data-slot=account]").getByRole("button", { name: "Log in" });
    await button.click();
    const dialog = page.getByRole("dialog", { name: "Log in" });
    await expect(dialog.getByLabel("Email")).toBeFocused();
    // The furnished apartment is drawn from the 3D model beside the form.
    await expect(dialog.locator("[data-slot=login-visual]")).toHaveAttribute("data-model", "3d");
    await checkAccessibility(page);

    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(button).toBeFocused();

    await button.click();
    await expect(dialog.locator("form")).toHaveAttribute("method", "post");
    await enterPassword(page, operator);
    // The second factor is asked for in the same dialog.
    const code = dialog.getByLabel("Authenticator code");
    await expect(code).toBeFocused();
    await expect(code).toHaveAttribute("autocomplete", "one-time-code");
    await checkAccessibility(page);
    await code.fill(await freshCode(operator.totpSecret));
    await dialog.getByRole("button", { name: "Verify" }).click();

    await expect(page).toHaveURL(`${authOrigin}/ops`);
    expect(await sessionState(page)).toEqual({ state: "full" });
  });

  test("on a phone the picture is hidden and neither the model nor the still is fetched", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const requests: string[] = [];
    page.on("request", (request) => requests.push(new URL(request.url()).pathname));
    await page.goto("/proto/auth");
    await page.getByRole("button", { name: "Log in" }).click();
    const dialog = page.getByRole("dialog", { name: "Log in" });
    await expect(dialog.getByRole("heading", { name: "Log in" })).toBeVisible();
    await expect(dialog.locator("[data-slot=login-visual]")).toBeHidden();
    await checkAccessibility(page);
    // Demo data: the setup of a first authenticator also fits the dialog on a phone.
    await enterPassword(page, { email: "new@example.test", password: "new" });
    await expect(page.getByRole("img", { name: /QR code/ })).toBeVisible();
    await checkAccessibility(page);
    expect(requests.filter((path) => path.startsWith("/models/"))).toEqual([]);
  });
});

test("the demo pages pass axe", async ({ page }) => {
  for (const path of ["/proto/auth", "/proto/auth/key-box", "/proto/auth/guest"]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await checkAccessibility(page);
  }
});
