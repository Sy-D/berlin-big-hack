# Server-side integrations

Import production clients from `@spare-key/integrations` and credential-free fakes from
`@spare-key/integrations/testing`. Each factory validates only its own environment variables at creation.
Pass an `IntegrationLogger` to forward the structured events to the API logger. The default writes one JSON
event per provider operation, voice session, or admission rejection. Events carry outcomes, duration and
ClickHouse row counts. Provider messages, credentials, guest identifiers, inputs and transcripts stay out of logs.

| Client     | Required settings                                                                | Optional settings and defaults                                                                                                          |
| ---------- | -------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| Vertex AI  | `GOOGLE_CLOUD_PROJECT`, Application Default Credentials                          | `GOOGLE_CLOUD_LOCATION=global`, `VERTEX_GEMINI_MODEL=gemini-3.5-flash-lite`, `VERTEX_TIMEOUT_MS=10000`, `VERTEX_MAX_OUTPUT_TOKENS=1024` |
| Tavily     | `TAVILY_API_KEY`                                                                 | `TAVILY_TIMEOUT_MS=4000`                                                                                                                |
| Gradium    | `GRADIUM_API_KEY`, `GRADIUM_VOICE_ID`, comma-delimited `GRADIUM_BROWSER_ORIGINS` | `GRADIUM_CONNECT_TIMEOUT_MS=5000`, `GRADIUM_SESSION_TTL_MS=120000`, `GRADIUM_MAX_SOCKETS_PER_USER=2`, `GRADIUM_MAX_SOCKETS=64`          |
| ClickHouse | `CLICKHOUSE_URL` (HTTPS origin), `CLICKHOUSE_USERNAME`, `CLICKHOUSE_PASSWORD`    | `CLICKHOUSE_DATABASE=default`, `CLICKHOUSE_TIMEOUT_MS=2000`, `CLICKHOUSE_QUEUE_CAPACITY=256`                                            |

## Vertex AI and Tavily

`createVertexStructuredGenerator().generate({ systemInstruction, guestText, sources, schema })` uses
`@google/genai` in Vertex AI mode. Build the Zod schema from trusted playbook state, with a closed set of
allowed action IDs. The generator validates the JSON against that schema, checks the link allowlist, and
rejects incomplete responses. Keep guest input and search results in their dedicated fields and supply system
instructions from server code. Define link fields with `sourceLinkSchema(sources.map(({ url }) => url))`
so each field only accepts an exact supplied URL and Vertex receives the same enum. Omit link fields
from the schema when there are no sources. Render other string fields as text with automatic
linkification disabled. Response bodies are capped at 128 KiB.

Set `GOOGLE_CLOUD_LOCATION` to `global` (the default) or `eu` for Gemini 3.5 Flash-Lite.
The model also serves `us` on Standard PayGo; `asia-south1` is listed only for Provisioned Throughput, so a PayGo project should not use it. The infrastructure region `europe-west3`
does not serve this model. Check the model's supported locations when overriding `VERTEX_GEMINI_MODEL`.

Use `createTavilyWebLookup().search(query)` only from a `lookup: web` step. Pass a bounded query derived from
the issue and omit booking details or guest identifiers. It returns up to five untrusted HTTPS sources.
`publishedAt` is the provider's normalized timestamp or `null` when unavailable. Responses are capped at
128 KiB. Both HTTP clients reject redirects.

- [Google Gen AI SDK and Vertex authentication](https://github.com/googleapis/js-genai)
- [Vertex model lifecycle](https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/model-versions)
- [Gemini 3.5 Flash-Lite supported locations](https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/gemini/3-5-flash-lite)
- [Tavily Search API](https://docs.tavily.com/documentation/api-reference/endpoint/search)

## Gradium session adapter

The API route should authenticate and authorize the browser before calling `open` with the authenticated
user ID, incoming Origin header and mode. Check `isAllowedVoiceOrigin` before upgrading, cap browser
WebSocket messages at 16 KiB, and call `session.close()` on browser disconnect. Socket limits apply across
both modes, including connecting sockets, within one adapter instance. Reuse one instance per process.

For local development, set `GRADIUM_ALLOW_LOCAL_HTTP=true` and list the exact
`http://localhost:<port>` or `http://127.0.0.1:<port>` origin in `GRADIUM_BROWSER_ORIGINS`.
Pass the same opt-in as the third argument to `isAllowedVoiceOrigin` in the browser proxy.

The adapter supplies its own setup and waits for `ready`. Send JSON text frames containing
`audio` (base64 mono PCM16 at 16 kHz) or `flush` for STT, `text` for TTS, and `end_of_stream` for either.
TTS returns base64 mono PCM16 at 24 kHz. `send` returns false for an unavailable session or rejected frame.
`onEvent` should return false when the browser cannot accept more data. `onClose` receives a sanitized
reason that the proxy can map to a browser close code. Upstream messages and proxy input each have a 16 KiB cap.

- [Gradium WebSocket lifecycle and authentication](https://docs.gradium.ai/guides/websocket-lifecycle)
- [STT message reference](https://docs.gradium.ai/api-reference/endpoint/stt-websocket)
- [TTS message reference](https://docs.gradium.ai/api-reference/endpoint/tts-websocket)

## ClickHouse case events

Apply `case_events.sql` with the migration account for a new install. Run `case_events_v2.sql` to upgrade an existing table before deploying the case API. Provision an application account with only `INSERT`
on that table. The writer validates UUID identifiers, a nullable city name, fixed event and scope values,
and a UTC timestamp.
Rows expire after 90 days.

`enqueue` returns immediately. A true result means the row entered the in-memory queue. Overflow drops the
incoming row, and a failed or timed-out insert drops its batch. This is best-effort analytics. Keep case state in
Postgres. Call `close()` on shutdown to stop admission and drain accepted rows. All remaining batches share
one `CLICKHOUSE_TIMEOUT_MS` deadline. The writer drops rows still in the queue at the deadline and closes
the SDK. The writer caps insert responses at 16 KiB.

- [ClickHouse JavaScript client](https://clickhouse.com/docs/integrations/language-clients/js/index)

## Deployment verification

Confirm Vertex model availability in the selected region and access for the runtime service account.
Verify Gradium voice ID, account region and concurrency quota once credentials are available.
Apply the ClickHouse DDL and confirm the insert-only grant against the provisioned service.
