# 002 Council brief — Arbio track "From Guest Problem to Fixed"

Read-only ideation. Do NOT edit any file except your own report. No commits, no installs, no servers.

## Context

Hackathon (Berlin Big Hack, 2026-11-28, a few days). Repo: /Users/simondoba/.t3/projects/berlin-big-hack (nearly
empty). The security/stack foundation plan is `.claude/tasks/001_SECURE_FOUNDATION.md` (Vite + React 19 + TanStack
+ Redact SPA, Bun + Hono API, Neon Postgres, own auth with Vonage Verify 2FA, Fly.io, strict CI scanners). Read it;
the product must fit on it, but you may propose changes to it if the track needs them.

We also enter these side challenges and want them **in the core path**, not bolted on:
- Most Secure Build (Aikido scans), Vonage 2FA (identity beyond password), Gradium realtime voice (voice agent /
  app that listens and talks back), Tavily (web search), ClickHouse (real-time data at scale), Gemini (live core path).
CodeRabbit reviews PRs; repo is public.

## The track (verbatim summary)

Arbio rents out hundreds of furnished apartments across Europe. Guests write when something is wrong. Many problems
are simple and should be solved right away with nobody involved. Others need a person who reads the whole
conversation, decides which tickets are needed, writes them, sends them to teams (cleaning, maintenance, local
on-the-ground team), and then tracks them. Slow; the guest waits in the apartment.

Three layers — pick one, two or all three:
1. Solve the guest problem without a person: voice or chat that handles the case end to end.
2. Help the person who takes over: a widget that listens to the live conversation, suggests what to say, looks
   things up, gives tips in the moment.
3. Manage everything behind the problem: a ticketing system that knows which team still has work, changes its own
   tickets when something new happens, makes ownership obvious at every step.

UX counts as much as function. Hard part: Arbio's data (units, reservations) is good, but the *knowledge of what to
do* (steps, team, when to escalate, what to tell the guest) lives in people's heads — building that (ontology, rule
set, playbook) is part of the work. Tickets have different scopes (one reservation, the apartment, several units);
things change while a ticket is open and the ticket must change too; the guest should know what is going on
without hearing more than needed.

Provided: mock data on units and reservations in their real shape, example cases (not yet seen by us), on-site
mentors who handle these cases daily, Discord. Judging: technical complexity, UX, creativity, and "would we use it
on Monday".

## Your task

Write a report (table-first where it helps, max ~1500 words) to
`/Users/simondoba/.t3/projects/berlin-big-hack/.claude/tasks/002_council_<member>.md` with:

1. **Layer choice**: which layer(s) and why, given a few days and the judging criteria. Be concrete about what a
   winning demo shows in 3 minutes.
2. **Core concept**: the product in 3 sentences, and the one "wow" moment.
3. **Playbook / ontology**: how to model "what to do in a case" so it is explicit, editable by ops people, testable,
   and usable by an LLM without hallucinating steps. Include a sketch of the schema (case types, triggers, steps,
   teams, escalation, guest-facing messages, ticket scope) and how mentors' knowledge gets in fast on site.
4. **Ticket model**: scopes (reservation / unit / multi-unit), ownership, state machine, how tickets update
   themselves when new events arrive (new guest message, cleaner reports, reservation change), dedup/merge across
   guests of the same unit.
5. **Architecture** on the 001 foundation: where Gemini, Gradium, Tavily, ClickHouse, Vonage fit naturally in the
   core path (say honestly if one does not fit and should be dropped). Agent loop design and guardrails (what the
   AI may do alone vs needs a human).
6. **UX**: the 2–3 screens that matter, and what makes them feel great.
7. **Risks and cuts**: biggest risks, what to cut, what to fake for the demo vs build real.
8. **Questions for the mentors** on day one (max 8).

Be opinionated. Disagree with the 001 plan where the track needs it. No company-internal names.
