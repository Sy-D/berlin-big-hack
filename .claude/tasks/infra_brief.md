You are implementing one of two parallel infrastructure spikes for a hackathon app. Work only in your own git worktree and branch. English everywhere (code, comments, README, commit messages, PR).

## Read first
- Plan: /Users/simondoba/.t3/projects/berlin-big-hack/.claude/tasks/005_INFRA_SPIKES.md
- Research with sources: /Users/simondoba/.t3/projects/berlin-big-hack/.claude/tasks/004_research_auth_infra_sol.md (part B)
- Session context: /Users/simondoba/.t3/projects/berlin-big-hack/.claude/tasks/context_session_6c66e3dd-2218-4584-ba66-fb3559f930fa.md
- GitHub issue Sy-D/berlin-big-hack#2 (`gh issue view 2 -R Sy-D/berlin-big-hack --comments`)

## App being hosted
One Bun container (Hono API + static Vite SPA on one origin, port 8080, non-root user, image by digest from Artifact Registry). Postgres = Cloud SQL. Outbound HTTPS to Vonage, Gemini (prefer Vertex AI via the service account, no API key), Gradium (WebSocket), Tavily, ClickHouse Cloud. Secrets in Secret Manager. Security events go to Cloud Logging as structured JSON. The app does not exist yet: use a variable for the image and make the stack work with a placeholder image.

## Your variant
VARIANT_SECTION

## Rules
- OpenTofu only (`tofu`, v1.12 installed). Pin `hashicorp/google = 8.12.0` (and google-beta only if needed) and commit `.terraform.lock.hcl`.
- No `tofu apply`, no `gcloud` (not installed), no real project ids, no secrets. Everything configurable via variables with a `terraform.tfvars.example`.
- Least privilege for every service account; no primitive roles (owner/editor); no `allUsers`; no default compute SA.
- Checks you must run and pass, and paste the output summary into the PR: `tofu fmt -check -recursive`, `tofu init -backend=false`, `tofu validate`, and `docker run --rm -v "$PWD":/src aquasec/trivy:0.69.1 config --severity HIGH,CRITICAL --exit-code 1 /src/<your dir>` (if that tag does not exist, use the latest 0.x tag you can pull and say which). Every remaining finding must be fixed or justified in the README with a reason.
- README in your dir: architecture (Mermaid), apply steps (bootstrap state bucket → WIF → stack), monthly cost estimate, a security-controls table (control → file → public standard: CIS GCP Benchmark, OWASP ASVS, NIST, BSI), what is NOT covered, and teardown.
- Small, atomic commits ending with the line `Co-Authored-By: gpt-6.2 via Codex <noreply@openai.com>`. Push your branch to origin and open a **draft PR** against `main` with `gh pr create --draft`, body references `Refs #2`, lists checks run with results, and open questions.
- Do not touch files outside your dir except a short entry in nothing else. Do not edit the other variant's dir.
- Final message: PR URL, head SHA, checks run and results, open questions.
