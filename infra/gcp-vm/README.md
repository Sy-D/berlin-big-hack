# Hardened Compute Engine spike

One public HTTPS origin serves the SPA and API. The backend group has a single zonal member. Caddy forwards to a non-root container on loopback. The full-mode example runs Google's digest-pinned HTTP hello image until a Bun release is available. Lab mode runs Cloud Build releases from a private bucket, with Caddy serving the static files ([Lab releases](#lab-releases)).

```mermaid
flowchart LR
  Guest --> LB[Global HTTPS load balancer and Cloud Armor]
  LB --> Caddy[Caddy on private Shielded VM]
  Caddy --> App[Bun on port 8080]
  App --> SQL[Private Cloud SQL PostgreSQL]
  App --> Google[Artifact Registry / secrets / Vertex AI]
  App --> NAT[Cloud NAT]
  NAT --> Vendors[Vonage / Gradium / Tavily / ClickHouse]
  Operator --> IAP
  IAP -->|SSH with OS Login| Caddy
  IAP -->|Dashboard 443 or SSH| Manager[Private Wazuh all-in-one]
  Caddy -->|1514 and 1515| Manager
  Caddy --> Logging[Cloud Logging and alerts]
  Manager --> Logging
  LB --> Logging
```

## Provisioning

Use a dedicated, billing-enabled project with Application Default Credentials, OpenTofu 1.12.x, available regional CPU/SSD quotas, a DNS name, and a verified Monitoring **email** channel compatible with billing budgets. A platform operator needs permission to enable APIs, provision these resources and bind IAM in the project, manage the state bucket, and create a project-filtered budget on the billing account. Review existing audit configs before adopting this in a shared project. The examples use Frankfurt. Set both region and zone when moving.

1. From this directory copy the stack's `terraform.full.tfvars.example` and each other root's `terraform.tfvars.example` to `terraform.tfvars` and fill in the placeholders. Supply `TF_VAR_state_passphrase` from a password manager in each shell. Use a random value of at least 32 characters and escrow it separately from state. A lost key makes state and saved plans unrecoverable.
2. Run `tofu -chdir=bootstrap init`, `tofu -chdir=bootstrap plan -out=bootstrap.tfplan`, then `tofu -chdir=bootstrap apply bootstrap.tfplan` after review. This creates the versioned private GCS bucket and enables APIs. The small bootstrap state starts encrypted locally. Back it up securely, or add a GCS backend declaration to the bootstrap root and migrate it with `tofu -chdir=bootstrap init -migrate-state -backend-config="bucket=$STATE_BUCKET" -backend-config=prefix=gce/bootstrap`. Keep that declaration for subsequent runs. Limit state object administration on the bucket to platform operators.
3. Set `STATE_BUCKET` to the created bucket name. Protect GitHub's main branch and restrict who can change workflows. Set numeric repository and owner IDs in the federation root. Run `tofu -chdir=federation init -backend-config="bucket=$STATE_BUCKET" -backend-config=prefix=gce/federation`, then review and apply its saved plan. Use its provider name and release email with GitHub Actions OIDC (`id-token: write` only on the publishing job). The job can publish to the app repository once the stack is up. Infrastructure and IAM changes use the operator identity.
4. Set the root's release email to the federation output. Start with the supplied public placeholder digest. Run `tofu init -backend-config="bucket=$STATE_BUCKET" -backend-config=prefix=gce/stack`, `tofu plan -out=stack.tfplan`, review the plan, then `tofu apply stack.tfplan`. Publish the domain's A record pointing to `tofu output -raw edge_ip`. Remove stale AAAA records and wait for certificate status ACTIVE and a healthy backend.
5. Grant individual operators IAP tunnel access scoped to the target instances and destination ports 22/443. Grant only the needed OS Login role, instance lookup permissions, and service-account user on the corresponding VM identity where required. Enroll human operators in Google two-step verification. Connect to SSH via IAP and open a local IAP TCP tunnel to the manager's port 443 for the dashboard. Verify its certificate fingerprint over the authenticated admin connection. Retrieve generated dashboard credentials from the manager's root-only installation directory `/var/lib/gce-wazuh`, then rotate with `sudo systemd-run --wait --pipe -- bash /usr/share/wazuh-indexer/plugins/opensearch-security/tools/wazuh-passwords-tool.sh -a` and vault the generated credentials. Check the rotation window with `sudo ausearch -k execution -ts recent -i` and confirm the admin password does not appear in command arguments. Rotate existing credentials if the manager booted with the audit rules from c7f6fa5, since the old password may already be in the `_Default` and `gce-security` log buckets.
   If an interrupted first install left `/var/lib/gce-wazuh/installed` absent and `install.log` reports “already installed”, confirm the manager has no data to keep, then run `systemd-run --wait --pipe --working-directory=/var/lib/gce-wazuh -- bash -c 'umask 077 && bash wazuh-install.sh -a -o >install.log 2>&1 && touch installed'` as root.
