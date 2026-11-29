# Hardened Compute Engine spike

One public HTTPS origin serves the SPA and API. The backend group has a single zonal member. Caddy forwards to a non-root container on loopback. The example runs Google's digest-pinned HTTP hello image until a Bun release is available.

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

Use the lab example for the stack and set `iam_mode = "lab"` in **both** stack and bootstrap variables. Full mode remains the default. Run bootstrap and stack from the operator laptop with ADC and the encrypted state setup above. Skip federation. Until a permanent domain is available, use `<edge-ip-with-dashes>.sslip.io` with the reserved edge IPv4 address (for example, `203-0-113-10.sslip.io`). Reserve the address first, so the managed certificate is created once for the final name: `tofu plan -target=google_compute_global_address.edge -out=edge.tfplan && tofu apply edge.tfplan`, read it with `tofu output -raw edge_ip`, set `domain` to the dashed sslip.io name, then plan and apply the rest. Replace the example channel ID with a verified Monitoring email channel. The example recipient `oncall@sparekey.example` is a placeholder. The lab project had no Monitoring channels during the preflight.

| Lab change                                                                                                   | Consequence                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| ------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Both hosts use the default Compute Engine service account. Firewall rules select host-specific network tags. | A principal able to attach those tags can place another VM in the matching firewall group. The manager's OAuth scopes permit logging and metric writes. The app needs `cloud-platform` for Secret Manager. Its metadata access tokens can exercise **all** applicable IAM grants held by that identity, including inherited Editor if present. The stack grants access to the named runtime secrets and app SQL password. Inherited grants may extend further. |
| The operator publishes the digest from the laptop using existing Artifact Registry rights.                   | Release provenance and operator credential security depend on the laptop. Private pulls require an existing VM reader grant.                                                                                                                                                                                                                                                                                                                                   |
| PostgreSQL uses separate built-in users. Each gets a generated password in a regional secret.                | Passwords persist until rotated and are recoverable from encrypted state by its key holders. Both users explicitly receive PostgreSQL 16's `pg_use_reserved_connections` role to avoid the default Cloud SQL superuser membership. This permits use of reserved connection slots when configured. Only the runtime password has an explicit VM accessor grant.                                                                                                 |
| Lab skips the project-level Secret Manager DATA_READ policy, budget and organization policies.               | Secret reads depend on existing audit settings. There are no budget notifications from this stack and no organization-wide enforcement against drift. SCC requires separate access.                                                                                                                                                                                                                                                                            |

**Check access after bootstrap and before provisioning the stack.** The project-level test granted the operator VM attachment, OS admin login, SQL provisioning, network peering, logging configuration, alert creation, secret IAM and bucket IAM. It denied project IAM, service-account IAM, repository IAM and IAP tunnel policy writes, and IAP tunnel access. Compute was disabled and the default service account returned HTTP 404. The operator's permissions do not establish the future VM identity's permissions.

1. Verify the default account exists and is enabled. Use IAM Policy Troubleshooter or ask an organizer to verify the operator can act as that account. Verify the account can write logs and metrics, connect to/get the SQL instance, pull the private repository and predict on Vertex AI. If any are absent, ask an organizer for the corresponding narrow grants before deploying. Secret-level IAM and the access-log bucket writer are managed by the stack. Keep state bucket access limited to platform operators.
2. Have an organizer grant the operator `roles/iap.tunnelResourceAccessor` scoped to the target and destination port (22 on both hosts, 443 on the manager). Verify OS Login with 2FA through IAP; public SSH stays closed.
3. Publish from the laptop using `gcloud auth configure-docker europe-west3-docker.pkg.dev`, push the release to the deployed repository, then set the digest-qualified image in the stack. The app host runs a pinned Auth Proxy using private IP and client certificates. The container receives its socket and a `DATABASE_URL` built from Secret Manager at each service start. Host root and Docker administrators can read these credentials. Docker persists the URL on the boot disk; rotate after snapshotting or decommissioning.

   The release image is `backend/api/Dockerfile`: the API serves the built web app next to `/api`, `/auth` and `/guest`. Build and push it from the repository root:

   ```sh
   REV=$(git rev-parse --short HEAD)
   IMAGE=europe-west3-docker.pkg.dev/$PROJECT/gce-app/sparekey
   docker build --platform linux/amd64 -f backend/api/Dockerfile --build-arg VITE_PUBLIC_RELEASE="$REV" -t "$IMAGE:$REV" .
   docker push "$IMAGE:$REV"
   gcloud artifacts docker images describe "$IMAGE:$REV" --format='value(image_summary.fully_qualified_digest)'
   ```

   Each secret in `secrets` holds one JSON object of container environment variables; the host skips a secret without a version. `app-env` carries `AUTH_SECRET` (and optionally `DEMO_KEY_BOX_CODE`), `vonage` carries `VONAGE_APPLICATION_ID` and `VONAGE_PRIVATE_KEY`. Values must be single-line. Add versions from stdin, for example `python3 -c 'import json,secrets; print(json.dumps({"AUTH_SECRET": secrets.token_hex(32)}))' | gcloud secrets versions add app-env --data-file=-`. The unit sets `AUTH_ORIGIN` from `domain` and `EDGE_IP_HEADER=x-client-ip`; the load balancer writes `X-Client-Ip` from the client address. Never set `DEMO_TOTP_CODE` here.

