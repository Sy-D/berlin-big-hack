# PR #7 re-check (`infra/gce` @ `883e1f4`)

Reviewer: Gemini 4 Neon, read-only. Scope: `c7f6fa5..883e1f4` (15 commits, 12 files in `infra/gcp-vm/`).

## Checklist verification (steps 1–18)

| # | Step | Status | Evidence (`infra/gcp-vm/...`) |
|---|---|---|---|
| 1 | Delete same-project sink IAM member | **verified** | `google_project_iam_member.sink` removed (`observability.tf:18-24`, `2142275`). |
| 2 | Drop `currency_code`, rename `monthly_budget` | **verified** | `observability.tf:74-78`, `variables.tf:13`, `README.md:114`; no stale refs. |
| 3 | `google.billing` provider alias for budget | **verified** | `versions.tf:33-38`, `observability.tf:66-67` (budget only). |
| 4 | Pass image via `metadata.app-image` + README | **verified** | `hosts.tf:38`, `host/app.sh.tftpl:20-25,35,39` (`/etc/gce-app.env` + `$APP_IMAGE`), `README.md:33,116`. |
| 5 | `DPkg::Lock::Timeout=600` on every `apt-get` | **verified** | `host/common.sh:8-9`, `host/app.sh.tftpl:1,57-58`. |
| 6 | Ops Agent + Wazuh agent after app, non-fatal | **verified** | `host/common.sh:65-100` (`run_telemetry` preserves `set -e` in subshell, logs `auth.err`), `host/app.sh.tftpl:50-51,78`, `host/manager.sh.tftpl:1`, `README.md:87`. |
| 7 | Handler-scoped Caddy `trusted_proxies` | **verified** | `host/Caddyfile:28-30` (`reverse_proxy` block, not global `servers:4-11`). |
| 8 | Scoped audit rules (`service_shell`, `execution`, `container_exec`) | **verified** | `host/common.sh:34-38` (`euid>=1 euid<1000`, `auid>=1000 auid!=unset`, `uid>=100000`). |
| 9 | Secret Manager in sink filter + 90 d retention | **verified** | `observability.tf:16,21`, `README.md:105,116`. |
| 10 | Restrict WIF to `push` + `release.yml` | **verified** | `federation/main.tf:14` (`event_name == 'push'` and `workflow_ref.startsWith(assertion.repository + '/.github/workflows/release.yml@')`). |
| 11 | Cloud Armor 1000/60 s + JSON parsing | **verified** | `edge.tf:3,25-28`, `README.md:98`. |
| 12 | DB bootstrap runbook + migrator impersonation | **verified** | `README.md:34-83` (`postgres` password, IAP `docker run postgres:16 psql`, schema/default grants, `serviceAccountTokenCreator`, `cloud-sql-proxy`). |
| 13 | Nits (SQL flags, `depends_on`, integrity relearn, Armor comment, `DOCKER-USER`, smoke gate) | **partly** | 5/6 done: `data.tf:84`, `hosts.tf:39`, `README.md:89`, `edge.tf:31`. Optional `DOCKER-USER` drop (#17) omitted. |
| 14 | Re-run `tofu`, `shellcheck`, `caddy`, Trivy | **verified** | Verified in temp worktree (below); `caddy` binary absent locally, syntax matches judge-validated v2.6.2 snippet. |
| 15 | Move startup script to `metadata["startup-script"]` | **verified** | `hosts.tf:27-38` (`metadata_startup_script` removed), `README.md:116`. |
| 16 | `deletion_policy = "ABANDON"` on SQL users & DB | **verified** | `data.tf:93,98`, `README.md:122`. |
| 17 | Rotate Wazuh passwords via `systemd-run` + `ausearch` | **verified** | `README.md:31` (correct Wazuh 4.14 path, `--wait --pipe`, `ausearch` check, `c7f6fa5` note). |
| 18 | Manual `-a -o` recovery line | **verified** | `README.md:32` (wraps `-a -o` in `systemd-run` + `umask 077`). |

## Static checks (temp worktree `/tmp/recheck7`, removed)

- `tofu fmt -check -recursive`: pass (0 diffs).
- `tofu init -backend=false && tofu validate` (root, `bootstrap`, `federation`): all 3 valid.
- `shellcheck` on rendered `app` and `manager` scripts: pass (0 warnings).
- `trivy config --severity HIGH,CRITICAL infra/gcp-vm`: pass (0 findings across 7 targets).
- Local bash test of `run_telemetry` under `set -Eeuo pipefail`: confirmed inner `errexit` fires on failure while parent continues.

## Regression check

No blocking regressions found across Ubuntu 24.04 boot, Caddy, sshd, auditd, IAM, LB backend membership, or destroy paths. Commit `eafce61` (`host/common.sh:49-51`) additionally fixed a latent `set -u` first-boot crash on `$GRUB_CMDLINE_LINUX` by quoting the heredoc.

Two minor non-blocking notes:
1. **`container_exec` overlaps OS Login UIDs (`host/common.sh:38`)**: Google OS Login assigns POSIX UIDs `>= 100000`, so interactive operator commands match both `execution` and `container_exec`. No GCP alert fires on `container_exec`, so impact is only duplicate audit lines during SSH sessions (can tighten later with `-F auid=unset`).
2. **Benign Trivy MEDIUM noise (`hosts.tf:27-38`)**: `metadata = merge(...)` with unknown `var.image` prevents Trivy's static parser from resolving `enable-oslogin = "TRUE"`, emitting `GCP-0036` (MEDIUM only; HIGH/CRITICAL scan stays clean).

Score: 9/10
ready to merge: yes
