# PR #7 judge ruling (`infra/gce` @ c7f6fa5)

Judge: opus-5.5, read-only. Sources: the code at c7f6fa5, provider v8.12.0 source and docs, Google API reference, a Caddy v2.6.2 binary, and live public downloads on 2026-11-28. S = Sol report, N = Neon report.

## Rulings

| # | Finding (source) | Ruling | Sev | Reason → minimal fix |
|---|---|---|---|---|
| 1 | Sink IAM binding for a same-project log bucket (S1; N7 IAM-condition part) | **agree** | blocker | Logging API: *"Sinks that have a destination that is a log bucket in the same project as the sink cannot have a writerIdentity."* Then `member = ""` and apply fails. If a writer identity did come back, the binding would be redundant. → Delete `google_project_iam_member.sink` (observability.tf:24-32). Neon's condition point becomes moot. |
| 2 | Budget hardcodes USD (S2) | **agree** | blocker | Budget API: currencyCode *"must match the currency of the billing account"*. A Berlin billing account is very likely EUR. → Drop `currency_code`. Rename `monthly_budget_usd` to `monthly_budget`. Fix the README text. |
| 3 | **NEW**: budget with user ADC | new | blocker | Provider 8.12 `billing_budget` doc: *"If you are using User ADCs … you must specify a `billing_project` and set `user_project_override` to true."* README step 0 uses user ADC. → Add `provider "google" { alias = "billing", project = var.project_id, billing_project = var.project_id, user_project_override = true }` and set `provider = google.billing` on the budget only. |
| 4 | Digest change replaces the app VM; a common.sh change replaces the manager (S5). "Edits in place" (N4a) | S5 **agree**, N4a **disagree** | **blocker** (raised) | Provider doc: `metadata_startup_script` *"forces the instance to be recreated"*. **New, verified in provider code:** the new VM keeps the same `.id`, so `resource_compute_instance_group.go:439-452` sends no `addInstances` call. The LB has 0 backends until a second apply (not tested live). → Pass the image through `metadata = { app-image = var.image }`, which updates in place, and read it at boot. Deploy = apply + `gcloud compute instances reset gce-app`. README: apply again after any app VM replacement. |
| 5 | Reboot reruns apt and pull, so a NAT or registry outage stops the app (S4b, N4b) | **disagree** | – | `gce-app.service` and `caddy` are enabled units. `--pull=never` uses the cached image. The `Requires=docker` restart brings the app back. A script that aborts after line 9 leaves the app running. |
| 6 | Hash pins on mutable installer URLs (S4a, N2) | **partial** | should | All three hashes match today: ops `d8c4…`, wazuh-install `5623…` (embeds `wazuh_version="4.14.11"`, the same as the agent pin), key `a378…`. Not broken now. Upstream changes will break first boot or a VM replacement later. → Run the Ops Agent and Wazuh blocks **after** `systemctl restart gce-app`, non-fatal (`… \|\| logger -p auth.err -t gce-boot "telemetry install failed"`). Re-check the hashes on deploy day. |
| 7 | `umask 077` breaks wazuh-install (N1) | **disagree** | – | `wazuh-install.sh` `main()` sets `umask 177` itself (line 2915). It explicitly chmods the keyring, list and template to 644 (lines 1596, 1951-1954) and waits for the apt lock. The outer umask has no effect. |
| 8 | `service_shell` rule matches root (N3a) | **agree** | should (pre-demo) | `euid<1000` includes 0. The startup script at every boot, cron `/bin/sh -c` every hour and apt timers all exec bash or dash as root, so the alert fires most hours. → Use `-F euid>=1 -F euid<1000` on both rules. Run `ausearch -k service_shell` for 1 h and exclude any remaining daemon. |
| 9 | Container shells missed (N3b) | **partial** | should (tied to #10) | Remapped UIDs (≥100000) and overlay inodes are outside the rule. That is correct, but a distroless image has no shell. Neon's `auid=unset` combo is too broad. → Add `-a always,exit -F arch=b64 -S execve,execveat -F uid>=100000 -k container_exec`. **Required** if #10 is applied, because dockerd children have an unset auid. |
| 10 | Blanket execve auditing, argv in logs (S7, N6) | **partial** | should | Volume, cost and argv exposure on both VMs are real. LB full sampling is security evidence: keep it. SQL logging does not log parameters (default `log_parameter_max_length_on_error=0`). → Change common.sh:36-37 to `-F auid>=1000 -F auid!=unset -k execution`, together with #9. |
| 11 | Secret Manager reads not in the sink (S10, N7) | **agree** | should | The filter only routes `gce_instance`, LB and SQL resources plus setIamPolicy. `AccessSecretVersion` logs as `audited_resource`. → Add `OR protoPayload.serviceName="secretmanager.googleapis.com"`. The extra audit types, the duplicate bucket and the lock are nits: raising retention to 90 d gives the copy a purpose. Do not lock it (that blocks teardown). |
| 12 | Caddy ignores GFE forwarded headers (S3, N5b) | **agree** | should | Caddy 2.6.2 drops untrusted `X-Forwarded-*`, so the app sees `http` and the GFE IP. **Neon's fix breaks boot:** a real v2.6.2 binary says `unrecognized servers option 'trusted_proxies'`, and `caddy validate` runs under `set -e`. → Put the option on the handler: `reverse_proxy 127.0.0.1:18080 { trusted_proxies 130.211.0.0/22 35.191.0.0/16 }` (validated). |
| 13 | Universe Caddy unpatched (N5a) | **partial** | nit | Noble ships `2.6.2-6ubuntu0.24.04.3`, so it gets updates. Only the GFE can reach it. |
| 14 | WIF condition: only repo and ref (S8, N8) | **agree** | should | `pull_request_target`, or any workflow on main, satisfies `ref == refs/heads/main`. → Append `&& assertion.event_name == 'push' && assertion.workflow_ref.startsWith('<owner>/<repo>/.github/workflows/release.yml@')`. Numeric-ID validation: nit. |
| 15 | No usable DB bootstrap or migration path (S6, N9) | **agree** | should | `postgres` has no password, IAM users cannot CREATE in `app`, forwarding is off, and no host has psql. **Also:** `gce-migrator` is on no VM, so nobody can act as it. → Runbook: `gcloud sql users set-password postgres --prompt-for-password`. Over IAP SSH, run `docker run --rm -it postgres:16 psql "host=<ip> sslmode=require user=postgres dbname=app"` and grant. Give the operator `roles/iam.serviceAccountTokenCreator` on `gce-migrator` for `cloud-sql-proxy --private-ip --auto-iam-authn --impersonate-service-account`. Then rotate the postgres password. |
| 16 | 120 req/min per IP on all paths, no JSON parsing (S11) | **agree** | should | Judges behind one venue NAT IP, plus SPA assets and API calls, will get 429s during the demo. WAF sensitivity 1 on raw JSON bodies gives false positives. → Raise to about 1000/60 s. Add a tight rule for auth and SMS paths once they are known. Add `advanced_options_config { json_parsing = "STANDARD" }`. The body-prefix limit is inherent (nit). |
| 17 | Wazuh enrollment has no password (S9) | **partial** | nit | 1515 is limited to the app IP (VPC + ufw), and the container shares that IP. → Optional: a DOCKER-USER DROP to `${manager_ip}`. |
| 18 | Default-deny is dead code (N12) | **agree** | nit | Rule 2000 matches `*`. → Comment it, or set the default to `allow`. |
| 19 | Placeholder passes the probe (S12) | **agree** | nit | → Gate the demo on the real digest and one app→SQL→alert smoke test. |
| 20 | e2-small memory (N10) | **partial** | nit | 2 GB fits. e2-medium is cheap insurance. |
| 21 | SQL name, ssl_mode, flags (N11) | **partial** | nit | Name reuse only matters on destroy/recreate (deletion protection is on). `ssl_mode`: **disagree**. ENCRYPTED_ONLY meets CIS, the connector already does mTLS, and TRUSTED_CLIENT_CERTIFICATE_REQUIRED would break #15. Flags: add `log_temp_files="0"` and `log_lock_waits="on"` (Trivy MEDIUM, cheap points). |
| 22 | Misc wiring (N13) | **partial** | nit | `depends_on` secret and inference IAM: agree. `GOOGLE_CLOUD_PROJECT`: disagree, ADC reads it from metadata. Retention wording: reword. CRM v1 org-policy: disagree, still supported. |
| 23 | **NEW**: apt lock race on first boot | new | should | Ubuntu's `apt-daily*.timer` has `Persistent=true`, so it often runs right at first boot. `apt-get` fails at once on the lock, `set -e` aborts, and the LB stays unhealthy. The Wazuh installer waits; common.sh and app.sh do not. → Add `-o DPkg::Lock::Timeout=600` to every `apt-get` in common.sh:8-9 and app.sh:1,52-53. |
| 24 | **NEW**: Shielded VM integrity after the `audit=1` reboot | new | nit | The changed kernel cmdline fails the late-boot baseline, so integrity monitoring logs a failure. → Acceptance step: `gcloud compute instances update <vm> --zone … --shielded-learn-integrity-policy` after the reboot. |

Unverified: the first apply may 404 on an alert policy created right after its metric. If it does, apply again.

## Confirmed fix checklist (in order)

- [ ] 1. observability.tf: delete `google_project_iam_member.sink` (#1).
- [ ] 2. observability.tf/variables.tf/README: drop `currency_code` and rename to `monthly_budget` (#2).
- [ ] 3. versions.tf: add the `google.billing` alias with `billing_project` and `user_project_override = true`. Set `provider = google.billing` on `google_billing_budget` (#3).
- [ ] 4. hosts.tf and app.sh.tftpl: pass the image through `metadata.app-image`, not the template. The script and unit read it from the metadata server. README: deploy = apply + reset, and run apply again after any app VM replacement. Document that manager replacement loses Wazuh state (#4).
- [ ] 5. common.sh and app.sh: add `-o DPkg::Lock::Timeout=600` to every `apt-get` (#23).
- [ ] 6. Run the Ops Agent and Wazuh-agent installs after the app starts, and make them non-fatal with a logged error. Re-check the three hashes on deploy day (#6).
- [ ] 7. Caddyfile: `reverse_proxy 127.0.0.1:18080 { trusted_proxies 130.211.0.0/22 35.191.0.0/16 }`, not the global `servers` option (#12).
- [ ] 8. common.sh audit rules, as one change: `service_shell` → `-F euid>=1 -F euid<1000`. `execution` → `-F auid>=1000 -F auid!=unset`. Add `container_exec` `-F uid>=100000` (#8, #9, #10).
- [ ] 9. observability.tf: add Secret Manager to the sink filter. Optionally set `retention_days = 90` (#11).
- [ ] 10. federation/main.tf: add `event_name == 'push'` and a `workflow_ref` prefix to `attribute_condition` (#14).
- [ ] 11. edge.tf: raise the throttle to about 1000/60 s and add `json_parsing = "STANDARD"` (#16).
- [ ] 12. README step 7: the concrete DB bootstrap runbook and the migrator impersonation grant (#15).
- [ ] 13. Nits as time allows: SQL flags (#21), `depends_on` (#22), integrity-policy relearn (#24), Armor default rule comment (#18), DOCKER-USER drop to the manager (#17), demo smoke gate (#19).
- [ ] 14. Re-run `tofu fmt`/`validate` (3 roots), `shellcheck`, `caddy validate` and Trivy.

## Evidence footer

- Checked 2026-11-28: all three hashes match. Agent 4.14.11-1 exists. The hello digest resolves (200).
- `wazuh-install.sh`: `umask 177` at line 2915, `chmod 644` at 1951-1954. Caddy v2.6.2 rejects the global `trusted_proxies` option.
- Shelved nit: pin `address` on `google_compute_global_address.services` to rule out an overlap with docker0 (`172.17/16`).
