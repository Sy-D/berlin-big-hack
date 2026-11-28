# 005 Infra spikes: Cloud Run vs hardened VMs (parallel branches)

Status: approved by user 2026-11-28 ("Hosting probier beides parallel in nem extra branch. Cloud SQL, Cloud Run klingt gut").
GitHub: issue #2. Session context: `context_session_6c66e3dd-2218-4584-ba66-fb3559f930fa.md`. Research: `004_research_auth_infra_sol.md`.

## Goal
Two OpenTofu variants for Google Cloud, built in parallel, each in its own branch and draft PR, so the team can
compare effort, security posture and Aikido findings before choosing one. Database is **Cloud SQL** in both.
No `tofu apply` yet: no GCP project credentials on this machine (gcloud not installed). Apply needs user OK.

| Branch | Dir | Variant | Implementer |
|---|---|---|---|
| `infra/cloud-run` | `infra/gcp-cloudrun/` | HTTPS LB + Cloud Armor → Cloud Run (ingress internal-and-cloud-load-balancing, run.app URL off) → Cloud SQL private IP via Direct VPC egress, IAM DB auth | gpt-6.2-sol |
| `infra/gce` | `infra/gcp-vm/` | HTTPS LB + Cloud Armor → Ubuntu Shielded VM (no public IP, Cloud NAT, IAP-only SSH, OS Login 2FA, hardened sshd, auditd, Caddy, Docker non-root) → Cloud SQL private IP; Wazuh VM as host SIEM | gpt-6.2-astra |

Both include: GCS state backend (versioned, locking, public-access prevention) + OpenTofu state encryption, pinned
`hashicorp/google = 8.12.0` + lockfile, GitHub Actions Workload Identity Federation (no JSON keys, pinned to repo +
protected branch), Secret Manager, org-policy constraints where possible, SCC Standard, Cloud Logging sinks +
log-based alerts (IAM change, MFA failure burst, SMS cap), Cloud Armor OWASP rules + rate limit, Cloud SQL
(private IP only, SSL enforced, IAM auth, backups + PITR, deletion protection, app/migrator users), README with
apply steps, cost estimate, and a security-controls table (control → file → public standard).

## Checks per branch
- `tofu fmt -check -recursive`, `tofu init -backend=false`, `tofu validate`.
- Trivy config scan via Docker (`aquasec/trivy` pinned by version) HIGH/CRITICAL = 0 or each justified in README.
- No secrets, no project ids hard-coded (variables only).

## Tasks
- [ ] Sol: `infra/cloud-run` branch + draft PR referencing #2
- [ ] Astra: `infra/gce` branch + draft PR referencing #2
- [ ] Main thread: compare both (effort, controls, scan results) in #2; user picks; apply after user gives project + OK
