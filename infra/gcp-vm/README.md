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

1. From this directory copy each root's `terraform.tfvars.example` to `terraform.tfvars` and fill in the placeholders. Supply `TF_VAR_state_passphrase` from a password manager in each shell. Use a random value of at least 32 characters and escrow it separately from state. A lost key makes state and saved plans unrecoverable.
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

Run `tofu fmt -check -recursive` here and `tofu init -backend=false` followed by `tofu validate` in each of the three roots. From the repository root run `docker run --rm -v "$PWD":/src aquasec/trivy:0.69.1 config --severity HIGH,CRITICAL --exit-code 1 /src/infra/gcp-vm`. The scan found zero HIGH or CRITICAL findings with no suppressions. Static checks do not exercise cloud IAM, guest boot or notifications.

Retire DNS and preserve required SQL backups, SIEM data and audit logs. Set `sql_deletion_protection=false` and apply the reviewed change before destroying the stack. Review the stack destroy plan, including secrets and images. OpenTofu abandons the IAM database users and app database during teardown so PostgreSQL grants and ownership do not block deletion. Deleting the SQL instance removes both. Remove individual operator grants, then destroy federation. Keep the bootstrap bucket while encrypted state versions or recovery records are required. For deliberate final decommissioning, archive the state and key separately, migrate any bootstrap backend off the bucket, empty retained object generations after the retention period and remove the bucket lifecycle guard in a reviewed change. Bootstrap leaves enabled APIs in place.
