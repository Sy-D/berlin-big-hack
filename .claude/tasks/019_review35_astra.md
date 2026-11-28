| Severity | File and line | Problem and failure scenario | Smallest fix |
| --- | --- | --- | --- |
| Should | README.md:29 | The documented API command opens a wildcard listener while using the published demo credentials and auth secret. With the example environment and Bun 1.4.5, lsof showed TCP *:49365 (an alternate port used for inspection). A machine that permits inbound connections exposes the demo API to its LAN even though Docker and Vite bind to loopback. | Provide a local API start command that explicitly binds Bun to 127.0.0.1 and use it in the quickstart. |
| Nit | apps/api/package.json:24 | Nodemailer 10.6.1 ships its own declarations. The separate 8.x types add a second version to maintain. The API typecheck passed with the external declaration package removed from module resolution. | Drop @types/nodemailer and refresh the lockfile. |

Reviewed PR #35 at aacd85998a105536da490e6507361d281ed1f177. All four published Compose ports bind to IPv4 loopback. All three image references include a version and SHA-256 digest. Database passwords come from required environment variables, and the example labels them as local fixtures.

The transport validates sender and recipient as individual email addresses. The pinned MIME writer replaces subject line breaks with spaces. Port 465 uses implicit TLS, and remote hosts on other ports require STARTTLS. The transport configures neither SMTP credentials nor debug logging. The opt-in Mailpit check matches a unique subject and verifies the delivered recipient and body.

Both new npm versions predate the three-day release delay. Registry publication dates were November 20 for Nodemailer and September 15 for its external types. Frozen install, format, lint, workspace typechecks, audit, Gitleaks, Semgrep, Trivy filesystem scan and the Compose policy passed locally. Local gates used Bun 1.4.4. The API listener was checked separately on 1.4.5.

With CI=true and AUTH_TEST_DATABASE_URL unset, bun test exited 1 with the setup hint and 172 passing tests. CI explicitly sets a dedicated test database URL. Container startup, successful database-backed tests and Mailpit delivery were left to the runtime reviewer as requested.

Score: 8/10.
