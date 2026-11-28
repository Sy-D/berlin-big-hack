# PR #26 judge ruling (`infra/lab-mode`, dcc16b2)

Judge: Opus 5.5, read-only. Inputs: `013_review26_sol.md` (GPT-6.2 Sol), `013_review26_neon.md` (Gemini 4 Neon). Every ruling is backed by a reproduction or the source. The reproductions used local PostgreSQL 16.14, a Linux container (kernel 7.2), cloud-sql-proxy v2.21.1 source and OpenTofu 1.12.3.

| # | Finding (source) | Ruling | Severity | Minimal fix |
|---|---|---|---|---|
| 1 | Lab DB grants break migrations (Sol B1) | **Agree** | **Blocker** (pre-existing in step 7, inherited by lab) | Replace the lab bootstrap SQL (below) |
| 2 | ETXTBSY when overwriting the running `cloud-sql-proxy` on reboot (Neon 1) | **Agree** | **Blocker** for every redeploy | Download to a temp file, verify it, `mv -f` |
| 3 | Stale `.s.PGSQL.5432` causes a crash loop after an unclean exit (Neon 2) | **Agree** | Should | `ExecStartPre=-/bin/rm -f …/.s.PGSQL.5432` |
| 4 | `postgres` lacks ADMIN OPTION on API-created roles (Sol S1) | **Partial** | Should (bootstrap); deferred (cutover) | Fix 1 removes the need. Leave the cutover as is. |
| 5 | Missing `moved` blocks for the new `count` (Neon 4) | **Disagree** | none | none |
| 6 | Passwords in state; secret version lacks create_before_destroy (Sol S3 + Neon 3) | **Partial** | Nit, defer | Keep the current design for the hackathon |
| 7 | Password copied into the persisted Docker container config (Sol S4) | **Partial** | Nit | One README sentence |
| 8 | Cutover leaves the IAM runtime without grants on existing tables (Sol S2) | **Agree** | Deferred (not on the hackathon path) | One README sentence |
| 9 | Proxy readiness / proxy not restarted on rerun (Neon 5) | **Disagree** (readiness), **partial** (restart) | Nit | Optional: `systemctl restart gce-sql-proxy` before the app restart |
| 10 | Example tfvars: bootstrap has no lab example (Neon 6) | **Partial** | Nit | Add a commented `# iam_mode = "lab"` line to `bootstrap/terraform.tfvars.example` |
| 11 | `gce-app-db-env` mode 0755, non-atomic write (Neon 7) | **Disagree** | none | none |

## Evidence

**1. Grants (agree).** I ran the README step-7 SQL verbatim with `lab_app`/`lab_migrator`, then ran `bun packages/db/src/migrate.ts` as `lab_migrator`. The result was `CREATE SCHEMA IF NOT EXISTS "drizzle"` → `permission denied for database app` (42501). Next I granted database CREATE and set `search_path=app`. Then `0000_auth.sql` failed with `relation "public.staff_user" does not exist` (42P01), because the migrations hard-code `"public"."staff_user"` in the foreign keys. The `drizzle` schema and the `public` schema are both required, so schema `app` cannot work without regenerating the migrations. `main` has the same SQL, so full mode has the same defect (follow-up issue). Verified fix, on a simulated Cloud SQL layout (non-superuser admin in `cloudsqlsuperuser`, which owns the database): migrations pass; `lab_app` can INSERT and SELECT `staff_user`; `lab_app` is denied CREATE TABLE, schema `drizzle` and CREATE SCHEMA.

```sql
-- as postgres (no role membership needed)
BEGIN;
REVOKE ALL ON DATABASE app FROM PUBLIC;
GRANT CONNECT ON DATABASE app TO lab_app, lab_migrator;
GRANT CREATE ON DATABASE app TO lab_migrator;          -- drizzle ledger schema
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT USAGE, CREATE ON SCHEMA public TO lab_migrator;
GRANT USAGE ON SCHEMA public TO lab_app;
COMMIT;
-- as lab_migrator (own session, its own password)
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO lab_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE ON SEQUENCES TO lab_app;
```

Put this SQL in the Lab-mode section of the README. Do not add a reference to step 7. Change the verification line from "in schema `app`" to "in schema `public`".

