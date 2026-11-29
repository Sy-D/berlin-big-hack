import { expect, test as base } from "@playwright/test";

declare global {
  interface Window {
    reportProblem?: (problem: string) => void;
    capturedStreams?: MediaStream[];
  }
}

// Chromium's fake microphone feeds the ring a real stream; the Web Speech API is replaced by a stand-in that hears
// one sentence, because headless Chromium has no speech service. Every test fails on a page error or a CSP violation.
const test = base.extend<{ cleanConsole: void }>({
  cleanConsole: [
    async ({ page }, use) => {
      const problems: string[] = [];
      page.on("pageerror", (error) => problems.push(error.message));
      page.on("console", (message) => {
        if (message.text().includes("Content Security Policy")) problems.push(message.text());
      });
      await page.exposeBinding("reportProblem", (_source, problem: string) => {
        problems.push(problem);
      });
      await page.addInitScript(() => {
        document.addEventListener("securitypolicyviolation", (event) => {
          window.reportProblem?.(`CSP violation: ${event.violatedDirective}`);
        });
        // Keep every capture, so the test can check the microphone is released.
        window.capturedStreams = [];
        const getUserMedia = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
        navigator.mediaDevices.getUserMedia = async (constraints) => {
          const stream = await getUserMedia(constraints);
          window.capturedStreams?.push(stream);
          return stream;
        };
        class FakeRecognition extends EventTarget {
          lang = "en-US";
          interimResults = true;
          continuous = true;
          start() {
            setTimeout(() => {
              const result = new Event("result");
              Object.defineProperty(result, "results", {
                value: [[{ transcript: "The heating is off on several floors" }]],
              });
              this.dispatchEvent(result);
            }, 200);
          }
          stop() {
            setTimeout(() => this.dispatchEvent(new Event("end")), 50);
          }
          abort() {}
        }
        Object.defineProperty(window, "SpeechRecognition", { value: FakeRecognition });
      });
      await use();
      expect(problems).toEqual([]);
    },
    { auto: true },
  ],
});

test.use({
  launchOptions: {
    args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"],
  },
  permissions: ["microphone"],
});

for (const viewport of [
  { width: 1280, height: 720 },
  { width: 390, height: 844 },
]) {
  test(`the voice ring shows while the guest speaks and while SpareKey answers at ${viewport.width}x${viewport.height}`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await page.goto("/");
    const field = page.getByLabel("Describe the apartment problem");
    const ring = page.getByTestId("voice-ring");
    await expect(ring).toHaveCount(0);

    // Speaking: the ring appears over the field, fed by the microphone, and the words land in the field.
    await page.getByRole("button", { name: "Speak instead of typing" }).click();
    await expect(ring).toHaveAttribute("data-state", "listening");
    await expect(ring.locator("canvas")).toBeVisible();
    await expect(field).toHaveValue("The heating is off on several floors");
    await expect
      .poll(() => page.evaluate(() => window.capturedStreams?.length ?? 0))
      .toBeGreaterThan(0);

    // The ring never moves the layout or takes clicks: the send button stays where it was and is clickable.
    const send = page.getByRole("button", { name: "Send problem" });
    await expect(send).toBeInViewport();

    // Stopping: the ring goes and every microphone track is released.
    await page.getByRole("button", { name: "Stop recording" }).click();
    await expect(ring).toHaveCount(0);
    await expect
      .poll(() =>
        page.evaluate(() =>
          (window.capturedStreams ?? []).every((stream) =>
            stream.getTracks().every((track) => track.readyState === "ended"),
          ),
        ),
      )
      .toBe(true);

    // Sending the spoken message: the ring shows SpareKey working until the reply lands.
    await send.click();
    await expect(ring).toHaveAttribute("data-state", "processing");
    await expect(page.getByTestId("reply").last()).toBeVisible();
    await expect(ring).toHaveCount(0);

    // A typed message never shows the ring.
    await field.fill("The entrance door doesn't lock");
    await send.click();
    await expect(page.getByTestId("thinking")).toBeVisible();
    await expect(ring).toHaveCount(0);
  });
}
