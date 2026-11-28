# 003 Council report — fable

Member: `fable` (claude-fable-5-2). Mock data not seen: unit fields (floor, bedrooms, amenities, shared assets) are
assumptions. The globe URL was not opened (no fetch tool, no subagents). Bundle sizes are estimates; measure them.

## 1. Fit: 5/10 as proposed, 8/10 after the cuts below

| Criterion / hard part | What 3D does |
|---|---|
| Creativity | Strong. No other ticket tool in the room will look like this. |
| UX | Good in one place: scope. Bad if it replaces the queue. |
| Technical complexity | Visible, but the wrong kind. Judges who handle cases daily reward the engine. |
| "Use it on Monday" | Negative as navigation: nobody works 300 flats by flying in from a globe. Arbio has no 3D models, so the room must be honest: a schematic drawn from unit fields. |
| Playbook, ownership, guest communication | Nothing. |
| Ticket scope | Real gain. Scope is a spatial fact. A chip "Building · 2 units" is weaker than two flats lighting up. |

The reference project won because the room *was* the product. Here the product is the engine. Five zoom levels ×
three roles is 15 surfaces; that eats the build. Keep one idea: **the scene is the picture of a ticket's scope and
location.** It is a view on the same store as the flat UI. No state lives in it.

What turns eye candy into explanation: draw **shared assets** (heating riser, uplink, water line) as objects
through the building. When guest B reports, the riser between 4B and 3A lights up. The scene then shows *why* the
scope widened. The flat board cannot do that.

## 2. Where 3D earns its place

| Role | 3D | Flat (stays primary) |
|---|---|---|
| Operator | Building panel beside the queue: units coloured by ticket state, shared asset lit, widening animated. Click a row → camera dives into the unit. | Queue by who holds the ball, approval cards, because lines, playbook. The list drives the camera, never the reverse. |
| Technician | One still isometric view on the job card: which room, which radiator, where the riser valve is. No orbit. | Address, access, steps checklist, parts, "blocked" button. "How to get there" = a link to the phone's maps app. Do not build routing. |
| Guest | **Confirmation, not input.** After the guest speaks, the agent shows the room with one object highlighted: "This one?" Yes / No. The `room` and `asset` slots fill visibly. | Talk button, chat, tracker. |

I disagree with tap-to-report as the entry. A stressed guest says "the bathroom heater" faster than they find it in
a schematic that does not match their flat. Voice stays the front door.

## 3. Zoom levels

| Level | Call | How |
|---|---|---|
| Room | Build | 3 templates (studio, 1BR, 2BR), ~12 furniture pieces from primitives, fault marker |
| Building | Build — this is the wow | Instanced unit boxes per floor, shared-asset lines |
| Block | Fake | 3–4 grey neighbour boxes in the same scene, one with a status dot |
| Map | Cut | Tiles, blob workers, a new origin in the CSP, 200+ kB, no story |
| Globe | Fake, last on the list | `cobe` (≈5 kB, one canvas) as a 5-second opening shot with dots from unit cities. Not navigable. |

Room and building are **one scene and one camera**. The dive between them is the motion people remember.

## 4. Tech path

**Plain three.js behind one component `<Scene state onPick />`. No R3F, no drei.**

| Reason | Detail |
|---|---|
| Redact | R3F is a second React reconciler. Whether it runs beside Redact and React Compiler is unproven. Plain three.js does not care which renderer mounts the canvas. |
| Supply chain | three has zero dependencies. R3F + drei add a tree of them to a repo that Aikido scans and that has a release-age rule. |
| Size of the job | ~400 lines: orthographic camera, instanced boxes, raycaster, one tween for camera presets. R3F saves little. |
| Testable | `sceneModel(state)` is a pure function (positions, colours, lit ids). Test it without WebGL. |

**Budget.** Scene chunk ≈ 110–130 kB Brotli, loaded with `import()`, never in the cold entry. It exceeds the 50 kB
route budget, so declare it: one named line in the budget script ("scene chunk ≤ 150 kB"), not a silent pass.
Warm on intent: hover or focus on a ticket row, or idle time after the board is interactive. The guest page loads
it only when the agent asks "this one?".

**CSP: zero changes, if these stay banned.**

| Banned | Why |
|---|---|
| Draco, Meshopt, KTX2 | wasm needs `'wasm-unsafe-eval'`; KTX2 also needs `worker-src blob:` |
| Textured GLB | embedded textures load through `blob:` URLs |
| troika / drei `Text` | blob worker + font from a CDN. Labels are DOM elements. |
| drei `Environment` presets | HDRI fetched from a third-party host |
| MapLibre / deck.gl | blob workers, tile host, size |
| Bloom / post-processing | size and phone GPU. Glow = emissive colour + a pulsing ring. |

