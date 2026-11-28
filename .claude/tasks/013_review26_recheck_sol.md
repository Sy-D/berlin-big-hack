# PR #26 recheck at `e432b09`

Reviewed `dcc16b2..e432b09` in a detached worktree. Cloud resources were untouched.

| Judge step | Status and evidence |
| --- | --- |
| 1. Stage the proxy | **Verified.** `infra/gcp-vm/host/lab-sql.sh.tftpl:1–3`. Ran the actual download, SHA-256 verification, chmod and rename in Linux containers. First install and replacement passed while Cloud SQL Auth Proxy v2.21.1 remained running. The native Linux control reproduced `Text file busy` and curl exit 23. The amd64 emulation allowed a direct write, so the native control established the failure. The published amd64 binary ran from the new inode at mode 0755. A bad checksum preserved the installed inode and executable. |
| 2. Lab grants | **Verified.** `infra/gcp-vm/README.md:115–135`. Executed the two README blocks in distinct sessions on PostgreSQL 16.14, with a non-superuser `postgres` inheriting database-owner rights and both lab roles inheriting only `pg_use_reserved_connections`. The repository runner applied both migrations as `lab_migrator` and reran successfully. `lab_app` passed CRUD on `public.staff_user` and could use newly created tables and sequences. Persistent and temporary table creation, schema creation, ledger reads and assuming `cloudsqlsuperuser` all returned 42501. |
| 3. Stale socket | **Verified locally.** `infra/gcp-vm/host/lab-sql.sh.tftpl:11–15`. A Linux Unix-socket fixture left a socket after SIGKILL, and rebinding returned EADDRINUSE. The rendered removal command succeeded as the directory's unprivileged owner. Rebinding then worked with the directory inode preserved. The actual systemd unit still needs the deployment check. |
| 4. Docker persistence and cutover grants | **Partly.** `infra/gcp-vm/README.md:114,141` documents disk persistence and its existing-table and sequence grants worked as written. The same paragraph still invokes step 7's `app` schema defaults. A migrated lab database has `public` and `drizzle`. Even with an `app` schema added in the fixture, those defaults left a future `public` table unreadable by IAM runtime. The IAM migrator also failed with 42501. Giving it database CREATE and public CREATE/USAGE, transferring existing object and Drizzle ledger ownership, and applying defaults in public restored migration and runtime DML. |
| 5. Bootstrap example | **Verified.** `infra/gcp-vm/bootstrap/terraform.tfvars.example:3` has the requested commented lab setting. |
| 6. Full-mode follow-up | **Verified.** [Issue #28](https://github.com/Sy-D/berlin-big-hack/issues/28) records the ledger and hard-coded `public` foreign keys in the fresh full-mode bootstrap. |
| 7. Validation and reboot | **Partly.** OpenTofu 1.12.3 recursive format and validation passed for the stack, bootstrap, federation and org-policy after local backend-disabled init. Bash syntax and ShellCheck passed all four app/manager templates rendered with OpenTofu in lab and full modes. `infra/gcp-vm/README.md:137` specifies the live reboot, startup exit status and image digest check. That remains a post-deploy check. |

All eight repository gates passed locally, including lint with zero errors and warnings, 27 PostgreSQL-enabled tests, and zero high/critical Trivy findings. The built API suite passed 21 tests. GitHub showed 14 passed checks and CodeRabbit pending when checked.

| Open CodeRabbit thread | Ruling |
| --- | --- |
| Existing table and sequence grants | **Already fixed.** Executed the grants and verified reads and sequence usage as the IAM runtime fixture. |
| Existing-database cutover still targets `app` | **Agree.** The lab grant fix changes the documented schema to `public`, exposing the stale cutover reference. The future-table and migration tests above reproduced the impact. |

**Score 8/10. Ready to merge: no.**

Remaining required change

1. Make the existing-database cutover self-contained for `public`. Document the IAM database and schema grants, transfer the existing application objects and Drizzle ledger to the IAM migrator, and configure its defaults in `public` while retaining the current existing-object grants. Recheck migrations and DML as both IAM roles, then clear the CodeRabbit threads.

After deployment, run the documented reboot check and confirm startup exits 0 and the running container uses the release digest.
