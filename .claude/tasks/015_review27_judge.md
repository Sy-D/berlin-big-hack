# PR #27 judge ruling (`feat/voice-route` @ 55f4738)

Judge: Opus 5.5, read-only. Sources: diff `origin/main...origin/feat/voice-route`, worktree `/tmp/judge27` (removed), PR #29 diff, and two Bun 1.4.4 experiments. The live Gradium smoke script was not run.

## Rulings

| # | Source | Finding | Ruling | Severity | Minimal fix |
| --- | --- | --- | --- | --- | --- |
| 1 | Neon | `sendText` = `-1` treated as failure (`voice.ts:131`) | **Agree** (reproduced) | should | `socket.sendText(...) !== 0`. Add a test with a client that does not read. |
| 2 | Neon | Staff cookie upgrade accepts any `GRADIUM_BROWSER_ORIGINS` origin, not `AUTH_ORIGIN` | **Agree** | should (the negative test is mandatory) | Staff branch of `authenticate` (`app.ts`): throw `HTTPException(403)` when `Origin !== origin`. |
| 3 | Astra | Guest resolver stub returns null, so guest voice gets 401 | **Agree on facts, disagree it blocks** | should (docs) | Merge #27 first. README must say guest voice needs #29. #29 wires the real resolver and adds a voice test with a real token. |
| 4 | Neon + Astra | Origin tests omit credentials. "Missing" sends `Origin: ""`. | **Agree** | should | Add foreign-Origin and omitted-Origin tests with a full staff cookie. Expect 403 and no new wire. |
| 5 | Neon | Server sees 1006, not 1009, on an oversized frame, so the log says `transport_closed` | **Agree** (reproduced), nit as Astra rated it | nit | Pass `reason` to `disconnect`. Map 1009, or 1006 + "Received too big message", to `frame_too_large`. |
| 6 | Neon | Size test does not wait for `next.wire.terminated`, so the next test can get 429 | **Partial** (plausible, not observed) | nit | `await waitForVoice(() => next.wire.terminated)`. |
| 7 | Neon | No tests for 426, 400, 503, or staff cookie plus a bad guest token | **Partial** | nit | Test staff cookie + `reservation.invalid` → 401 (no fallback) and one 400. 426 and 503 are optional. |
| 8 | Astra | No cumulative quota across reconnects | **Partial** | follow-up issue | Concurrency caps (2 per user, 64 total) and the TTL bound the rate, not the total. Acceptable for the demo. Needed before public launch. Track it in an issue. |
| 9 | Astra | Guest test does not assert the final `end_of_stream` JSON | **Agree** | nit | Await `{type:"end_of_stream"}`, then assert the close. |
| 10 | Neon | Logs: no `mode`, no `error_name` on 500, adapter logger silenced | **Partial** | nit | Add `mode`, and `error_name` on 500. Keep the adapter logger silent: one canonical event per request. |
| 11 | Neon | `voice-smoke.ts` sends ~98 KiB synchronously, over the 64 KiB cap | **Partial** (not run) | nit | Manual script only. Pace frames, or batch them below 64 KiB. |

## Evidence

**1. Backpressure (reproduced).** Setup: a Bun server with `backpressureLimit: 65536` and a raw TCP client that completes the handshake and never reads. The server sent 400 × 8000-char `sendText` calls. 67 returned `> 0`, then 2 returned `-1` (queued), then 331 returned `0` (dropped). A `-1` frame is queued, not lost. Line 131 closes the session on the first `-1` with `1013 backpressure`, so `backpressureLimit` has no effect. TTS sends audio faster than real time, so a short stall on a phone network ends the sentence early. With `!== 0` the server buffers up to 64 KiB and closes only when it drops a frame. Pausing the upstream is out of MVP scope.

