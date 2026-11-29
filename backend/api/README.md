# SpareKey API

Run `bun run --filter @sparekey/db migrate` with `DATABASE_URL` before starting a new installation. Run `bun run --filter @sparekey/api seed` with `DATABASE_URL`, `AUTH_ORIGIN`, `AUTH_SECRET`, `STAFF_EMAIL`, `STAFF_PASSWORD` and `ENROLLMENT_FILE`. The seed script provisions one account and creates a new owner-readable file containing the authenticator URI and recovery codes. Deliver that file to the staff member through the enrollment channel.

Build with `bun run --filter @sparekey/api build` and launch with `bun run --filter @sparekey/api start`. The release image (`Dockerfile`, see `deploy/gcp-vm/README.md`) bundles the API with `build:release` and sets `WEB_ROOT`, so the API also serves the built web app with an `index.html` fallback. The server reads the database URL, HTTPS origin, authentication secret, Vonage application ID/private key and `EDGE_IP_HEADER` from its environment. Configure the edge to overwrite this header on every request and restrict direct access to the origin. Missing addresses share one quota bucket. The country allowlist defaults to DE. Daily caps default to 5 per account, 5 per destination, 20 per IP bucket and 100 globally.

Send JSON and the configured Origin on every POST. Preserve the session cookie from each successful login and verification.

| POST route                               | JSON fields                        | Result                                                                             |
| ---------------------------------------- | ---------------------------------- | ---------------------------------------------------------------------------------- |
| /auth/login                              | email, password                    | Pending cookie and session state                                                   |
| /auth/setup/totp                         | empty object                       | Pending authenticator URI for a password-only session                              |
| /auth/setup/totp/confirm                 | code                               | Activate the first authenticator, return backup codes and rotate to a full session |
| /auth/verify/totp or /auth/verify/backup | code                               | Full session with a rotated cookie                                                 |
| /auth/enroll/phone                       | phone, channel                     | Verify request ID for a full session                                               |
| /auth/enroll/phone/confirm               | phone, channel, id, code, oldCode  | Verify the new phone and prove the current TOTP                                    |
| /auth/phone/start                        | empty object                       | Send to the enrolled channel                                                       |
| /auth/verify/phone                       | id, code                           | Full session with a rotated cookie                                                 |
| /auth/phone/cancel                       | id                                 | Cancel an eligible pending request                                                 |
| /auth/change/totp                        | oldCode                            | Pending authenticator URI                                                          |
| /auth/change/totp/confirm                | code                               | Activate the pending authenticator, return new backup codes and rotate the session |
| /auth/change/password                    | oldCode, currentPassword, password | Change password and revoke sessions                                                |
| /auth/logout                             | empty object                       | Revoke the current session                                                         |
| /guest/step-up/start                     | optional channel                   | Send a code to the booked phone by `sms` or `whatsapp` (default: booked channel)   |
| /guest/step-up/cancel                    | id                                 | Cancel an eligible pending request                                                 |
| /guest/verify/key-box                    | id, code                           | Release the key-box code once for the verified reservation                         |

GET /auth/session returns the session state. GET /guest/step-up returns `{ phoneHint, channel }`: the booked phone as country code plus its last three digits (for example `+49 •••• 789`) and the booked channel. GET /auth/protected requires a full staff session. Guest routes require a reservation bearer token. The server looks up its SHA-256 hash and checks expiry on every request. For the seeded demo, set `DEMO_KEY_BOX_CODE` in the server environment to enable key-box release after a successful Vonage step-up.

For local integration tests, point `AUTH_TEST_DATABASE_URL` at a dedicated PostgreSQL database with a name ending in `_test`. Tests clear its challenge and quota tables. Run `bun test` and `bun run --filter @sparekey/api test:built`.

Login admits 10 attempts per account and 50 per trusted IP bucket per five-minute window. All instances share these counters.

A new staff account without a factor signs in to an `enroll_required` session. Only that session can call `/auth/setup/totp` and its confirmation; `mfa_pending` and `full` sessions get 403. The authenticator becomes active only after a correct code. Confirmation deletes every session of the account and stores the confirming TOTP step, so the same code cannot sign in again. Ten wrong codes lock the factor for 15 minutes, and staging a new secret keeps the lock. SMS or WhatsApp can be added afterwards from a full session with `/auth/enroll/phone`.

A wrong Vonage code on `/guest/verify/key-box` or `/auth/verify/phone` returns `attemptsLeft` with the number of checks the request still accepts (three in total). The field is absent when the request is unknown, busy or already closed. TOTP failures do not report attempts. A request that expired returns `{"error":"expired"}` to the session or reservation link that started it, without a provider check; any other caller gets `invalid_factor`.

Phone replacement requires the current authenticator so staff can replace a lost phone. Enrollment accepts mobile-only numbers in the configured countries. Review number types before extending enrollment beyond Germany. An abandoned enrollment expires after three minutes. Seeded staff already have an authenticator. Sessions in `enroll_required` cannot use protected routes.

A provider check error consumes one PIN attempt. A failed start counts against the daily send budget and releases the destination for retry.

## Case API and demo data

After running the migrations, set `DEMO_GUEST_A_PHONE` and `DEMO_GUEST_B_PHONE` to consented E.164 demo numbers if using Vonage. Run `bun run --filter @sparekey/api seed:demo` with `DATABASE_URL`. Each run creates a labelled demo building with three floors and three units per floor, numbered 1–9 floor by floor. Units 1, 4, and 7 share a hot-water riser. The two reservations are in units 4 and 7. The command returns two 24-hour bearer tokens. Share them privately with the demo participants.

