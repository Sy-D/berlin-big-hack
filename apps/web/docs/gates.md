# Web scaffold gate evidence

The original negative controls ran locally with Bun 1.4.5. The follow-up verification ran with Bun 1.4.4. Temporary changes were removed after each run.

| Gate                  | Temporary change                                                                                                      | Result                                                                                                                                               |
| --------------------- | --------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| Bundle budget         | Imported a 160,000-byte deterministic random payload, encoded as base64, into the split units list.                   | `bun run budget` exited 1. The list used 225,661 cold JS bytes and 164,108 route JS bytes after Brotli, exceeding 150,000 and 50,000.                |
| CSS budget            | Imported a 127,500-byte stylesheet of 2,500 random, unique rules from `src/main.tsx` (2026-11-28, Tailwind v4 build). | `bun run budget` exited 1. Every route reported 59,874 first-view CSS Brotli bytes, exceeding 20,000. The import and file were removed.              |
| Environment allowlist | Temporarily widened Vite's prefix from `VITE_PUBLIC_` to `VITE_`.                                                     | `bun run test:env` exited 1 and identified the private marker in the emitted entry JS. The paired public marker checks that the build transform ran. |
| CSP                   | Added a temporary inline stylesheet to the built HTML and opened it under the production CSP.                         | Chromium emitted a `securitypolicyviolation`. The Playwright test exited 1 and wrote a trace.                                                        |
| Accessibility         | Removed the decorative overview image's empty alt attribute and rebuilt.                                              | The WCAG-tagged axe check found `image-alt`. The Playwright test exited 1 and wrote a trace.                                                         |

With `'unsafe-inline'` temporarily added to both `script-src` and `style-src`, `bun run test -g 'CSP blocks'` exited 1. Both probes failed because the inline tag was accepted instead of rejected. Both passed with the strict policy restored. After switching to the production Caddyfile as the policy source, the same temporary directives in the Caddyfile made both probes fail again.

The follow-up run also confirmed that the environment check rejected the private canary, the inline stylesheet tripped the CSP fixture, and removing the overview image alt attribute triggered axe's `image-alt` rule. Each control exited 1. Temporary single-quoted `rel='preload'` links to oversized assets caused `bun run budget` to exit 1 for both types. The script preload raised the overview cold JavaScript to 232,377 Brotli bytes, and the style preload raised its first-view CSS to 170,834 Brotli bytes.

## Landing scene budget exemption

Owner decision on PR #59 (2026-11-29): the landing page at `/` loads its 3D scene at once when WebGL 2 is available
and shows a still otherwise. The building is the point of the page, so it does not wait for a tap. `scripts/budget.ts`
skips exactly one module, `src/landing/scene.ts`. Skipping it also skips the chunks only it pulls in (three.js with
GLTFLoader, the demo building layout), whose file names carry build hashes. No pattern exempts other scene files.

| Route | Exemption     | Route JS (Brotli bytes) | Cold JS (Brotli bytes) | Budget |
| ----- | ------------- | ----------------------- | ---------------------- | ------ |
| `/`   | none          | 159,761 / 50,000        | 232,699 / 150,000      | exit 1 |
| `/`   | landing scene | 32,246 / 50,000         | 105,184 / 150,000      | passes |

