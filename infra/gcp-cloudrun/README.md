# Cloud Run infrastructure spike

One Cloud Run container serves the Hono API and Vite SPA on the same origin. The included non-root Bun placeholder exercises the edge and runtime before the app is ready.

```mermaid
flowchart LR
  User[Browser] -->|80 redirects to 443| Edge[Global Application Load Balancer]
  Edge --> Armor[Cloud Armor OWASP CRS and IP throttle]
  Armor --> NEG[Regional serverless NEG]
  NEG --> Run[Cloud Run runtime identity]
  Run -->|Direct VPC, private IP and TLS| SQL[(Cloud SQL Postgres)]
  Run -->|HTTPS and WSS| Vendors[Vonage, Gradium, Tavily, ClickHouse Cloud]
  Run -->|Service identity| Vertex[Vertex AI Gemini]
  Run --> SM[Secret Manager]
  GitHub[GitHub Actions on main] --> WIF[Workload Identity Federation]
  WIF --> Release[Release service account]
  Release --> AR[Artifact Registry and vulnerability scanning]
  AR -->|Image by digest| Run
  Release -->|Service update| Run
  Edge --> Logging[Cloud Logging and security log bucket]
  Run -->|Structured JSON| Logging
  Logging --> Alerts[Cloud Monitoring]
```

## Apply

