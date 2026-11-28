Read-only re-check of fixes on a pull request in Sy-D/berlin-big-hack (no edits, commits, pushes or GitHub comments; no subagents). Repo rules: AGENTS.md.

Your task gives: PR number, branch, the head reviewed earlier (OLD), the judge ruling file, and the report path.

1. `git -C /Users/simondoba/.t3/projects/berlin-big-hack fetch origin`; diff `OLD..origin/<branch>` and read the PR comments (`gh pr view <n> -R Sy-D/berlin-big-hack --comments`). For each item of the judge's fix checklist: verified / partly / not done, with file:line and the covering test. Use a temp worktree (`git worktree add /tmp/<you>-rc<n> origin/<branch>`, remove afterwards); run the gates and tests; re-run the judge's reproductions yourself and confirm they now fail (attack blocked) or pass (behaviour fixed). Try at least three variants of your own around the blockers.
2. List open CodeRabbit threads (`gh api graphql` on reviewThreads, or `gh api repos/Sy-D/berlin-big-hack/pulls/<n>/comments`) and rule on each: already fixed / agree (minimal fix) / disagree (reason).
3. Regressions introduced by the fixes.

Report (table, max ~700 words) to the report path, ending with a score out of 10, "ready to merge: yes/no", and the exact list of remaining required changes.