| Method and path                          | Input and result                                                                                                                                                                                |
| ---------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /api/guest/cases`                  | Send `{ message, requestId? }`. Reuse the UUID `requestId` to retry an intake.                                                                                                                  |
| `GET /api/guest/cases/:id`               | Read the guest's own case status and private updates.                                                                                                                                           |
| `POST /api/guest/cases/:id/confirmation` | Send `{ fixed: true }` to confirm or `{ fixed: false }` to reopen after a technician reports completion.                                                                                        |
| `GET /api/ops/board`                     | Read tickets grouped by who needs to act and see pending approvals.                                                                                                                             |
| `GET /api/ops/stream`                    | Receive a board snapshot, followed by named changes such as `scope_widened`. Use change events to refresh the board. The stream rechecks the staff session while open.                          |
| `POST /api/ops/approvals/:id/decision`   | Send `{ decision: "approve" }` or `{ decision: "decline" }` for a scope or action proposal.                                                                                                     |
| `POST /api/ops/tickets/:id/assignment`   | Send `{ assigneeId }` with the staff ID of the technician.                                                                                                                                      |
| `POST /api/tech/tickets/:id/report`      | The assignee sends `{ status: "done" }` or `{ status: "blocked" }`.                                                                                                                             |
| `POST /api/tech/tickets/:id/key-box`     | The assignee sends `{ unitId, code }` with a current TOTP code. Returns `{ keyBoxCode, expiresInSeconds: 60 }` for a unit linked to the ticket.                                                 |
| `POST /api/vitals`                       | Accept a web-vitals beacon with `{ name, value, route, release }`. `route` is a route template: `/`, `/units`, `/units/$unitId`, `/ops`, `/sign-in`, `/g/$token`, `/tech` or `/tech/$ticketId`. |
| `GET /api/map/*`                         | Map style, tiles, glyphs and sprites from OpenFreeMap through an allowlist and a memory cache (`map-proxy.ts`).                                                                                 |

Guest and staff routes use a reservation token and a full 2FA session respectively. A key-box release accepts each TOTP time step once across all sessions, including the step used to sign in, and counts misses towards the lockout. Show the code for 60 seconds, then hide it. The request log line carries `event: "keybox.released"` with the user and ticket IDs only. Like the guest path, only labelled demo units return `DEMO_KEY_BOX_CODE`; other units return 404 until a key-box source exists, before the TOTP code is checked. Report hot water in both reservations to exercise scope widening. Report a smell of gas to create an emergency ticket on the ops board and stream. The API sends no external notification. Report a request for a temporary heater to exercise action approval and queue a guest-support follow-up. The API evaluates overdue ticket rules every 30 seconds.

Postgres stores case history. When configured, the ClickHouse writer receives committed event metadata without report text, guest updates, or phone numbers. Apply the [ClickHouse schema instructions](../packages/integrations/README.md#clickhouse-case-events) before enabling the writer. The Arbio reservation importer is a follow-up once the mock data format is available.

### Pending demo beats

- 20–35 seconds: ask a follow-up question and offer the heater self-check. [#39](https://github.com/Sy-D/berlin-big-hack/issues/39)
- 65–95 seconds: show the guest when to expect their next update. [#39](https://github.com/Sy-D/berlin-big-hack/issues/39)
- 120–140 seconds: offer a credit with fresh TOTP approval. [#39](https://github.com/Sy-D/berlin-big-hack/issues/39)
- 160–175 seconds: edit a stored playbook version and replay the case. [#37](https://github.com/Sy-D/berlin-big-hack/issues/37)

The demo reset control and an external on-call notifier are tracked separately. [#38](https://github.com/Sy-D/berlin-big-hack/issues/38) [#36](https://github.com/Sy-D/berlin-big-hack/issues/36)

## Voice WebSocket

Set `GRADIUM_API_KEY`, `GRADIUM_VOICE_ID` and `GRADIUM_BROWSER_ORIGINS` on the API server to enable
`GET /api/voice/stt` and `GET /api/voice/tts`. The origins are a comma-separated list of exact origins.
A staff browser connects from `AUTH_ORIGIN` with its full-session cookie. Include `AUTH_ORIGIN` in
`GRADIUM_BROWSER_ORIGINS` to enable staff voice. A guest browser opens the WebSocket with protocols
`["sparekey.voice.v1", "reservation." + token]`, using its reservation access token.
The server selects only `sparekey.voice.v1`. Use a token that fits WebSocket subprotocol syntax, such as a
base64url token or a compact signed JWT. Keep the `Sec-WebSocket-Protocol` request header out of proxy logs.

Wait for the JSON `ready` message. For STT, send `{"type":"audio","audio":"…"}` with base64 mono PCM16
at 16 kHz and read `text` events. For TTS, send `{"type":"text","text":"…"}` and play the base64 mono
PCM16 audio at 24 kHz. Finish either stream with `{"type":"end_of_stream"}` and wait for the server's
`end_of_stream` and normal close. Messages are capped at 16 KiB. The adapter defaults to two sockets
per staff user or guest reservation and a two-minute TTL, across both modes per API process. Upgrade failures
include 401 for missing or invalid credentials, 403 for a denied Origin and 429 for exhausted socket slots.

Run the live provider smoke from the repository root with `bun backend/api/scripts/voice-smoke.ts`. Pass
the absolute path to the repo's `.env` as its first argument when running from a separate worktree.
The script synthesizes one fixed phrase, resamples its audio and checks that STT returns text. Its output
includes only status, latency and byte counts.