6. Add runtime secret versions directly to Secret Manager. Publish the real non-root image to the regional `gce-app` repository, inspect its vulnerability report, and update the image digest through a reviewed plan. Apply it, then run `gcloud compute instances reset gce-app --zone="$ZONE"` to load the digest from metadata. After any app VM replacement, review and apply a fresh plan to restore instance group membership, then verify backend health. It must serve HTTP 200 at `/`, handle same-origin API requests, and write one JSON object per security event to stdout with an `event` field. Exclude tokens, phone numbers and request bodies. The app receives `INSTANCE_CONNECTION_NAME` and can use the Cloud SQL language connector with private IP and automatic IAM authentication. It must request Vertex credentials via ADC and fetch named secrets at runtime.
7. Bootstrap PostgreSQL once. In an operator shell set `PROJECT` and `ZONE` to the deployed values and choose a temporary postgres password in the password manager.

   ```sh
   gcloud sql users set-password postgres --instance=gce-postgres --project="$PROJECT" --prompt-for-password
   gcloud sql instances describe gce-postgres --project="$PROJECT" --format='value(ipAddresses.ipAddress)'
   gcloud compute ssh gce-app --project="$PROJECT" --zone="$ZONE" --tunnel-through-iap
   ```

   On the VM set `PROJECT` and `REGION`. The instance requires client certificates, so connect through the Cloud SQL Auth Proxy (private IP, VM service account with `cloudsql.client`) and sign in as `postgres` with its password; do not use automatic IAM authentication for this administrator session.

   ```sh
   sudo docker run -d --rm --name sqlproxy --network host \
     gcr.io/cloud-sql-connectors/cloud-sql-proxy:2.21.1 --private-ip --port 5433 \
     "$PROJECT:$REGION:gce-postgres"
   sudo docker run --rm -it --network host postgres:16 psql -X -v ON_ERROR_STOP=1 \
     -v runtime="gce-app@${PROJECT}.iam" -v migrator="gce-migrator@${PROJECT}.iam" \
     "host=127.0.0.1 port=5433 sslmode=disable user=postgres dbname=app"
   sudo docker stop sqlproxy
   ```

   `sslmode=disable` applies only to the loopback hop; the proxy encrypts and authenticates the connection to Cloud SQL.

   Run the following in psql. Temporary role membership lets postgres create the schema for the migrator and configure its future objects.

   ```sql
   BEGIN;
   GRANT :"migrator" TO postgres;
   REVOKE ALL ON DATABASE app FROM PUBLIC;
   GRANT CONNECT ON DATABASE app TO :"runtime", :"migrator";
   REVOKE CREATE ON SCHEMA public FROM PUBLIC;
   CREATE SCHEMA app AUTHORIZATION :"migrator";
   SET LOCAL ROLE :"migrator";
   GRANT USAGE ON SCHEMA app TO :"runtime";
   ALTER DEFAULT PRIVILEGES IN SCHEMA app GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO :"runtime";
   ALTER DEFAULT PRIVILEGES IN SCHEMA app GRANT USAGE ON SEQUENCES TO :"runtime";
   RESET ROLE;
   REVOKE :"migrator" FROM postgres;
   COMMIT;
   ```

   Exit psql and SSH. Rotate and vault the postgres password using the same prompted command. Grant the migration operator impersonation on this service account:

   ```sh
   MIGRATOR="gce-migrator@${PROJECT}.iam.gserviceaccount.com"
   gcloud iam service-accounts add-iam-policy-binding "$MIGRATOR" --project="$PROJECT" \
     --member="user:$OPERATOR_EMAIL" --role=roles/iam.serviceAccountTokenCreator
   ```

   From a private administrative host with VPC reachability, operator ADC and Cloud SQL Auth Proxy v2 installed, run the following. Use the deployed region for `REGION`.

   ```sh
   cloud-sql-proxy --private-ip --auto-iam-authn --impersonate-service-account="$MIGRATOR" \
     "$PROJECT:$REGION:gce-postgres"
   ```

   In another shell on that host, connect with `psql -h 127.0.0.1 -U "gce-migrator@${PROJECT}.iam" -d app`. Run migrations as this role in schema `app` so the default grants apply. Verify runtime DML succeeds and runtime CREATE in that schema fails.

