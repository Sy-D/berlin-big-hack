# PR #7 judge ruling: CodeRabbit comments

Judge: opus-5.5, read-only. CodeRabbit reviewed c7f6fa5. Status is checked at head **eafce61**. Steps cite `006_review7_judge.md`. Evidence: provider docs (`sql_user`, `sql_database`, `compute_instance`) and the pinned `wazuh-install.sh` (sha256 matches).

| Comment id | File:line | Covered? | Ruling | Sev | Reason → minimal fix |
|---|---|---|---|---|---|
| 4727373942 | observability.tf:27 sink IAM member | Step 1, **fixed in 2142275** | agree | blocker | Same as #1. A same-project bucket destination has no writer identity. Nothing left to do. |
| 4727373925 | common.sh:36 execve audit keeps the Wazuh admin password | Step 8, **fixed in 60276ca** for the installer | agree | should | `dashboard_initializeAIO` runs `curl -uadmin:"${u_pass}"`. Ops Agent ships audit.log. The new `auid>=1000 auid!=unset` filter skips the startup script (auid unset). **Remaining gap:** an operator who runs the password tool under sudo has auid ≥1000. The tool calls `hash.sh -p "<pw>"` (same code as installer l.4866/4879), so the new password lands in argv. → README step 5: rotate with `sudo systemd-run --wait --pipe -- bash wazuh-passwords-tool.sh -a`. A PID 1 unit has auid unset. Acceptance: `ausearch -k execution -i` shows no admin password value. If a manager booted with the c7f6fa5 rules, the password is already in `_Default` and `gce-security`, so rotate. |
| 4727373935 | hosts.tf:33 manager state lost on replacement | Step 4. Head documents the loss (README l.115) but does not prevent it. | partial | should | Provider doc: `metadata_startup_script` *"forces the instance to be recreated … if it is changed"*. Every common.sh edit still replaces both VMs, including all the fixes in this PR. A data disk does not work, because Wazuh AIO state spans `/var/ossec`, `/var/lib/wazuh-indexer`, `/etc/wazuh-*` and certs, and a fresh boot disk has no packages. → Put `startup-script = join(...)` inside `metadata` and delete `metadata_startup_script`. The update is in place and the script runs on the next boot. The scripts already run on every boot (app.sh pulls on every boot). The switch itself causes one final replacement. CKV_GCP_38 (CSEK): disagree. CSEK needs the raw key at every start. Google-managed encryption is enough for this spike. |
| 4727373921 | data.tf:96 IAM DB users block `tofu destroy` | No, open | agree | should | `sql_user` doc: ABANDON *"is useful for Postgres, where users cannot be deleted from the API if they have been granted SQL roles."* After step 7 the users own objects and hold grants. The users are destroyed before the instance, so the destroy stops partway through. The database has a similar Postgres caveat (older provider docs; head docs list ABANDON). → Set `deletion_policy = "ABANDON"` on `google_sql_user.iam` **and** `google_sql_database.app`. Deleting the instance removes both. README teardown: one sentence on this. |
| 4727373930 | manager.sh.tftpl:8 interrupted install cannot recover | No, open | partial | nit | Without `-o`, `-a` exits 1 with "already installed" (l.919-938). Installer errors roll back by themselves. Only a hard stop mid-install leaves a partial state, for example an early acceptance reboot. CodeRabbit is wrong that `-o` is destructive here: an interrupted first install has no data. → README: "If the journal shows *already installed* and `installed` is absent, run `bash wazuh-install.sh -a -o`." Do not automate it. The install can finish just before the stop, and an automatic `-o` would then wipe a working manager. |

## Checklist additions

- [ ] 15. hosts.tf: move the startup script to `metadata["startup-script"]` (CR 4727373935).
- [ ] 16. data.tf: `deletion_policy = "ABANDON"` on `google_sql_user.iam` and `google_sql_database.app`, plus a README teardown line (CR 4727373921).
- [ ] 17. README step 5: rotate through `systemd-run … wazuh-passwords-tool.sh -a`, plus the acceptance check (CR 4727373925).
- [ ] 18. README: manual `-a -o` recovery line (CR 4727373930, nit).

## Replies

- 4727373942: fixed in 2142275.
- 4727373925: fixed in 60276ca. Rotation path added.
- 4727373935: script moved to metadata. Data disk and CSEK declined.
- 4727373921: ABANDON on users and database.
- 4727373930: manual recovery documented. Automatic `-o` declined.
