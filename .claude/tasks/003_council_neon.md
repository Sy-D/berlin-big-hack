# 003 Council report — `neon`: Isometric spatial view for Arbio

## 1. Fit — **6/10 as pitched; 8.5/10 scoped to 2 levels**

- **Full 5-level zoom (globe → 3D map → block → building → room) across 3 roles: 4/10 (disagree).** On top of GCP + OpenTofu + SIEM + `better-auth` (TOTP/SMS/WhatsApp) + playbook/ticket engine + Gradium voice, a 5-scale 3D GIS + Sims diorama will eat the hackathon and starve Arbio's hard core (ontology, scope rules, guest comms). It also hurts **"would we use it on Monday"**: operators will not spin a globe to triage a heater, and a stressed guest on hotel Wi-Fi should never load WebGL.
- **Scoped spatial twin (Building cutaway ↔ Unit isometric beside the flat ops board): 8.5/10.** Our round-1 wow moment is *spatial*: two units report cold rooms, the shared heating riser lights up, and one ticket widens `unit → multi_unit`. A table shows a badge flip; a building cutaway makes blast radius unmistakable in one second—winning **creativity**, **UX**, and **complexity** while staying Monday-usable as a synced twin, never a replacement for flat queues.

## 2. Where 3D earns its place vs. flat UI

| Role | 3D earns its place | Flat UI wins | Call |
|---|---|---|---|
| **Operator** | **Blast radius & scope widening**: stacked building highlights affected units + shared boiler/uplink riser; clicking a glowing unit opens its ticket; presets snap `Building → Unit 3B → Boiler`. | **Triage queue, ownership, SLA timers, merge approvals, handover copilot, playbook editor & tests.** Ops need keyboard speed. | **60% flat board / 40% live 3D twin** (toggleable). |
| **Technician** | **Fixture pinpoint in unfamiliar units**: 1-tap isometric locator with presets (`Overview`, `Boiler`, `Breaker`, `Bath`) showing exact valve/closet. | **Street nav** (Google/Apple Maps link), door code copy, fix checklist, photo upload, "Mark fixed". | **Flat mobile checklist + on-demand 3D peek.** |
| **Guest** | **Nowhere as primary UI (disagree).** Guests on mobile data need instant voice/chat, not WebGL pinch-to-zoom. | **1-tap Gradium voice + chat**, parcel tracker, optional **2D SVG room card** (4 hotspots: Heat, Wi-Fi, Bath, Lock). | **Zero WebGL on guest route.** |

## 3. Zoom levels: build, fake, cut

Avoid continuous zoom across 7 orders of magnitude (camera precision jitter + days of work). Use **discrete animated view switches**.

| Level | Call | Rationale |
|---|---|---|
| **Apartment (isometric)** | **BUILD** | Hero cutaway with tagged fixtures (radiator, router, lock, bath) glowing by ticket state + camera presets. |
| **Building (stacked floors)** | **BUILD** | Same Three.js scene; camera pulls back to 4–6 stacked units + shared boiler/fiber riser. **Powers the wow moment.** |
| **Europe Globe** | **FAKE (2D SVG)** | Crisp ~8 kB **2D SVG Europe dot-map** with pulsing city pins (Berlin/Munich/Vienna → opens building). Cut `three-globe`; avoid a second WebGL context. |
| **City Block** | **CUT** | High effort, zero ticket-scope value. |
| **3D City Map** | **CUT** | Tile/CSP overhead; worse than native Maps for technicians. |

## 4. Tech path, budgets, CSP, perf & mock data

| Area | Decision | Why |
|---|---|---|
| **3D lib** | **Plain tree-shaken `three`** in a thin `<canvas ref>` wrapper. **Cut R3F + drei.** | React 19.3 + React Compiler + **TanStack Redact** clashes with R3F's reconciler. A vanilla `<canvas>` wrapper works identically under `RENDERER=redact` and `react-dom`, cutting bundle size (~125 kB vs 300+ kB Brotli). |
| **Assets** | **Procedural low-poly Three.js** + canvas textures. **No Blender MCP, AI 3D, or Draco/KTX2.** | The reference image's charm is **orthographic framing, matte pastel palette, and warm sunlit floor patch**, not high-poly meshes. Procedural TS is 0 external bytes, CodeRabbit-reviewable, and binds fixture IDs directly to DB schemas. |
| **Globe/map** | **2D SVG Europe map** (or `cobe` ~5 kB if a sphere is mandatory). Cut MapLibre/deck.gl/`three-globe`. | Zero external tile origins; no mobile WebGL context limits. |
| **Budgets (150 kB cold / 50 kB route / 20 kB CSS)** | Dynamic `import('./spatial/engine')` **after** route paint / on intent. **Never imported on `/g/:token` or `/login`.** | Keeps cold entry <150 kB, guest phone instant, and `/ops` initial route chunk <50 kB (verify budget script checks initial route chunks, not async chunks). |
| **CSP** | **Zero CSP relaxations.** No `wasm-unsafe-eval`, `blob:`, `worker-src`, or external HDRI/tile origins. | Procedural Three.js uses local `HemisphereLight` + `DirectionalLight`. (Draco/KTX2 need WASM + `blob:` workers; `drei <Environment>` fetches external HDRIs.) |
| **Perf (laptop + phone)** | **Render-on-demand** (only during camera tweens, hover, or active pulses), `<5k` tris, `dpr <= 2` (`1.5` mobile). | 0% idle GPU avoids laptop fan noise during Gradium voice capture and saves phone battery. |
| **A11y & fallback** | Mirror every 3D unit/fixture in the DOM list + keyboard presets; honor `prefers-reduced-motion`; **2D SVG floorplan fallback** if WebGL fails. | Full keyboard/screen-reader parity and flake-free Playwright tests without headless GPU hangs. |
| **Mock data → many units** | **3 procedural archetypes** (`studio`, `1br`, `2br`) deterministically seeded by `unit_id` (mirroring, accent wall, floor, fixtures from unit metadata). | Scales to hundreds of Arbio mock units in ~350 lines of TS; hand-made rooms do not scale. |