WebGL itself needs no directive. Playwright asserts 0 CSP violations with the scene open. Verify that `cobe`
loads its map as an inline `data:` image (allowed by `img-src`).

**Performance.** One `InstancedMesh` for units, flat colours, one directional light, no shadow maps, render on
demand (no idle loop), DPR cap 2 (1.5 on phones). Fine on a mid-range phone.

**Accessibility.** The flat list is the real UI. The canvas is `role="img"` with a live text line ("Building A:
2 units affected, heating"). `prefers-reduced-motion` → cuts instead of camera flights. No WebGL or a lost
context → an SVG floor grid from the same `sceneModel`.

**Assets.** Procedural boxes are enough. Blender MCP: no. The reference's charm is baked light and art direction;
that is a day we do not have. AI 3D generation: no (heavy, textured, inconsistent style). Kenney furniture (CC0,
untextured) only if primitives still look poor after 2 h.

**Many apartments.** Realistic with templates: template by bedroom count, furniture from the amenities list,
mirroring and wall colour seeded by unit id. Building grid from address + unit number ("4B" → floor 4, slot B).
True procedural floor plans: cut.

## 5. Who builds it

| Part | Model | Hours |
|---|---|---|
| `sceneModel` mapping + tests (machine-checkable) | gpt-6.2-sol | 2 |
| Scene shell: lazy chunk, camera presets, picking, fallback | opus-5.5 | 3 |
| Building: instancing, shared assets, widen animation | opus-5.5 | 3 |
| Room: templates, furniture, marker | opus-5.5 | 4 |
| Role integration: operator panel, job card, guest confirm | opus-5.5 | 3 |
| Art direction review: palette, light, motion timing | fable-5.2 | 1 |
| Globe opening (optional) | gpt-6.2-sol | 1 |

About 16 h of work, 6–8 h wall-clock in parallel. Required: a fixture route (`/scene-lab?case=widen`) and a
screenshot loop (Playwright or gpt-6.1-terra). A model cannot judge a scene that it cannot see.

**Gate:** no scene work before the flat round trip works (guest message → ticket → scope widens). If the building
is not on screen from real ticket state after 4 h, switch to the SVG grid and stop.

## 6. Revised 3-minute demo

| Time | Shown |
|---|---|
| 0:00–0:08 | Globe, dots across Europe, Berlin pulses. Cut to the building. "Hundreds of flats. One just got cold." |
| 0:08–0:38 | Guest A, phone, voice: "the heating is dead." The agent knows the booking; one self-help step fails. The room appears, living-room radiator highlighted: "This one?" → Yes. Tracker. |
| 0:38–0:55 | Operator: unit 4B turns amber in the building; ticket row with owner and timer. Click → camera dives into 4B, the radiator glows. |
| 0:55–1:25 | **Wow.** Guest B, unit 3A, voice, other language: "We already know…". No second ticket. The riser through 4B and 3A lights up; the chip changes *Unit 4B → Building · 2 units*; because line. |
| 1:25–1:55 | Technician phone: still view with marker and riser valve, 3 playbook steps, maps link. "Show key-box code" → step-up: TOTP default, SMS / WhatsApp selectable → code visible for 60 s, event logged. |
| 1:55–2:20 | Technician: "part missing, tomorrow 10:00". Ticket blocked, overnight rule fires, approval card "heaters + credit?". Approve. Both trackers update, each in its language; units change colour. |
| 2:20–2:45 | Playbook: 4 h → 2 h, rerun the example cases, green. |
| 2:45–3:00 | Camera pulls back to the block; live numbers; closing line. |

Key-box codes for hundreds of flats are the crown jewels. That makes the step-up part of the story, not a login
screen. Guests have no authenticator app: their step-up uses SMS or WhatsApp to the phone on the booking.

## 7. Risks and cuts

| # | Risk | Answer |
|---|---|---|
| 1 | The scene eats engine time | The gate and the 4 h box in section 5 |
| 2 | "Nice toy" verdict from ops mentors | Queue stays primary. Say "schematic from your unit fields". Ask a mentor on day one whether they know which flats share a riser or uplink. |
| 3 | A convenience import breaks CSP or budget | Banned list, CSP test, declared budget line |
| 4 | Shared-asset data is not in the mock data | Derive from building + category, mark as assumed; a cross-unit merge still needs one click |
| 5 | WebGL fails on the stage laptop or phone | SVG fallback, render on demand, backup video |

Cut order: globe → block → guest "this one?" → technician still view.
**Never cut: the building lighting up when the scope widens.**