4. Connect to database `app` through the private Auth Proxy as `postgres` using the operator's vaulted password. Run:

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

   Reconnect to the same database as `lab_migrator` using its password prompt. Before running migrations, set the grants for objects this role creates:

   ```sql
   ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO lab_app;
   ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE ON SEQUENCES TO lab_app;
   ```

   Run migrations as `lab_migrator` in schema `public`. Verify `lab_app` can read and write application rows but cannot create tables in `public`, create schemas or assume `cloudsqlsuperuser`. Rotate credentials with a reviewed plan replacing the corresponding `random_password.sql` resource, then restart the app service to load the latest version.

   Without IAP access, run both steps server-side with `gcloud sql import sql` instead. Put the grant block above in one file and import it with `--user=postgres`. Build the data locally: start a throwaway `postgres:16`, run `bun run db:migrate`, `bun run db:seed` (with the production `AUTH_SECRET` and `AUTH_ORIGIN`, because the TOTP secret is encrypted with them) and `seed:demo`. Dump with pg_dump 16: `pg_dump --no-owner --no-privileges -n public -n drizzle`. Remove `\restrict`/`\unrestrict`, `CREATE SCHEMA public` and `COMMENT ON SCHEMA public`, prepend the two `ALTER DEFAULT PRIVILEGES` lines, wrap the file in `BEGIN;`/`COMMIT;` and import it with `--user=lab_migrator`. Stage both files in a temporary private bucket readable by the instance's `serviceAccountEmailAddress`, and delete the bucket afterwards: the dump holds password and token hashes. This works only on an empty database; later migrations need the Auth Proxy path.

5. After deploying the release, reboot the app host once. On the host, check the current boot with `journalctl -b -u google-startup-scripts.service` and confirm the startup script exited with status 0. Run `sudo docker inspect --format '{{.State.Running}} {{.Config.Image}}' gce-app` and confirm it reports `true` and the digest-qualified image from the release.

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

Cloud SQL manages PostgreSQL's `pg_hba.conf`. The equivalent controls here are a private address with no authorized networks, `TRUSTED_CLIENT_CERTIFICATE_REQUIRED` transport (only the Cloud SQL connector or Auth Proxy, which present client certificates, can connect, so administrative sessions also go through the Auth Proxy), named IAM users and database grants. There is no per-role client CIDR rule. The app and migrator use separate service accounts. The optional project policies require org-policy permissions and a compatible organization hierarchy. Review their effect on existing resources before enabling them.

References include the [CIS Google Cloud benchmarks](https://www.cisecurity.org/benchmark/google_cloud_computing_platform), [OWASP ASVS](https://owasp.org/www-project-application-security-verification-standard/), [NIST SP 800-53](https://csrc.nist.gov/pubs/sp/800/53/r5/upd1/final), and [BSI IT-Grundschutz](https://www.bsi.bund.de/EN/Topics/ITGrundschutz/itgrundschutz_node.html).

## Cost and limits

Allow roughly **USD 180–300 per month** as a planning estimate for 730 on-demand hours in Frankfurt at low traffic. The two VMs and disks account for roughly $105–155, single-zone SQL and backups $45–80, and the edge, Armor, NAT and modest logging/storage $30–65. Actual charges depend on region, log ingestion (especially execve), egress, registry scanning and storage. The default monthly_budget of 250 in the billing account currency sends notifications at 50%, 90% and 100%. It does not stop spending. Vendor usage, tax, credits and sustained heavy traffic are outside the estimate. Check the [Google Cloud calculator](https://cloud.google.com/products/calculator), [VM pricing](https://cloud.google.com/products/compute/pricing/general-purpose), [SQL pricing](https://cloud.google.com/sql/pricing), and [load balancer pricing](https://cloud.google.com/load-balancing/pricing).

This spike has one application VM, one manager, zonal SQL and an HTTP backend hop inside the VPC. App VM replacement interrupts service. Switching from `metadata_startup_script` to `metadata["startup-script"]` replaces existing VMs once. Subsequent script edits update metadata in place and take effect on the next boot. Manager replacement deletes its boot disk, including local Wazuh indexes and enrollment state. Define backup, certificate renewal, agent re-enrollment and SIEM retention procedures before production. The 90-day Cloud Logging sink supplements the project's existing routing and retention. Google-required audit retention, duplicate default routes, disk logs and Wazuh retention are separate. Full execve records can contain command arguments. Keep credentials out of command lines. Egress uses NAT without vendor destination filtering. Cloud Armor tuning, Wazuh upgrades and checked installer hash refreshes require an operator. Use the console to activate SCC Standard at the appropriate scope and onboard Aikido separately. App-level MFA, secret rotation, image-policy enforcement and application-specific SQL migrations remain application or release responsibilities.

## Verification and teardown

Run `tofu fmt -check -recursive` here and `tofu init -backend=false` followed by `tofu validate` in each of the three roots. From the repository root run `docker run --rm -v "$PWD":/src aquasec/trivy:0.69.1 config --severity HIGH,CRITICAL --exit-code 1 /src/deploy/gcp-vm`. The scan found zero HIGH or CRITICAL findings with no suppressions. Static checks do not exercise cloud IAM, guest boot or notifications.

Retire DNS and preserve required SQL backups, SIEM data and audit logs. Set `sql_deletion_protection=false` and apply the reviewed change before destroying the stack. Review the stack destroy plan, including secrets and images. OpenTofu abandons the IAM database users and app database during teardown so PostgreSQL grants and ownership do not block deletion. Deleting the SQL instance removes both. Remove individual operator grants, then destroy federation. Keep the bootstrap bucket while encrypted state versions or recovery records are required. For deliberate final decommissioning, archive the state and key separately, migrate any bootstrap backend off the bucket, empty retained object generations after the retention period and remove the bucket lifecycle guard in a reviewed change. Bootstrap leaves enabled APIs in place.
