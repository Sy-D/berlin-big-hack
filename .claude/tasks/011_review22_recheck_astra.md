# PR #22 independent recheck

Reviewed `956fe8e..b18fd10`. The Vertex blocker is fixed. The loopback change has one browser compatibility defect. GitHub reports a merge conflict, which I independently confirmed in `bun.lock` against `origin/main`.

Paths below are relative to `packages/integrations`.

| Judge checklist | Result and evidence |
|---|---|
| 1. Prose and links | Verified. `src/gemini.ts:64` uses the narrowed expression. Running `src/gemini.test.ts:123` accepted all 15 judge prose fixtures unchanged and rejected all 10 unsupplied links with `invalid_response`. |
| 2. Link fields | Verified. `src/gemini.ts:53` constructs the exact URL enum. `src/gemini.test.ts:135` imports the public export, checks the submitted JSON schema, accepts the supplied URL and rejects a relative path. `README.md:22` covers empty source lists and plain-text rendering. |
| 3. Vertex locations | Verified. `src/gemini.ts:153` checks default-model availability and selects global, multi-region or regional hosts. `src/gemini.test.ts:172` covers location configuration, including the model override. Host selection was inspected in source. `README.md:27` documents deployment choices. |
| 4. City | Verified. `case_events.sql:7` and `src/clickhouse.ts:34` accept nullable city. `src/clickhouse.test.ts:29` rejects an invalid city and reads München back from the fake sink. |
| 5. Loopback origins | Partly fixed. `src/gradium.test.ts:106` passes for ordinary dev ports. With local HTTP enabled, configuration accepts an explicit port 80. A browser serializes that origin without the port. I confirmed the exact comparison at `src/gradium.ts:114` rejects the serialized origin, while configuration rejects the portless spelling at `src/gradium.ts:10`. |
| 6. Issue scope | Verified. The live PR body starts with “Part of #15”. |
| 7. Optional nits | The shared shutdown deadline at `src/clickhouse.ts:113` passes the stalled-insert test at `src/clickhouse.test.ts:91`. Gradium callback signalling, Tavily fake parity and per-item parsing, and direct Vertex response-filter tests remain open as optional items. |

**Ten independent strings.** I sent each through the structured generator twice, once as plain text and once with the source enum. The prose field accepted `Hinweis: …`, `Störung: Tür 4`, `Anreise 08:45`, `Zimmer 4.2`, `manual.example`, the literal scheme label `javascript:` followed by three spaces, and the supplied HTTPS URL. It rejected a Markdown link to an unsupplied HTTPS manual, a plain-text data URL and an FTP URL. Only the exact supplied URL passed the link field.

**Review and gates.** The sole open CodeRabbit thread, on ISO timestamps, is already fixed and covered at `src/gemini.test.ts:123`. All eight local gates passed, including 24 tests. All 12 reported CI checks passed on this head. Vendor services were not exercised.

**Score 9/10. Ready to merge: no.**

Required changes:

1. Canonicalize configured loopback origins after validating their explicit ports, and accept the browser’s serialized origin for an explicitly configured port 80. Test both loopback hostnames and retain exact matching for other ports.
2. Resolve the `bun.lock` conflict with main and rerun the gates on the resulting head.