The neon prototype route (`/proto/landing-prompt-neon`) also loaded a scene and went over budget. The owner kept it out
of `main`; it stays on its own branch (PR #56).

## React Aria under the CSP

The UI components come from shadcn/ui on React Aria Components. The policy blocks `<style>` elements except one hashed stylesheet (`style-src-elem`) and blocks every `style` attribute in markup (`style-src-attr 'none'`). React's `style` prop and React Aria's `element.style` writes go through the CSSOM, which the policy allows.

- React Aria's `usePress` injects a `<style id="react-aria-pressable-style">` for `touch-action`. It skips the injection when an element with that id exists. `index.html` holds an empty `<template>` with the id, and `base.css` carries the same rule. If a React Aria upgrade renames the id, the injection returns and the CSP fixture in the Playwright tests fails.
- On iOS WebKit, React Aria's `usePreventScroll` (used by every modal and modal popover) injects `* { overscroll-behavior: contain }` as a `<style>` element when an overlay opens. From iOS 26 the rule must exist before `touchstart`, so a script fallback does not replace it. The team chose to allow this exact text by hash: `'sha256-gYiS/BvZvRcK27JIXTuwhZ3hs2+VJ1X+2gUlE+farlg='` in `style-src-elem`, computed from the trimmed text in `react-aria@3.53.1` `usePreventScroll.mjs`. A nonce would need per-response generation, which the static deploy cannot do. **Re-check the hash on every React Aria upgrade.** The test `iOS WebKit › the dialog scroll lock applies its hashed style under CSP` emulates iOS in Chromium (`navigator.platform` set to `iPhone`, `navigator.userAgentData` removed, iOS Safari user agent). It asserts `overscroll-behavior: contain` while the dialog is open, and the CSP fixture asserts zero violations. A changed string makes it fail.

| Gate             | Temporary change                                       | Result                                                                                                                                |
| ---------------- | ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------- |
| iOS scroll lock  | Changed the first hash character in the Caddyfile.     | The iOS test exited 1: `overscroll-behavior` stayed `auto`, and the fixture recorded one `style-src-elem` violation (2026-11-28).     |
| Style attributes | Set `style-src-attr 'unsafe-inline'` in the Caddyfile. | `CSP blocks inline style attributes` exited 1: the probe's `style` attribute applied `rgb(255, 0, 0)` (2026-11-28).                   |
| Long note        | Ran the new test before adding `wrap-anywhere`.        | On a 390 px viewport the status box ended at 2,859 px, past the modal edge at 374 px. The test exited 1.                              |
| Phone landscape  | Ran the new 667×320 test before the height cap.        | Exit 1: a 200-character note put the dialog at y = −39 px, and the modal had no scroll range (2026-11-28).                            |
| Touch targets    | Ran the new test before the `pointer-coarse` sizes.    | "Browse units" was 36 px high. With `pointer-coarse:pr-10` removed, the title edge (334 px) passed the close button (322 px). Exit 1. |
| Reduced motion   | Ran the new test before `motion-reduce` utilities.     | The dialog content and overlay animated with `enter` under `prefers-reduced-motion: reduce`. The test exited 1.                       |

WebKit (Playwright `webkit-2388`, run locally with `bun run test --browser=webkit`) passes every scaffold test except the buffered CLS test. WebKit has no `layout-shift` entry type, so that test cannot pass there. CI runs Chromium.

Set `RENDERER` to `redact` or `react-dom` before running the checks from `apps/web`.

```sh
bun run test:env
bun run build
bun run budget
bun run test
```

The Playwright server reads the CSP from the production Caddyfile and applies it to the built assets. The overview test checks the exact response header. CI publishes a trace artifact for a failing renderer job. The test server reserves `POST /api/vitals` as an expected 404 until the application endpoint exists.

## Sign-in, enrollment and step-up

The auth screens need the real API and Postgres, so they have their own Playwright config. `scripts/serve-auth.ts` serves the built app on port 4192 under the production CSP and answers `/api/*`, `/auth/*` and `/guest/*` with `createApp` from `apps/api`. Only the SMS/WhatsApp provider is a stand-in (it accepts `123456`). On start the server resets the database named in `AUTH_E2E_DATABASE_URL` (the name must end in `_test`), migrates it, and seeds a staff account with TOTP, a technician with TOTP and an assigned job, an invited account without an authenticator, and the demo building. The generated credentials go to `node_modules/.cache/auth-e2e/credentials.json` (mode 0600, untracked). CI runs the suite in the `Web` job for both renderers.

```sh
RENDERER=redact bun run build   # or react-dom
AUTH_E2E_DATABASE_URL=postgresql://…/spare_key_auth_test bun run test:auth
```

The tests perform the user's job and assert outcomes: `GET /auth/session` reports `full` after a sign-in, the browser is on the redirect target, the key-box code on screen equals the seeded one. Each test also fails on any CSP violation, console error or unexpected 4xx/5xx, and runs axe on every step. `src/auth/redirect.test.ts` covers the redirect check with 19 hostile targets under `bun test`.

| Gate                     | Temporary change (2026-11-29, Chromium, redact build)                     | Result                                                                                                                                  |
| ------------------------ | ------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| Open redirect            | `safeRedirect` returned the `redirect` parameter unchecked.               | `bun test apps/web`: 20 of 21 failed. `test:auth`: both open-redirect tests and the signed-in pass-through failed (URL was not `/ops`). |
| Credentials in the URL   | Removed `method="post"` from the password form.                           | `a native form submit … keeps the credentials out of the URL` exited 1: the navigation request was `GET`, not `POST`.                   |
| Contrast while animating | Ran axe while the step-up dialog was still fading in.                     | axe reported `color-contrast` 4.4:1 on the blended description text. The helper now waits for running animations first.                 |
| Budget                   | The demo page counted the lazily loaded authenticator setup (QR encoder). | `bun run budget` exited 1: `/proto/auth` had 50,729 route JS Brotli bytes. The setup chunk is now excluded like the chart (see below).  |

Review fixes (judge ruling on PR #58), each seen to fail on 2026-11-29 with the fix removed (redact build):

| Fix                      | Temporary change                                        | Result                                                                                                   |
| ------------------------ | ------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| Guest Cancel inside 30 s | Cancel no longer disabled while the wait runs.          | `guest cancel` exited 1 at `toBeDisabled`. The test runs against the real API and waits 30 real seconds. |
| Escape behind the dialog | Removed `stopPropagation` for Escape on the `<dialog>`. | `Escape closes the sign-in dialog and leaves the landing chat …` exited 1: the chat had closed too.      |
| Drag to the backdrop     | Closed on any click whose target is the dialog element. | `a drag from the form to the backdrop keeps the dialog …` exited 1: the dialog had closed.               |
| Late key-box answer      | Removed the mounted guard in `Confirm`.                 | `a key box answer that arrives after the dialog was closed is dropped` exited 1: the code was shown.     |

The static test server has no handler for a form post, so the native submit in the test ends on a 404. The production server should answer `POST /sign-in` with `303 See Other` to the same path.

The sign-in is a dialog (`SignInDialog`) opened by the "Log in" button in the landing header (`data-slot="account"`), laid out like the shadcn `login-02` block. `/sign-in` renders the same form as a page. `/proto/auth` is a demo of the dialog with demo data; `/proto/auth/key-box` and `/proto/auth/guest` show the two step-up components.

Both auth dialogs (sign-in and key box) use `src/auth/modal.tsx`, a native modal `<dialog>`, and the forms use native inputs and buttons with the shared class tokens (`button-variants.ts`, `input-variants.ts`). The landing does not load React Aria. Measured on 2026-11-29 for `/` (Brotli bytes, budget 50,000 route and 150,000 cold): with the React Aria dialog, input and button the route JS was 74,109 (redact); with native elements, without the class-merge helper `cn` and the icon library on that path, it is 29,153 (redact) and the cold JS is 148,622 (react-dom), 113,896 (redact). `/proto/auth/key-box` was 153,317 cold (react-dom) with the React Aria dialog and passes with the native one.

`/units/$unitId` is over the cold budget on the react-dom build on `main` since PR #59 (153,390 of 150,000); this branch measures 152,952. It is not changed here.

The right half shows one furnished unit of the demo building. It reuses the landing's scene module (`src/landing/scene.ts`, `closeUpUnitId`), so on the landing nothing new is downloaded. It is created only on screens from 1024 px with WebGL 2; otherwise the still `apartment_unit.png` stays, and below 1024 px neither is fetched. Three tests cover this: the 3D panel on a desktop, the still with WebGL disabled (`e2e/no-webgl.auth.ts`), and no `/models/` request on a phone.

### Budget exemption: authenticator setup

`scripts/budget.ts` skips exactly one more module than before: `src/auth/enrollment.tsx`. It holds the QR encoder (`uqr`) and the backup-code screen, and it is imported only when the API answers a login with `enroll_required`, that is for an account that has no authenticator yet. No sign-in of an enrolled account loads it. The exemption is an exact path; a second module needs its own entry here. The landing scene exemption from PR #59 is unchanged and covers the sign-in panel because it is the same module.
