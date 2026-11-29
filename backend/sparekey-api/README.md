# SpareKey API (operations)

Node 22 and Express service behind the SpareKey operations pages in `frontend/sparekey-web`:

- **Public assistant** (`/`): guests and staff report a problem by voice, chat or photo, without an account.
- **Office console** (`/sparekey.html`): cases by property code, workers by role, schedules, follow-ups and guest
  updates.
- **Staff app** (`/sparekey-staff.html`): the office account is created once with a setup code; workers join with
  an office invitation and a password, then take calls from the AI dispatcher.
- **Guest app** (`/sparekey-guest.html`): the bridge to the case brain. Guests talk to the brain by username (no
  phone number) and receive call-backs and recorded voice messages.

Every route: [`docs/ENDPOINTS.md`](../../docs/ENDPOINTS.md#sparekey-api-port-3100). How the guest app reaches the
case brain: [`backend/case-brain/docs/CHANNELS.md`](../case-brain/docs/CHANNELS.md).

## Local setup

From the repository root, `make env` creates `.env` from `.env.example`. It also writes the token shared with the
case brain (`SPAREKEY_BRAIN_TOKEN`) and the Web Push keys. `make up` runs the service in the compose stack. Without
containers:

```sh
npm ci
npm start          # http://localhost:3100
npm test           # node --test tests/*.test.js
```

The service runs in production mode by default (`NODE_ENV=production`, also in the Docker image). It then needs
`SPAREKEY_OFFICE_EMAIL`, `SPAREKEY_SETUP_TOKEN` (at least 32 characters), `PUSH_PUBLIC_KEY`, `PUSH_PRIVATE_KEY` and
`GRADIUM_API_KEY`, and refuses to start without them. `make env` writes all of them except the Gradium key, which it
copies from `backend/case-brain/.env`. Case data is stored in an ignored SQLite file (`data/sparekey.sqlite`, or
`DB_PATH`). `TURSO_DATABASE_URL` and `TURSO_AUTH_TOKEN` switch to a hosted libsql database.

Staff sign-in:

1. Open `/sparekey-staff.html` and fill in **Set up the SpareKey office**: the office email (`SPAREKEY_OFFICE_EMAIL`),
   a username, a password of at least 12 characters and the setup code (`SPAREKEY_SETUP_TOKEN`), both from `.env`.
2. As the office, open **Worker roles** and press **Create invitation**. A worker opens the staff app and joins with
   that code, an email, a username and a password.

Email delivery is not connected, so there is no email sign-in in production. On a laptop only, `NODE_ENV=development`
with `ALLOW_INSECURE_DEV_AUTH=1` and `HOST=127.0.0.1` turns on email sign-in that shows the code on screen. With the
opt-in set, the server refuses to start on a non-loopback `HOST`, in production or serverless.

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