**2. Staff Origin.** The global origin middleware (`app.ts:94`) skips GET requests. `upgradeVoice` checks only `adapter.allowsOrigin`. The staff voice test sends a full cookie from `https://app.example` against `AUTH_ORIGIN` `https://staff.example.test`, and it passes. WebSocket handshakes bypass CORS. A `SameSite=Strict` cookie is still sent from a same-site sibling origin, such as a guest subdomain. Impact is limited to STT/TTS use under a staff identity; the route exposes no staff data. AGENTS.md says "Auth, 2FA and session changes need a test for the attack they prevent", so the negative test is required. Test setup: `fakeVoiceAdapter` (`packages/integrations/src/testing.ts:59`) hard-codes `origins: ["https://app.example"]`, so `testing.ts` must change too. Add an `origins?: string[]` option. Configure `[AUTH_ORIGIN, "https://app.example"]`. Staff from `app.example` → 403; staff from `AUTH_ORIGIN` → 101. README: `AUTH_ORIGIN` must also be in `GRADIUM_BROWSER_ORIGINS`.

**3. Merge order.** Guest voice already fails closed: `main` has the same stub, so it needs no extra flag. #29's `reservationAccess` tokens are 43-char base64url, which match `^reservation\.[A-Za-z0-9._~+-]+$`. `git merge-tree` shows the two PRs conflict in either order, in `app.ts`, `index.ts`, `README.md`, `package.json` and `bun.lock`. **Merge #27 first.** It is smaller, staff voice works now, and the guest path is safe. #29 replaces `guest()` with a header-based `resolveGuest(c, access)`. Its rebase must keep a token-based resolve for voice. It must also wire `reservationAccess` into `voiceServer(createApp(...))` and test a valid and an expired token on `/api/voice/stt`.

**4. Origin tests.** The current order is safe: the Origin check runs before `authenticate`. The tests would not catch a regression. `voiceUpgrade` always sets `Origin` (`auth.test.ts:424`), so the omitted case must delete the header.

**5. Close code (reproduced).** A client sent a 16385-byte frame against `maxPayloadLength: 16384`. The client received `1009 "Received too big message"`. The server handler received `1006 "Received too big message"`. The 1009 branch (`voice.ts:161`) is dead on Bun 1.4.4. Line 162 sets `transport_closed` on every 1006 after that branch. The new reason check must run before line 162, or replace it. Otherwise the new mapping never applies. The reason string is Bun-internal and may change between versions. Pin it with a `close_reason: "frame_too_large"` assertion in the size test, so an upgrade that changes it fails loudly.

## Checked and correct

- The Origin check runs before credential resolution.
- A staff cookie plus a bad guest token → 401, with no fallback to staff.
- Only `spare-key.voice.v1` is selected.
- The API key stays server-side, with `followRedirects: false`.
- The subject is an HMAC hash, and no token is logged.
- Every `finish` path releases the slot.

## Fix checklist (in order)

1. [ ] `voice.ts:131`: `!== 0` instead of `> 0`. Add a test with a client that does not read.
2. [ ] `app.ts` staff branch: 403 unless `Origin === AUTH_ORIGIN`. Add `origins?` to `fakeVoiceAdapter`. Add a negative test (staff from a non-auth voice origin → 403) and a positive one. README note.
3. [ ] Tests: staff cookie with a foreign Origin and with Origin omitted → 403, wire count unchanged. Staff cookie + `reservation.invalid` → 401.
4. [ ] README: guest voice returns 401 until the #29 resolver is wired.
5. [ ] Close handler: pass `reason`. Check 1009, or 1006 + "Received too big message", before the 1006 → `transport_closed` line. Assert the logged `close_reason` in the size test.
6. [ ] Size test: `await waitForVoice(() => next.wire.terminated)`.
7. [ ] Guest test: assert the final `end_of_stream` JSON before the close.
8. [ ] Logs: add `mode` to both voice events, and `error_name` on 500.
9. [ ] Optional: pace `voice-smoke.ts` STT frames.
10. [ ] Issue: cumulative per-subject voice quota.
11. [ ] Merge #27, then rebase #29. Wire `reservationAccess` into the voice entry point. Add valid-token and expired-token voice tests.
