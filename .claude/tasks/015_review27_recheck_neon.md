# PR #27 re-check (`feat/voice-route` `55f4738..a86cee2`)

Reviewer: Gemini 4 Neon (read-only). Inspected `55f4738..a86cee2`, `origin/main...a86cee2`, PR #27 comments/reviews, and issues #15/#33; ran all gates and wire-level Bun 1.4.4 checks in temporary worktree `/tmp/neon-rc27` (removed). Live `voice-smoke.ts` was not run.

## Judge checklist

| # | Item | Status | Location & test |
| --- | --- | --- | --- |
| 1 | `sendText(...) !== 0` + non-reading client test | Verified | `apps/api/src/voice.ts:134`; `apps/api/src/auth.test.ts:478-538` |
| 2 | Staff `Origin === AUTH_ORIGIN`, `fakeVoiceAdapter` `origins?`, positive/negative tests, README note | Verified | `apps/api/src/app.ts:282`; `packages/integrations/src/testing.ts:60-75`; `apps/api/README.md:39-40`; `auth.test.ts:445,556-564,636-653` |
| 3 | Staff cookie + foreign/omitted Origin → 403 (0 wires); staff cookie + `reservation.invalid` → 401; 400 test | Verified | `apps/api/src/auth.test.ts:545-579` |
| 4 | README: guest voice returns 401 until #29 resolver | Verified | `apps/api/README.md:40-41` |
| 5 | `disconnect(code, reason)` maps 1009 or 1006 + `"Received too big message"` to `frame_too_large` before 1006 fallback; log asserted | Verified | `apps/api/src/voice.ts:45,64-66,163-168`; `apps/api/src/auth.test.ts:655-674` |
| 6 | Size test waits for `next.wire.terminated` | Verified | `apps/api/src/auth.test.ts:673` |
| 7 | Guest test asserts `end_of_stream` JSON before close | Verified | `apps/api/src/auth.test.ts:625-627` |
| 8 | Add `mode` to both voice logs and `error_name` on 500 | Verified | `apps/api/src/voice.ts:50,91,119`; `apps/api/src/app.ts:105,107`; `auth.test.ts:581-602,683-700` |
| 9 | Optional: pace `voice-smoke.ts` STT frames | Not done (optional) | `apps/api/scripts/voice-smoke.ts` unchanged; deferred as optional |
| 10 | Issue: cumulative per-subject voice quota | Verified | Opened issue #33 |
| 11 | Merge #27, rebase #29, wire `reservationAccess`, add valid/expired voice tests | Deferred (post-merge) | Tracked for PR #29 after #27 merges |

## Gates & Bun reproductions

All local gates passed in `/tmp/neon-rc27` (Bun 1.4.4, PostgreSQL 17, ephemeral `_test` DB): `fmt:check` (104 files), `lint` (0 warnings/0 errors), `check` (6 workspaces), `bun test` (202 pass, 0 fail), `api test:built` (30 pass, 0 fail), `bun audit` (0 high/critical), `gitleaks` (0 leaks), `semgrep` (0 findings), `trivy` (0 findings). GitHub checks on `a86cee2`: 26/26 green, CodeRabbit `APPROVED`.

Wire-level reproductions and variants run in Bun 1.4.4:

- **Backpressure & recovery:** Paused client buffered 9,753 B after 46 frames with `wire.terminated === false`, dropped after 6 more frames (`wire.terminated === true`, logged `close_reason: "backpressure"`), and released the slot on immediate reconnect. Variant: resuming reads after queueing a sentinel frame and `end_of_stream` while `bufferedAmount > 0` delivered all 49 frames intact with close `1000` and log `ok`.
- **CSWSH & missing-Origin variants:** Raw upgrades with full staff cookie from `https://evil.example`, `https://app.example` (allowed guest origin), omitted `Origin`, empty `Origin`, duplicate `Origin`, `https://staff.example.test:443`, uppercase origin, trailing slash, and `https://app.example` + `Sec-WebSocket-Protocol: spare-key.voice.v1` all returned `403`; trailing comma `spare-key.voice.v1, ` returned `401`; extra subprotocol returned `400`; guest token with omitted `Origin` returned `403`; pending staff from `https://app.example` returned `403` and from `AUTH_ORIGIN` returned `401`; 0 wires opened. Full staff from `AUTH_ORIGIN` upgraded `101`.
- **Oversized frames & variants:** 16,385 B text, 16,385 B binary, and fragmented 9,000 + 9,000 B messages all returned client `1009` and logged `close_reason: "frame_too_large"`. Exact 16,384 B valid STT audio frame forwarded normally. Abrupt TCP `destroy()` still logged `transport_closed`. Non-upgrade `426` and disabled-adapter `503` logged `voice.upgrade_rejected` with `mode`.

## CodeRabbit threads

Zero open inline review threads (`reviewThreads: []`; latest review on `a86cee2` is `APPROVED`). One non-blocking pre-merge warning remains in the review body:

| Item | Ruling | Reason |
| --- | --- | --- |
| Pre-merge `Linked Issues check`: `Closes #15` omits Gemini/Tavily/ClickHouse/typed env | **Disagree** | PR #22 ("Part of #15") already merged those integrations on `main`; PR #27 completes the final #15 item (API voice proxy). |

## Regressions

None found. `origin/main...a86cee2` modifies only the 12 voice PR files (no artifacts from merge `f46c875`), normal 1006 drops still log `transport_closed`, and prior negative test coverage was preserved or strengthened.

Score: **9.5/10**
Ready to merge: **yes**
Remaining required changes: **None** (post-merge follow-up in #29: wire `reservationAccess` and add valid/expired guest voice tests).