Use a dedicated, billing-enabled GCP project with Service Usage and Cloud Storage available, and operator [Application Default Credentials](https://docs.cloud.google.com/docs/authentication/provide-credentials-adc). The operator needs permission to provision the listed services and a budget on the billing account. Check inherited constraints before starting, especially any policy requiring the Cloud Run IAM invoker check or blocking Workload Identity Federation. This service accepts browser traffic through the load balancer with Cloud Run's invoker IAM check disabled. Application authorization must protect any private API.

Run the commands from this directory. Copy each `terraform.tfvars.example` to `terraform.tfvars` in its own root and fill in the values. Load `TF_VAR_state_passphrase` from a password manager for each root before running OpenTofu. Use a randomly generated high-entropy value, record which value unlocks each root, and keep a recoverable copy outside GCP. OpenTofu encrypts state and saved plans with AES-GCM using a passphrase-derived key. Losing the passphrase also loses access to the encrypted object history.

1. **Bootstrap state.** Run `tofu -chdir=bootstrap init`, review `tofu -chdir=bootstrap plan`, then apply the bootstrap root. Back up its encrypted local state. Use the `state_bucket_name` output in both `backend.tfbackend` files copied from their examples. Keep the distinct prefixes. GCS handles state locking. Give only the infrastructure operator access to read and update state objects on this bucket.
2. **Set up WIF and Artifact Registry.** Obtain both numeric IDs from `gh api repos/OWNER/REPO --jq '[.owner.id, .id]'`. Protect `main` in GitHub and restrict workflow changes to trusted maintainers. Match `project_id`, `name`, and `region` with the app root. Run `tofu -chdir=wif init -backend-config=backend.tfbackend`, review the plan, then apply the WIF root. The provider accepts only this owner and repository on `refs/heads/main` for pushes and manual workflow dispatches. WIF and IAM changes may take a few minutes to propagate.
3. **Publish a placeholder.** Give the GitHub Actions publishing job only `contents: read` and `id-token: write`. Use the WIF outputs with [Google's GitHub auth action](https://github.com/google-github-actions/auth), with `token_format: access_token`, and pass the resulting short-lived token to `docker login` as user `oauth2accesstoken` via `--password-stdin`. A trusted operator can also push using a short-lived Google access token. Set `IMAGE_REPO` to the WIF root's `image_repository` output and choose a fresh `RELEASE_TAG` for each build.

   ```sh
   docker buildx build --platform linux/amd64 --push \
     -t "$IMAGE_REPO/placeholder:$RELEASE_TAG" ./placeholder
   docker buildx imagetools inspect "$IMAGE_REPO/placeholder:$RELEASE_TAG"
   ```

   Put `$IMAGE_REPO/placeholder@sha256:<manifest-digest>` in the app root's `image` variable. Check the registry scan for this digest before deployment.
4. **Apply the app stack.** Run `tofu init -backend-config=backend.tfbackend`, review `tofu plan`, then apply the app root. Start with `secret_versions = {}` for the placeholder. For the real app, add the required entries and provision the secret containers with a targeted first pass at `google_secret_manager_secret.app`. Add the values in Secret Manager, set their actual numeric versions in `secret_versions`, and do a full plan and apply with the app digest. OpenTofu handles metadata and IAM for these secrets. The operator supplies the secret values directly to Secret Manager.
5. **Point DNS and test.** Point the domain's A record at `tofu output -raw edge_ipv4`. Remove any stale AAAA record and wait for the managed certificate to become active. Confirm HTTP responds with a permanent redirect and HTTPS returns `ok` at `/healthz`. Confirm the default `run.app` hostname cannot serve the app from the internet. Verify delivery to the operations email channel and the budget's 50%, 90%, and 100% gross-spend thresholds. A budget sends alerts and has no spending cutoff.

For later releases, record the new digest in the OpenTofu inputs, including when the release service account updates the service image between infrastructure runs. Cloud Run's update permission can change the service configuration and run code as the runtime identity. Treat `main` and its deployment workflow as privileged. A release identity has no database migration role or infrastructure state access.

## Database and application integration

Use the private IP path and automatic IAM authentication through [Cloud SQL Auth Proxy](https://docs.cloud.google.com/sql/docs/postgres/iam-logins). The app image can launch the proxy beside Bun with `--private-ip --auto-iam-authn` on loopback or a Unix socket. The runtime identity is used for both the connector and the automatic login. Connect as `DB_USER` to `DB_NAME`, using the instance connection name in `DB_INSTANCE`. The proxy handles TLS to Cloud SQL. Keep the database pool small across Cloud Run instances and revisions. The application must provide an unauthenticated `/healthz` endpoint for the startup probe. Have it wait for initial private connectivity before reporting ready.

Grant the identities PostgreSQL privileges before launching the real app. Connect to the `app` database from a private, trusted runner with the Auth Proxy under a database administrator. Pass the two values from `database_iam_users` to `psql` as `-v runtime=...` and `-v migrator=...`. Use a Cloud SQL connector under the migrator identity for migration runs, for example a separately managed Cloud Run job with the VPC settings from `migration_network`. The migrator owns the `app` schema. Run migrations with that schema in the search path and keep runtime queries scoped to it.

```sql
-- Run as the database administrator connected to the app database.
REVOKE CONNECT, TEMPORARY ON DATABASE app FROM PUBLIC;
GRANT CONNECT ON DATABASE app TO :"runtime";
GRANT CONNECT, CREATE ON DATABASE app TO :"migrator";
```

```sql
-- Run as the migrator connected to the app database.
CREATE SCHEMA IF NOT EXISTS app;
GRANT USAGE ON SCHEMA app TO :"runtime";
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA app TO :"runtime";
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA app TO :"runtime";
ALTER DEFAULT PRIVILEGES IN SCHEMA app
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO :"runtime";
ALTER DEFAULT PRIVILEGES IN SCHEMA app
  GRANT USAGE, SELECT ON SEQUENCES TO :"runtime";
```

Use the runtime's ADC and `VERTEX_PROJECT` / `VERTEX_LOCATION` for Gemini. Select a model available in the configured location. Configure numeric Secret Manager versions for any Vonage, Gradium, Tavily, and ClickHouse Cloud credentials. Public HTTPS and WSS use Cloud Run's public egress. The VPC route covers private destinations and allows the tagged runtime to reach the Cloud SQL connector on TCP 3307.

## Security controls

These mappings identify relevant controls. A complete assessment also requires deployment evidence and application tests.

| Control | OpenTofu | Public standard |
| --- | --- | --- |
| Versioned state, uniform bucket access, public access prevention, encrypted state and plans | [bootstrap/main.tf](bootstrap/main.tf), [versions.tf](versions.tf) | CIS GCP Storage, NIST SP 800-53 SC-28, CP-9 |
| Repository-bound OIDC, scoped release and runtime identities, optional service account key restrictions | [wif/main.tf](wif/main.tf), [deploy.tf](deploy.tf), [run.tf](run.tf), [modules/org-policy/main.tf](modules/org-policy/main.tf) | CIS GCP IAM, NIST AC-6, IA-5, BSI C5 IDM-07, IDM-10 |
| HTTPS with TLS 1.2+, disabled default URL, enforced OWASP CRS and IP throttle | [edge.tf](edge.tf), [run.tf](run.tf) | OWASP ASVS 5.0 V12, NIST SC-7, SC-8, BSI C5 KRY-02 |
| Private-only database, authenticated TLS connector, separate SQL identities, PITR and deletion protection | [network.tf](network.tf), [database.tf](database.tf) | CIS GCP Cloud SQL, NIST AC-6, SC-8, CP-9 |
| Per-secret IAM, pinned versions, access audit logs | [run.tf](run.tf), [monitoring.tf](monitoring.tf) | NIST AC-6, IA-5, AU-2, BSI C5 IDM-07 |
| Digest deploys, immutable release tags, automatic vulnerability scanning | [variables.tf](variables.tf), [wif/main.tf](wif/main.tf) | NIST RA-5, SI-2, BSI C5 OPS |
| Security log routing, IAM and application alerts | [monitoring.tf](monitoring.tf) | CIS GCP Logging and Monitoring, OWASP ASVS 5.0 V16, NIST AU-2, AU-6, BSI C5 OPS |

References: [CIS GCP Foundation Benchmark](https://www.cisecurity.org/benchmark/google_cloud_computing_platform), [OWASP ASVS chapters](https://cheatsheetseries.owasp.org/IndexASVS), [NIST SP 800-53 Rev. 5](https://csrc.nist.gov/pubs/sp/800/53/r5/upd1/final), [BSI C5](https://www.bsi.bund.de/SharedDocs/Downloads/DE/BSI/Publikationen/Broschueren/C5_2020.pdf?__blob=publicationFile&v=3).

The app should write one JSON object per line to stdout or stderr with a top-level `event` field. Emit `auth.mfa_failed` for completed failed attempts and `auth.sms_cap_reached` when the SMS limiter refuses a send. Omit tokens, OTPs, phone numbers, payloads and other personal data. Keep sensitive inputs out of URLs because load balancer logs include request URLs. The log sink keeps a copy of IAM policy changes, Armor requests, application auth events and Secret Manager Data Access through a 30-day regional Cloud Logging bucket with analytics. Google-managed logging buckets and any inherited sinks have independent retention.

An IAM policy change or SMS-cap event opens an incident on the first match, with notifications limited to one per five minutes per policy. Armor opens an incident for at least 20 denies in five minutes, including throttles. MFA opens one for at least five failures in five minutes across revisions. After deployment, verify that matching entries appear in the security bucket and exercise each alert with approved test traffic and application-generated events. Activate or verify [Security Command Center Standard](https://docs.cloud.google.com/security-command-center/docs/activate-scc-project) in the console for posture findings. Check inherited activation in an organization-managed project.

## Monthly cost estimate

Budget roughly **US$90–115/month** for a lightly used Frankfurt environment before credits and tax. Assumptions are 730 hours, zonal Cloud SQL Enterprise with 1 vCPU, 3.75 GiB memory and 10 GiB SSD, fewer than 100,000 requests and roughly 10 new image digests per month.

| Item | Approximate USD/month |
| --- | ---: |
| Cloud SQL compute, SSD and modest backup storage | 55–75 |
| Global load balancer forwarding rules and light request traffic | 18–20 |
| Cloud Armor Standard policy, rules and light request traffic | 13–15 |
| Cloud Run, registry, scans, secrets, state and logging at demo volume | 3–5 |

Long-lived WebSockets, network egress, logging volume and retained backups can increase spend. Provider API usage and Cloud SQL regional HA are separate assumptions. Confirm hackathon credit eligibility with the billing account. [Cloud SQL](https://cloud.google.com/sql/pricing), [load balancing](https://cloud.google.com/load-balancing/pricing), [Cloud Armor](https://cloud.google.com/armor/pricing), [Cloud Run](https://cloud.google.com/run/pricing), [Artifact Analysis](https://cloud.google.com/artifact-analysis/pricing), [Observability](https://cloud.google.com/products/observability/pricing).

## Scope limits

- The spike covers provisioning and the placeholder. The application, its MFA and per-account quotas, production GitHub Actions workflows, migration runner, database restore drill and vendor connectivity checks follow in the application rollout.
- Managed Cloud Run replaces VM guest hardening. Host SSH, auditd, Caddy, Wazuh, third-party SIEM and Aikido onboarding are outside this stack.
- Public egress has no fixed IP or domain allowlist. The database is zonal by default. Image admission enforcement, CMEK and multi-region disaster recovery are outside scope.
- Query Insights records normalized query text with a 256-byte limit. Client IPs, application tags and plan sampling are disabled. Set `sql_query_insights = false` if text collection is unacceptable. [Cloud SQL Query Insights](https://docs.cloud.google.com/sql/docs/postgres/using-query-insights).

## Trivy findings below HIGH

| Check | Decision |
| --- | --- |
| GCP-0066 (LOW), GCS customer-managed key | The bucket uses Google-managed encryption. OpenTofu separately encrypts state and plans before uploading them. KMS key lifecycle and recovery are outside the spike. |
| GCP-0014 (MEDIUM), log all PostgreSQL temporary files | Full temp-file logging is disabled. It can increase log volume and expose SQL statements, whereas this demo uses Query Insights for query diagnostics. |
| GCP-0020 (MEDIUM), log PostgreSQL lock waits | Lock-wait logging is left at its default to limit SQL statement text in Cloud Logging. Enable it for a time-bounded database investigation if needed. |
| GCP-0079 (LOW), project-wide audit configuration | Admin Activity is always recorded. The stack explicitly enables Data Access reads for Secret Manager. Extending Data Access logging to every service adds unrelated data, cost and retention work. |
| DS-0026 (LOW), Dockerfile health check | Cloud Run uses the explicit HTTP startup probe in `run.tf`. The local smoke test calls the same `/healthz` route directly. |

## Teardown

1. Stop releases, remove the DNS record, and retain any required DB export and security logs. Disable the DB and service protection with `enable_deletion_protection = false` and a normal app-root apply. Review the app-root destroy plan and destroy the app stack first. If private services access reports that the deleted SQL instance still holds its network, wait for Google’s cleanup window of up to four days and retry the app-root destroy.
2. Preserve any image digests you need, then review and destroy the WIF root. APIs are left enabled because they may have consumers elsewhere in the project.
3. Archive or remove the state objects, their versions and any other objects from the bootstrap bucket after both stacks have been removed. Review and destroy the bootstrap root last, using its local state. GCS soft-delete policy may retain deleted data temporarily.