### Deployment acceptance

On deploy day, verify the SHA-256 pins for the Ops Agent installer, Wazuh installer and Wazuh signing key against fresh downloads. Check both startup-script journals and systemd unit status before routing traffic. Reboot each host once for the kernel audit flag, confirm `audit=1` in `/proc/cmdline`, inspect `auditctl -l` and `sshd -T`, and sign in using IAP with a second enrolled operator. ML-KEM is preferred when the packaged SSH supports it. On older Noble packages the allowlist falls back to the packaged hybrid sntrup key exchange when available plus Curve25519. Validate actual negotiation if ML-KEM is a deployment requirement.

After verifying the expected post-reboot configuration, run `gcloud compute instances update "$VM" --zone="$ZONE" --shielded-learn-integrity-policy` for each VM. Gate the demo on the real release digest and one request that exercises SQL and produces a verified alert.

Confirm HTTP redirects, the HTTPS certificate, response headers, the method limit, blocked direct access, and one denied Cloud Armor request in the load balancer logs. Confirm Wazuh shows an active agent and receives a sudo event. Trigger a single `auth.sms_cap_reached` and five `auth.mfa_failed` events in five minutes and check notification delivery. Exercise a backup restore before onboarding real users.

## Lab mode

Use the lab example for the stack and set `iam_mode = "lab"` in **both** stack and bootstrap variables. Full mode remains the default. Run bootstrap and stack from the operator laptop with ADC and the encrypted state setup above. Skip federation. Apply bootstrap first, submit a release ([Lab releases](#lab-releases)) and set its tuple as `release` before the first stack plan. Until a permanent domain is available, use `<edge-ip-with-dashes>.sslip.io` with the reserved edge IPv4 address (for example, `203-0-113-10.sslip.io`). Reserve the address first, so the managed certificate is created once for the final name: `tofu plan -target=google_compute_global_address.edge -out=edge.tfplan && tofu apply edge.tfplan`, read it with `tofu output -raw edge_ip`, set `domain` to the dashed sslip.io name, then plan and apply the rest. Replace the example channel ID with a verified Monitoring email channel. The example recipient `oncall@sparekey.example` is a placeholder. The lab project had no Monitoring channels during the preflight.

| Lab change                                                                                                                                                                                                                                                                                                                                                                          | Consequence                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The app VM runs as `gce-app`, a dedicated service account with **no project roles**. It holds bucket-level `objectViewer` on the release bucket and `secretAccessor` on its own secrets only. The manager keeps the Compute default account (Editor in this project) with only the `logging-write` and `monitoring-write` scopes. Firewall rules select host-specific network tags. | A stolen app token reads releases and the app's secrets, nothing else: no Compute, IAM, SQL Admin, Storage writes or other secrets. Containers cannot reach the metadata server's HTTP endpoint (a `DOCKER-USER` drop rule), so they hold no VM token at all. The manager's tokens are capped by scope to log and metric writes; a dedicated zero-role manager could not ship logs. A principal able to attach the network tags can place another VM in the matching firewall group.                                                                                                                                                                                   |
| The app VM has no Logging role, so its Ops Agent is not installed. rsyslog forwards app events, auth and audit lines over TCP 6514-6516 to the manager, whose Ops Agent ships them from `/var/log/gce-remote`.                                                                                                                                                                      | The six log-based counters and alerts keep working; their entries carry the manager's instance labels. The hop is plain TCP inside the private VPC, limited by firewall and rsyslog to the app's IP. The disk-assisted queue holds up to 1 GB while the manager is down. App VM metrics come from the hypervisor only.                                                                                                                                                                                                                                                                                                                                                 |
| Cloud Build CI and releases are submitted by an operator for an exact pushed commit (`cloudbuild/submit.sh`). Builds run as `cb-ci` / `cb-release` with bucket-level grants only; releases are Docker archives in a private bucket (see [Lab releases](#lab-releases)).                                                                                                             | No GitHub trigger or required check yet: a reviewer records the commit and build ID. No service account keys exist anywhere. Release provenance rests on the source verification step, the operator's Cloud Build identity and the create-only bucket.                                                                                                                                                                                                                                                                                                                                                                                                                 |
| PostgreSQL uses separate built-in users with generated passwords, and lab hosts connect **directly to the private IP** with TLS (`verify-ca` against the instance's own CA) and a Cloud SQL client certificate (`google_sql_ssl_cert`). Password, certificate, key and server CA live in Secret Manager; only the app's own material has an app VM grant.                           | The app VM needs no Cloud SQL role ([Cloud SQL Client](https://docs.cloud.google.com/sql/docs/postgres/iam-roles) is "not required for accessing an instance using IP addresses"). The per-instance CA makes `verify-ca` an identity check ([docs](https://docs.cloud.google.com/sql/docs/postgres/authorize-ssl)); the server certificate has no IP SAN, so `verify-full` cannot be used without Private Service Connect. Passwords and keys persist until rotated and are recoverable from encrypted state by its key holders. Both users explicitly receive PostgreSQL 16's `pg_use_reserved_connections` role to avoid the default Cloud SQL superuser membership. |
| Lab skips the project-level Secret Manager DATA_READ policy, budget and organization policies.                                                                                                                                                                                                                                                                                      | Secret reads depend on existing audit settings. There are no budget notifications from this stack and no organization-wide enforcement against drift. SCC requires separate access.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |

**Check access after bootstrap and before provisioning the stack.** The project-level test granted the operator VM attachment, OS admin login, SQL provisioning, network peering, logging configuration, alert creation, secret IAM, bucket IAM and Cloud Build submission. It denied project IAM, service-account IAM, repository IAM and IAP tunnel policy writes, and IAP tunnel access. The operator's permissions do not establish the future identities' permissions.

1. Re-test `iam.serviceAccounts.actAs` on `cb-ci`, `cb-release` and `gce-app` once they exist, and `cloudsql.sslCerts.create` on the project (Google's pages disagree on whether Editor includes it). If certificate creation is denied, create both certificates as an organizer with `gcloud sql ssl client-certs create lab-app --instance=gce-postgres` (and `lab-migrator`), store cert, key and `gcloud sql instances describe gce-postgres --format='value(serverCaCert.cert)'` in the secrets below, and remove `google_sql_ssl_cert` from the plan. Secret-level IAM, bucket IAM and the access-log bucket writer are managed by the stack.
2. Have an organizer grant the operator `roles/iap.tunnelResourceAccessor` scoped to the target and destination port (22 on both hosts, 443 on the manager). Verify OS Login with 2FA through IAP; public SSH stays closed. Database administration and migrations below need this.
3. Add vendor settings as JSON objects to the secrets in `var.secrets`, for example `{"VONAGE_APPLICATION_ID": "...", "VONAGE_PRIVATE_KEY": "-----BEGIN ..."}` in `vonage`. `gce-app run` accepts keys with the prefixes `VONAGE_`, `GRADIUM_`, `TAVILY_`, `CLICKHOUSE_`, `SMS_`, `DEMO_` and `VERTEX_`, and rejects anything else. A missing secret version is skipped. The stack generates `AUTH_SECRET` (`gce-app-auth`) and sets `DATABASE_URL`, `AUTH_ORIGIN`, `EDGE_IP_HEADER` (`x-edge-client`, overwritten by the load balancer with the client IP) and `PORT`. Values reach the docker CLI through its environment, never argv. Host root and Docker administrators can read them, and Docker persists them on the boot disk.
4. Bootstrap PostgreSQL once. Set `gcloud sql users set-password postgres --instance=gce-postgres --prompt-for-password` with a password from the password manager. Stage the migrator certificate and that password on the app VM's tmpfs over IAP (`gce-app psql` and `gce-app migrate` delete them after use):

   ```sh
   ssh_app() { gcloud compute ssh gce-app --project="$PROJECT" --zone="$ZONE" --tunnel-through-iap "$@"; }
   stage() { ssh_app --command="sudo install -D -m 0600 /dev/stdin /run/gce-migrate/$1"; }
   gcloud secrets versions access latest --secret=gce-sql-migrator-cert --project="$PROJECT" | stage cert
   gcloud secrets versions access latest --secret=gce-sql-migrator-key --project="$PROJECT" | stage key
   read -rs PGPW && printf '%s' "$PGPW" | stage password && unset PGPW
   ssh_app -- -t sudo gce-app psql postgres
   ```

   Run:

   ```sql
   BEGIN;
   REVOKE ALL ON DATABASE app FROM PUBLIC;
   GRANT CONNECT ON DATABASE app TO lab_app, lab_migrator;
   GRANT CREATE ON DATABASE app TO lab_migrator;
   REVOKE CREATE ON SCHEMA public FROM PUBLIC;
   GRANT USAGE, CREATE ON SCHEMA public TO lab_migrator;
   GRANT USAGE ON SCHEMA public TO lab_app;
   COMMIT;
   ```

   Stage the certificate again with the migrator password (`gcloud secrets versions access latest --secret=gce-sql-migrator | stage password`) and open `sudo gce-app psql lab_migrator`. Before the first migration, set the grants for objects this role creates:

   ```sql
   ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO lab_app;
   ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE ON SEQUENCES TO lab_app;
   ```

   Run migrations from the active release with the same staging and `ssh_app -- sudo gce-app migrate` (it runs `/app/api/migrate.js` from the release image as `lab_migrator`). Keep migrations backward compatible with the previous release so rollback stays possible. Verify `lab_app` can read and write application rows but cannot create tables in `public`, create schemas or assume `cloudsqlsuperuser`. Rotate passwords or certificates with a reviewed plan replacing `random_password.sql` or `google_sql_ssl_cert.client`, then restart `gce-app` to load the latest versions.

5. After deploying the first release, reboot the app host once. Check the current boot with `journalctl -b -u google-startup-scripts.service`, `systemctl status gce-app` and the last `release.activated` and `app.starting` lines in `/var/log/gce-app/events.log`. `sudo docker inspect --format '{{.State.Running}} {{.Image}}' gce-app` must report `true` and the promoted image ID.

### Lab releases

Bootstrap in lab mode enables Cloud Build and creates three private regional buckets in `europe-west3` with uniform access, public access prevention and access logging, plus two build identities without keys:

| Bucket                   | Contents and lifecycle                                                                                                                                 | Grants                                                                                                |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------- |
| `<project>-cb-source`    | Source archives from `submit.sh`; deleted after 7 days.                                                                                                | `cb-ci`, `cb-release`: `objectViewer`.                                                                |
| `<project>-cb-logs`      | Build logs (`logging: GCS_ONLY`); versioned, deleted after 90 days.                                                                                    | `cb-ci`, `cb-release`: `objectUser`, `legacyBucketReader`.                                            |
| `<project>-gce-releases` | Docker archives and `release.json` under `releases/<sha>/<build-id>/`; versioned, never expired while live; replaced generations expire after 30 days. | `cb-release`: `objectCreator` (create only: no read, overwrite or delete). `gce-app`: `objectViewer`. |

Neither build identity can read OpenTofu state, VM metadata, SQL or runtime secrets, and neither can write the other's outputs. The Cloud Build user-specified-account page also lists `roles/logging.logWriter`, which lab mode cannot grant. Builds use `GCS_ONLY` logging to avoid it. If the first submission still fails on a logging or bucket permission, record the exact error and ask an organizer; do not switch to the default build account.

**CI for a commit.** Push the commit, then from any clone (the working tree is never read):

```sh
PROJECT=berlinhack26ber-4351 cloudbuild/submit.sh ci <40-character-sha>
```

The script mirrors the remote afresh, refuses shallow history, unpushed commits and tracked `.env`, state, tfvars or plan files, uploads `git archive <sha>` plus a bundle of every remote ref (branches, tags, pull request heads) create-only, and submits `cloudbuild/ci.yaml` from that archive as `cb-ci`. The first step proves the upload equals the commit and that the bundle is full history, then the build runs every gate from `AGENTS.md`: Gitleaks over the restored history, Semgrep, Trivy (filesystem and the Compose policy), frozen install, format, lint, types, audit, `bun test` and the built API against a disposable PostgreSQL 17 on the build network, the release bundle smoke, and both web renderers with budgets and Playwright. Record the commit and build ID in the pull request.

**Release.** For a reviewed commit on `main` that passed CI:

```sh
PROJECT=berlinhack26ber-4351 cloudbuild/submit.sh release <40-character-sha>
```

`cloudbuild/release.yaml` runs as `cb-release`: verify the source and that the commit is on `main`, build the `linux/amd64` image (self-contained API and migration bundles, migrations, static files; distroless, UID 65532), scan the archive with Trivy (HIGH/CRITICAL vulnerabilities and secrets fail), then upload `image.tar` and `release.json` with `ifGenerationMatch=0`. The log ends with the tuple to promote:

```hcl
release = { object = "releases/<sha>/<build-id>/image.tar", generation = "<generation>", sha256 = "<sha256>", image = "sha256:<image-id>" }
```

`gcloud storage cat gs://<project>-gce-releases/releases/<sha>/<build-id>/release.json` returns the same tuple with commit and build ID.

**Promote.** In a reviewed change, move the current `release` to `previous_release` and paste the new tuple as `release`. `tofu plan` must show only the `app-release` and `app-release-previous` metadata of `gce-app` changing in place. Apply it, then restart the service: `ssh_app -- sudo systemctl restart gce-app` (or `gcloud compute instances reset gce-app --zone="$ZONE"` without IAP). On start, `gce-app release` downloads exactly that generation, checks its SHA-256 before `docker load`, checks that the loaded image ID matches, copies `/app/web` into `/var/lib/gce-app/releases/<image-id>/web` (root:caddy, 0750) and points `/var/lib/gce-app/current` at it. It keeps the previous release loaded and prunes others. Caddy serves the static files with the SPA fallback and sends only `/api/*`, `/auth/*` and `/guest/*` to the container. Probe `https://$DOMAIN/`, one asset, `/auth/session` and a voice WebSocket upgrade.

**Rollback.** Swap `release` and `previous_release` in a reviewed change, apply and restart. The previous image and static files are already on the VM; the bucket still holds its object generation. A single VM restart interrupts traffic. Schema rollback needs a separately tested restore when a migration is not backward compatible.

**Failure drill.** Before the first real promotion, promote a copy of a valid tuple with one hex digit of `sha256` changed. Expected: `gce-app.service` fails to start, `/var/log/gce-app/events.log` and Cloud Logging (via the manager) show one `release.checksum_mismatch` per start attempt, `docker images` shows no new image and restarts do not download again. Restore the correct tuple and confirm `release.activated`. Record build ID, tuple, events and timings for the evidence log in `docs/SECURITY.md`. A failed verification leaves the app stopped rather than running an unverified archive.

**Switch to full mode.** Obtain project IAM and WIF administration, billing-account budget access and the verified channel. Organization policy management additionally needs the appropriate hierarchy and roles. Apply bootstrap with `iam_mode = "full"`, then provision the federation root as in step 3. Set the stack to `iam_mode = "full"` with the federation release email and billing account. For an empty database follow step 7 after applying the reviewed plan.

For an existing lab database, schedule a maintenance window and verify a backup. Stop app and migration traffic and disable login for both lab roles as postgres before cutover. Apply the full stack to provision the IAM users. Connect to database `app` as `postgres` with psql variables `runtime=gce-app@$PROJECT.iam` and `migrator=gce-migrator@$PROJECT.iam`, substituting the project ID. The following transaction assumes the dedicated `lab_migrator` owns only this application's objects and neither role membership below was previously granted to `postgres`. Check ownership of shared objects (databases and tablespaces) first because `REASSIGN OWNED` also transfers those.

```sql
BEGIN;
GRANT lab_migrator, :"migrator" TO postgres;
REVOKE ALL ON DATABASE app FROM PUBLIC;
GRANT CONNECT ON DATABASE app TO :"runtime", :"migrator";
GRANT CREATE ON DATABASE app TO :"migrator";
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT USAGE, CREATE ON SCHEMA public TO :"migrator";
GRANT USAGE ON SCHEMA public TO :"runtime";
-- Transfer the public application objects, drizzle schema, ledger and ledger sequence.
REASSIGN OWNED BY lab_migrator TO :"migrator";
SET LOCAL ROLE :"migrator";
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO :"runtime";
GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO :"runtime";
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO :"runtime";
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE ON SEQUENCES TO :"runtime";
RESET ROLE;
REVOKE lab_migrator, :"migrator" FROM postgres;
COMMIT;
```

Run the repository migrations as the IAM migrator and verify the IAM runtime can read and write application rows and cannot create tables in `public`. Revoke the old users' grants/default privileges and remove the abandoned password users after checking their dependencies. Switch the application to private IAM database authentication, restart the hosts to consume updated metadata, and verify SQL, private image pulls, IAP, Wazuh and alert delivery before resuming traffic. The mode switch changes infrastructure grants and identities; PostgreSQL object ownership requires a database administrator.

## Controls and evidence

| Control                                                                                      | Implementation                           | Standard or guidance                                       |
| -------------------------------------------------------------------------------------------- | ---------------------------------------- | ---------------------------------------------------------- |
| Default-deny private ingress, IAP-only administration, NAT, flow logs                        | network.tf, hosts.tf                     | CIS Google Cloud Foundations Benchmark, Networking and VMs |
| TLS 1.2+, managed cert, WAF SQLi/XSS/LFI/RCE rules, throttle 1000 requests per IP per minute | edge.tf                                  | OWASP ASVS communications and validation                   |
| Shielded Boot, OS Login 2FA, sshd allowlist, audit rules, automatic security updates         | hosts.tf, host/common.sh                 | NIST SP 800-53 IA-2, AU-2, SI-2                            |
| Wazuh enrollment limited to the app IP, host monitoring, IAP-only dashboard                  | host/manager.sh.tftpl, host/app.sh.tftpl | BSI IT-Grundschutz DER.1                                   |
| Loopback publication, remapped namespaces, read-only root, restricted methods and headers    | host/app.sh.tftpl, host/Caddyfile        | OWASP ASVS configuration                                   |
| Encrypted state and saved plans, private versioned bucket, short-lived CI federation         | versions.tf, bootstrap/, federation/     | NIST SP 800-53 SC-28, AC-6                                 |
| Per-secret IAM, repository-scoped image pull/publish, managed vulnerability scanning         | data.tf, bootstrap/main.tf               | NIST SP 800-53 AC-6, RA-5                                  |
| Private PostgreSQL, encrypted connections, IAM login, backups, PITR, deletion guards         | data.tf                                  | CIS Google Cloud Foundations Benchmark, Cloud SQL          |
| Auth/audit/journal collection, 90-day security log copy, six counters and alerts, budget     | observability.tf, host/common.sh         | NIST SP 800-53 AU-6, AU-11                                 |
| Optional project policies for OS Login, Shielded VMs, external IPs, SA keys and public SQL   | org-policy/                              | CIS Google Cloud Foundations Benchmark, IAM and Networking |

Cloud SQL manages PostgreSQL's `pg_hba.conf`. The equivalent controls here are a private address with no authorized networks, `TRUSTED_CLIENT_CERTIFICATE_REQUIRED` transport (clients must present a certificate the instance trusts: the Cloud SQL connector or Auth Proxy in full mode, a `google_sql_ssl_cert` client certificate in lab mode), named IAM users and database grants. There is no per-role client CIDR rule. The app and migrator use separate service accounts. The optional project policies require org-policy permissions and a compatible organization hierarchy. Review their effect on existing resources before enabling them.

References include the [CIS Google Cloud benchmarks](https://www.cisecurity.org/benchmark/google_cloud_computing_platform), [OWASP ASVS](https://owasp.org/www-project-application-security-verification-standard/), [NIST SP 800-53](https://csrc.nist.gov/pubs/sp/800/53/r5/upd1/final), and [BSI IT-Grundschutz](https://www.bsi.bund.de/EN/Topics/ITGrundschutz/itgrundschutz_node.html).

## Cost and limits

Allow roughly **USD 180–300 per month** as a planning estimate for 730 on-demand hours in Frankfurt at low traffic. The two VMs and disks account for roughly $105–155, single-zone SQL and backups $45–80, and the edge, Armor, NAT and modest logging/storage $30–65. Actual charges depend on region, log ingestion (especially execve), egress, registry scanning and storage. The default monthly_budget of 250 in the billing account currency sends notifications at 50%, 90% and 100%. It does not stop spending. Vendor usage, tax, credits and sustained heavy traffic are outside the estimate. Check the [Google Cloud calculator](https://cloud.google.com/products/calculator), [VM pricing](https://cloud.google.com/products/compute/pricing/general-purpose), [SQL pricing](https://cloud.google.com/sql/pricing), and [load balancer pricing](https://cloud.google.com/load-balancing/pricing).

This spike has one application VM, one manager, zonal SQL and an HTTP backend hop inside the VPC. App VM replacement interrupts service. Switching from `metadata_startup_script` to `metadata["startup-script"]` replaces existing VMs once. Subsequent script edits update metadata in place and take effect on the next boot. Manager replacement deletes its boot disk, including local Wazuh indexes and enrollment state. Define backup, certificate renewal, agent re-enrollment and SIEM retention procedures before production. The 90-day Cloud Logging sink supplements the project's existing routing and retention. Google-required audit retention, duplicate default routes, disk logs and Wazuh retention are separate. Full execve records can contain command arguments. Keep credentials out of command lines. Egress uses NAT without vendor destination filtering. Cloud Armor tuning, Wazuh upgrades and checked installer hash refreshes require an operator. Use the console to activate SCC Standard at the appropriate scope and onboard Aikido separately. App-level MFA, secret rotation, image-policy enforcement and application-specific SQL migrations remain application or release responsibilities.

## Verification and teardown

Run `tofu fmt -check -recursive` here and `tofu init -backend=false` followed by `tofu validate` in each of the three roots. Run `shellcheck` on `cloudbuild/*.sh` and on rendered startup scripts, and `caddy validate` (2.6.2, the Ubuntu 24.04 package) on both renderings of `host/Caddyfile`. From the repository root run `docker run --rm -v "$PWD":/src aquasec/trivy:0.69.1 config --severity HIGH,CRITICAL --exit-code 1 /src/infra/gcp-vm`. The scan found zero HIGH or CRITICAL findings with no suppressions. Static checks do not exercise cloud IAM, guest boot or notifications.

Retire DNS and preserve required SQL backups, SIEM data and audit logs. Set `sql_deletion_protection=false` and apply the reviewed change before destroying the stack. Review the stack destroy plan, including secrets and images. OpenTofu abandons the IAM database users and app database during teardown so PostgreSQL grants and ownership do not block deletion. Deleting the SQL instance removes both. Remove individual operator grants, then destroy federation. Keep the bootstrap bucket while encrypted state versions or recovery records are required. For deliberate final decommissioning, archive the state and key separately, migrate any bootstrap backend off the bucket, empty retained object generations after the retention period and remove the bucket lifecycle guard in a reviewed change. Bootstrap leaves enabled APIs in place.
