# 003 Council brief — isometric "Sims-like" property view: fit for the Arbio track?

Read-only. Do NOT edit any file except your own report. No commits, installs or servers. Write in English.

## Context

Read first:
- `/Users/simondoba/.t3/projects/berlin-big-hack/.claude/tasks/002_council_arbio_brief.md` (the track: Arbio,
  "From Guest Problem to Fixed"; judging = technical complexity, UX, creativity, "would we use it on Monday").
- `/Users/simondoba/.t3/projects/berlin-big-hack/.claude/tasks/002_ARBIO_SYNTHESIS.md` (council round 1 result:
  layer 3 ticket engine as spine, layer 1 guest voice/chat, thin layer 2 panel; playbook engine where Gemini only
  chooses allowed steps; wow moment = ticket scope widens unit → building).
- `/Users/simondoba/.t3/projects/berlin-big-hack/.claude/tasks/001_SECURE_FOUNDATION.md` (stack: Vite + React 19 +
  TanStack + StyleX + Redact SPA, strict CSP, JS budgets 150 kB cold entry / 50 kB route / 20 kB CSS Brotli).

New user decisions since round 1:
- Infra on **Google Cloud** with OpenTofu (not managed PaaS), hardened hard for the Aikido challenge, with SIEM.
- 2FA: **TOTP authenticator app primary**, SMS and WhatsApp optional and user-selectable. Auth likely via
  better-auth.

## The new idea

Inspired by a past hackathon winner that used an immersive isometric 3D room (Sims-like, see image
`/Users/simondoba/.t3/userdata/attachments/3798e5c5-daae-4774-8e51-46edae9c71f7-4ed19904-ff96-47c8-8994-2d24d426a730.png`,
camera presets like "Overview", "Watch TV", "From bed", "Orbit"):

- **Closest zoom**: an isometric view of the apartment; the problem is located in the room (broken heater glows,
  leak marker in the bathroom).
- **Zoom out**: multi-unit building (floors/units with status), then several buildings / a city block, then a 3D
  map, at the farthest a globe like https://yaprank.vercel.app/globe (Arbio has apartments across Europe).
- **Three role views**:
  - **Operator**: manages everything; zooms from globe to unit; sees tickets, owners, scope widening visually
    (unit → building lights up).
  - **Technician / tradesperson**: needs to know what is wrong where (closest isometric view), how to get there,
    and how to do the fix (steps).
  - **Tenant / guest**: reports problems (maybe by tapping the spot in the room) and sees status.

## Your task

Report to `/Users/simondoba/.t3/projects/berlin-big-hack/.claude/tasks/003_council_<member>.md`, max ~1200 words,
table-first where it helps:

1. **Fit**: does this serve the judging criteria and the track's hard parts (playbook knowledge, ticket scope,
   ownership, guest communication), or is it eye candy that eats the build? Score fit 1–10 with reasons.
2. **Where 3D earns its place** and where a flat UI is better, per role (operator, technician, guest). Be concrete.
3. **Zoom levels**: which to build (room / building / block / map / globe), which to fake, which to cut.
4. **Tech path**: React Three Fiber + drei vs plain three.js vs other; assets (Blender + Blender MCP, generated
   GLB, procedural low-poly boxes, Kenney-style kits, AI 3D generation); globe/map lib (e.g. three-globe, cobe,
   MapLibre/deck.gl); how to keep the 150 kB cold-entry budget (lazy 3D chunk, warm on intent per the brief);
   CSP impact (WebGL, workers, blob:, wasm for Draco/KTX2); performance on a laptop + phone; accessibility
   fallback. How realistic is generating many apartments from mock data (procedural floor plans vs a few
   hand-made templates)?
5. **Who builds it**: which model/agent is best (e.g. gpt-6.2-astra, opus, fable, gemini) and whether a Blender MCP
   is needed or procedural geometry is enough. Time estimate in hours.
6. **Revised 3-minute demo** that uses the isometric/zoom concept and still shows the round-1 wow moment, the
   playbook, the TOTP/SMS/WhatsApp 2FA step-up, and voice. Second-by-second table.
7. **Risks and cuts**, top 5.

Be opinionated; disagree with the user's idea where it hurts the result.