## 5. Who builds it & time estimate

- **Agent split**: **Gemini (`gemini-4-neon`)** or **Opus (`opus-5.5`)** builds an isolated `apps/web/src/spatial/` module against a read-only `SpatialSnapshot` prop from TanStack Query. Keep **`gpt-6.2-astra`** on GCP/OpenTofu, `better-auth` + 2FA, and the playbook/ticket backend.
- **Blender MCP? No.** Adds setup risk, unreviewable binary blobs, and lighting/UV drift for less flexibility than procedural code.
- **Hours (scoped)**: 3-archetype unit + stacked building + warm orthographic lighting + presets (**4–5 h**); SSE ticket sync + clicks + 2D SVG fallback + lazy chunk + Playwright (**2–3 h**); 2D Europe SVG switcher (**1 h**) → **7–9 h total** (vs. **25–40+ h** for the full 5-level + Blender + map pitch).

## 6. Revised 3-minute demo

| Time | Beat | Screen & Spatial Action | Proven |
|---|---|---|---|
| **0:00–0:20** | **TOTP login + Europe → Berlin** | Staff logs in via **TOTP** (SMS/WhatsApp fallback shown in settings). Ops board opens with 2D Europe SVG; click Berlin pin → **Berlin building cutaway** (4 units green). | `better-auth`, TOTP, lazy 3D, CSP |
| **0:20–0:55** | **Guest 1 voice report** | Phone opens signed guest link (flat UI). Guest speaks: *"Unit 3B radiator is cold and utility closet won't open."* AI follows playbook → Case #1 + `unit` ticket. Ops view **zooms into Unit 3B**; **radiator glows amber**; handover panel updates live. | Gradium voice, constrained Gemini, SSE |
| **0:55–1:20** | **Step-up 2FA** | Playbook gates `reveal_closet_code` behind `guest_step_up`. Guest picks **SMS or WhatsApp** → verifies → code released; audit event logged. | Vonage SMS/WhatsApp, ClickHouse/SIEM |
| **1:20–1:55** | **Wow: spatial scope widening** | Guest 2 in **Unit 3A** reports cold room. Shared riser detected → 1-click **"Widen to Building"** card. Click → camera pulls back to **Building cutaway**: **3B + 3A + heating riser glow red**, merging into one `multi_unit` ticket with one owner; both guests get separate calm updates. | Case/ticket split, undoable merge, spatial payoff |
| **1:55–2:25** | **Technician fix** | Tech phone: flat checklist + Maps link + 1-tap **isometric `Boiler` preset** showing the shutoff valve. Taps "Fixed" → building turns **green** live. | Role-fit 3D, SSE |
| **2:25–2:50** | **Playbooks + security** | Edit heating escalation rule, rerun example-case tests (all green). Flash GCP OpenTofu + Aikido green CI + 0 CSP relaxations. | Testable ontology, hardened GCP/Aikido |
| **2:50–3:00** | **Close** | *"Spatial clarity for ops and techs, instant voice for guests, on a playbook ready for Monday."* | All 4 criteria |

## 7. Top 5 risks and cuts

1. **Scope explosion starves the core**: *Cut* City Block, 3D Map, `three-globe`, and Guest 3D on day 0. Freeze 3D at 1 building + 1 unit if the ticket/playbook/voice loop isn't green by T-12h.
2. **R3F breaks with React 19.3 / Compiler / Redact**: *Cut* R3F + drei; use plain `three` in a `<canvas ref>` wrapper.
3. **Budget & CSP regressions**: *Cut* GLBs, Draco/KTX2 WASM, external HDRIs, and map tiles; lazy-load procedural `three` only on `/ops` and `/tech`.
4. **Demo-day fan noise / WebGL crash**: Render-on-demand + `dpr <= 2` + automatic 2D SVG fallback (also keeps CI Playwright flake-free).
5. **"Programmer-box" look**: Spend 2 h on **lighting, orthographic framing, sunlit window patch, soft shadows, and cohesive pastel materials** rather than cluttered props.
