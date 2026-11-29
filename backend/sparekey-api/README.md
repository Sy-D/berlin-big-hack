# SpareKey API (operations)

Node 22 and Express service behind the SpareKey operations pages in `frontend/sparekey-web`:

- **Public assistant** (`/`): guests and staff report a problem by voice, chat or photo, without an account.
- **Office console** (`/sparekey.html`): cases by property code, workers by role, schedules, follow-ups and guest
  updates.
- **Poppy Worker** (`/worker`, also `/sparekey-staff.html`): workers sign in with a passkey (or an emailed code in
  development), answer Poppy's calls, talk to Poppy, see their tasks, plan visits and read messages. The office
  adds workers by role in the console (`/operator-login`) and shares a one-time setup code. Passkeys are bound to
  `SPAREKEY_PASSKEY_ORIGIN` (default `ORIGIN`).
- **Guest call app** (`/guest`): the bridge to the case brain. Guests talk to the brain by username (no
  phone number) and receive call-backs and recorded voice messages.

Every route: [`docs/ENDPOINTS.md`](../../docs/ENDPOINTS.md#sparekey-api-port-3100). How the guest app reaches the
case brain: [`backend/case-brain/docs/CHANNELS.md`](../case-brain/docs/CHANNELS.md).

## Local setup

From the repository root, `make env` creates the shared root `.env` from `.env.example`. It also writes the token shared with the
case brain (`SPAREKEY_BRAIN_TOKEN`) and the Web Push keys. `make up` runs the service in the compose stack. Without
containers:

```sh
npm ci
npm start          # http://localhost:3100
npm test           # node --test tests/*.test.js
```

Add `GRADIUM_API_KEY` for speech and set `SPAREKEY_OFFICE_EMAIL` to the office account. Case data is stored in an
ignored SQLite file (`data/sparekey.sqlite`, or `DB_PATH`). `TURSO_DATABASE_URL` and `TURSO_AUTH_TOKEN` switch to a
hosted libsql database. In development the sign-in codes appear in the staff app; email delivery is not connected.

Databases created before the rename from Poppy keep their data. `data/poppy.sqlite` is adopted as
`data/sparekey.sqlite`, and `poppy_*` tables are renamed to `sparekey_*` on start (`server/legacy-names.js`).

## Calls and notifications

Workers and guests must register their browser for Web Push. A closed app shows a SpareKey alert, and the voice
interaction starts only after they tap it and accept. These are in-app calls with audio streamed over WebSocket, not
phone-network calls; SMS, phone dialling and email delivery are not connected. Backup workers receive a task when
the first worker declines or does not answer.

A guest with a case reference and access code can dictate a message, review it and send it to the assigned worker
and the office. The worker sees it under Updates, and SpareKey reads the latest message aloud on the next accepted
call.

## Android launcher

`frontend/sparekey-android` wraps a hosted HTTPS deployment as a Trusted Web Activity. Build it with
`-PsparekeyOrigin=https://your.host`; there is no default origin. `scripts/android-release.ps1` signs a release
build with the keystore named by `SPAREKEY_KEYSTORE`.
