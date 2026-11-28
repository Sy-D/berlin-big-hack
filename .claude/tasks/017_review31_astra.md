| Severity | Location at 4f1da16 | Problem and observed failure | Smallest fix |
| --- | --- | --- | --- |
| Blocker | `apps/web/docs/gates.md:22`, `infra/gcp-vm/host/Caddyfile:21` | Opening the note dialog on React Aria’s iOS code path triggers a CSP violation. The dialog’s computed overscroll behavior stays `auto`. Desktop Chromium and the existing touch-only test miss this path. | Add the verified hash to `style-src-elem` with `'self'` and add the test below to the existing CSP fixture. |
| Should | `apps/web/src/routes/units.$unitId.tsx:56` | A valid 200-character note without spaces expands the inner dialog grid beyond the overlay. With 200 “W” characters on a 390 px viewport, the dialog measured 2,827 px wide and the preview ran offscreen. | Apply `[overflow-wrap:anywhere]` to the preview and test that its right edge fits inside the modal after submission. |

**CSP decision.** I hashed the UTF-8 bytes assigned to `style.textContent` after React Aria 3.53.1 calls `.trim()`. The text includes the anonymous `@layer`, indentation and internal newlines. Add this directive to the existing header:

```text
style-src-elem 'self' 'sha256-gYiS/BvZvRcK27JIXTuwhZ3hs2+VJ1X+2gUlE+farlg='
```

The proposed `style-src` digest is correct. The element-specific directive expresses the intended scope directly. It permits this exact content wherever a style element appears, preserves same-origin stylesheets, and leaves attribute and script policy alone. A nonce would require per-response generation and delivery to React Aria. Patching scroll lock adds a dependency maintenance obligation. Replacing the modal requires retesting focus restoration, dismissal and touch behavior. The hash works with the existing static deployment.

The inert template matches the installed `usePress` ID guard, and the base layer supplies its touch-action declaration. A same-ID upstream rule change could leave that copied CSS stale. The shipped wrappers use classes, and ordinary per-property CSSOM writes for overlay sizing and scroll locking work under this policy. Across the current flows I found no second blocked style injection. A future overlay with different internals needs its own user-flow test.

**Regression test.** Append this to `apps/web/e2e/scaffold.pw.ts` to inherit its violation listener and console checks. Chromium already supplies an AppleWebKit UA token. Setting the platform before the app loads selects the installed library’s iOS branch. The computed-style assertion proves the branch ran. This checks CSP enforcement in Chromium, rather than touch physics on a physical iPhone.

```ts

test("iOS note dialog applies the pinned scroll-lock rule", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "platform", { value: "iPhone" });
    Object.defineProperty(navigator, "userAgentData", { value: undefined });
  });
  await page.goto("/units/unit-1999");
  await page.getByRole("button", { name: "Preview a note" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await expect(dialog).toHaveCSS("overscroll-behavior", "contain");
});
```

**Bundle headroom.** Rebuilt unit detail leaves 45,868 cold and 8,294 route Brotli bytes on redact, and 9,746 cold and 9,349 route bytes on react-dom. The budgets pass. The first split worth making is the note dialog, including the form, overlay and close icon. Keep the trigger immediately interactive, warm the import on focus or pointer intent, and preserve focus restoration. The chart is already deferred. The budget walker follows dynamic imports except named exclusions at `apps/web/scripts/budget.ts:76`. Before excluding a new dialog chunk, prove with a cold-navigation network assertion that it arrives only after intent.

**Component quality.** The vendored wrappers passed strict type checking and the repository’s anti-slop lint with zero warnings. They introduce no unchecked assertions or untyped object bags. Importing button variants separately keeps React Aria out of shell navigation.

**Verification.** Format, lint, types, audit, Gitleaks, Semgrep and Trivy passed. All 193 Bun tests passed with an isolated PostgreSQL instance. Both renderer builds, environment checks and budgets passed. The regression test failed against the original header and passed with the element hash under both renderers. Adding one ASCII space inside the emitted CSS made the same test fail again. All nine Playwright cases passed on each renderer with the candidate header, including the arbitrary inline-style rejection probe. All experiments were confined to a disposable checkout. The test above is ready to apply to the PR.

**Score: 8/10.**