**2. ETXTBSY (agree).** `gce-app.service` is enabled and `Requires=gce-sql-proxy.service`. On every boot after the first, systemd starts the proxy long before `google-startup-scripts` reaches `download` (common.sh runs apt first). In a Linux container, a truncating write to a running binary gave `Text file busy`. `curl -o` onto it exited with code 23. With `set -Eeuo pipefail`, the script aborts after it writes the new `/etc/gce-app.env` and before `systemctl restart gce-app`. Every reset deploy keeps the old image and reports no error. I reproduced this on kernel 7.2. I did not check the GCE image kernel. On any kernel, writing over a running binary in place is unsafe, so the staged `mv -f` is right either way. Fix in `lab-sql.sh.tftpl`:

```sh
download …/cloud-sql-proxy.linux.amd64 /usr/local/bin/.cloud-sql-proxy.new 7efb25ab…
chmod 0755 /usr/local/bin/.cloud-sql-proxy.new
mv -f /usr/local/bin/.cloud-sql-proxy.new /usr/local/bin/cloud-sql-proxy   # rename(2) succeeds on a busy binary
```

The staging file is in the same directory, so the rename stays atomic. This replaces the current `download` + `chmod` lines.

**3. Stale socket (agree).** In v2.21.1, `newUnixSocketMount` only runs `Stat`/`Mkdir` on the directory and then calls `Listen("unix")`. It never unlinks an old socket. Go removes the socket only on `Close()`. After a SIGKILL or OOM kill, `RuntimeDirectoryPreserve=restart` keeps the old socket, and every restart fails with EADDRINUSE. Keep the preserve setting: the app's bind mount needs the same directory inode. Add the `rm -f` line. The DynamicUser owns the directory, so it can delete the file.

**4. ADMIN OPTION (partial).** Reproduced on PG16: a CREATEROLE non-superuser gets `Only roles with the ADMIN option … may grant this role`. Cloud SQL's actual memberships are not verified. Fix 1 drops `GRANT :"migrator" TO postgres` from the lab path. The NOLOGIN step in the cutover is deferred.

**5. Moved blocks (disagree).** tofu 1.12.3 against a singleton in state, after adding `count`: `has moved to terraform_data.x[0]`, 0 to destroy. The move is automatic.

**6. Passwords in state (partial).** The state is client-side encrypted, and the README states the risk. Moving to `ephemeral` + `*_wo` breaks the documented `-replace random_password.sql` rotation. That is not worth it for a short-lived lab. Full mode has no passwords.

**7. Docker config (partial).** True: `config.v2.json` is root-only and persists the env. Reading the URL from a file would need an app change. Add a README sentence: "Docker persists the URL on the boot disk; rotate after snapshotting or decommissioning."

**8. Cutover grants (agree, deferred).** Default privileges do not cover existing tables. Add `GRANT … ON ALL TABLES/SEQUENCES IN SCHEMA public` for the IAM runtime to the cutover paragraph.

**9. Readiness (disagree/partial).** `drizzle(url)` creates a lazy Pool, so nothing connects at start. Deploys reboot, which starts the new unit. A restart only matters when the pin changes.

**10. tfvars (partial).** The lab example is project-specific on purpose. `terraform.full.tfvars.example` keeps the placeholders. Add a comment line to the bootstrap example.

**11. Helper (disagree).** The script holds no secret. A write that is cut off makes `ExecStartPre` fail, and the unit does not start.

**Full mode unchanged:** Sol's identical plans and byte-identical scripts, plus finding 5.

## Fix checklist (ordered)

1. [ ] `lab-sql.sh.tftpl`: stage the proxy download and atomically `mv -f` it into place (finding 2).
2. [ ] README Lab step 4: replace the grant reference with the verified lab SQL above, in schema `public` (findings 1 and 4).
3. [ ] `gce-sql-proxy.service`: add `ExecStartPre=-/bin/rm -f /run/gce-sql/${connection}/.s.PGSQL.5432` (finding 3).
4. [ ] README: add the Docker-config sentence (7) and the cutover existing-object grants (8).
5. [ ] `bootstrap/terraform.tfvars.example`: add `# iam_mode = "lab"` (10).
6. [ ] Open a follow-up issue: the full-mode step-7 SQL has the same migration failure as finding 1 (schema `app` versus the hard-coded `public` FKs and the `drizzle` ledger).
7. [ ] Re-run `tofu fmt/validate` and shellcheck on the rendered lab script. After deploy, reboot the app host once and confirm the startup script exits 0 and the new image is running.
