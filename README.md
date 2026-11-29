<img src="assets/icon.svg" width="64" height="64" alt="">

# berlin big hack

## Local development

Install Docker with Docker Compose and Bun 1.4.5. From the repository root, run:

```sh
bun install --frozen-lockfile
cp .env.example .env
bun run dev:services
bun run db:migrate
bun run db:seed
```

Compose starts PostgreSQL 17, Mailpit and ClickHouse on loopback. PostgreSQL listens on host port 15432 and creates
`spare_key` for the app and `spare_key_test` for auth tests. ClickHouse applies
`packages/integrations/case_events.sql` when its volume is initialized. Use
`CLICKHOUSE_LOCAL_URL` (`http://127.0.0.1:8123`) to query the local schema. The app's
ClickHouse writer reads `CLICKHOUSE_URL`, which requires an HTTPS endpoint.

The seed command creates the demo staff account and writes its authenticator URI and
recovery codes to the gitignored enrollment file named by `ENROLLMENT_FILE`.

Start the API and the web app together from the repository root:

```sh
bun run dev
```

`scripts/dev.ts` runs the API in watch mode and the Vite dev server. Vite forwards `/api` and
`/auth` (including WebSockets) to the API on `PORT` (default 3000) and sends `AUTH_ORIGIN` as the
Origin header, so the API's origin check accepts requests from the http dev server. This applies
to local development only. Ctrl+C stops both.

The example environment binds the API to `127.0.0.1:3000`. Send the configured
`AUTH_ORIGIN` in the Origin header on API POST requests. Browser auth requires an HTTPS
origin for secure cookies. Phone verification needs Vonage credentials, while the auth tests
use a fake provider.
Vite prints the web app's local URL.

Mailpit captures SMTP on port 1025. View messages at [Mailpit](http://127.0.0.1:8025).
Local SMTP transport is available. Production relay settings are not wired yet.

- Run `bun test` with Compose running. Auth tests use `AUTH_TEST_DATABASE_URL` and migrate
  the dedicated test database themselves.
- Run `bun run test:mailpit` to send a message to `ON_CALL_EMAIL` over SMTP and verify it
  through Mailpit's HTTP API.
- Run `bun run dev:services:down` to stop the services. Named volumes retain databases and mail.
