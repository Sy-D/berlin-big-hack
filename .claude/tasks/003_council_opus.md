# 003 Council — opus-5.5 — Isometric "Sims-like" property view

Verdict: **build one isometric view, the building cutaway. Make it carry the round-1 wow moment. Fake the
portfolio map. Cut the globe, the city block and the 3D map.** Default to SVG/PNG, not WebGL. Start no 3D work
until scope widening works end to end on the flat board.

## 1. Fit

| Version | Score | Why |
|---|---|---|
| As pitched (globe → map → block → building → room, three roles in 3D) | **4/10** | Judges score the engine: playbook, scope, ownership, guest updates. Globe, map and block show none of these. They also hurt "would we use it on Monday": ops staff work from lists, not orbit cameras. A 5-level zoom chain costs 25–30 h, and that time comes out of the playbook and tests. |
| Cut to building cutaway + room hotspots | **8/10** | The building view *is* the wow moment: unit ticket widens to building, floors light up, the shared asset (boiler, riser, uplink) glows. The room view gives the technician real value: where it is and where the stopcock is. Creativity and UX go up, and the engine keeps its time. |

## 2. Where 3D earns its place, per role

| Role | Home screen (flat) | Isometric view earns its place | Flat is better for |
|---|---|---|---|
| Operator (laptop) | Ticket board grouped by who holds the ball | Building cutaway opens **in context** on a `multi_unit` ticket, or when scope widens. Affected units glow and the shared asset is marked. One glance answers "how big is this?" | Triage, ownership, SLA countdowns, approvals, search, playbook editing |
| Technician (phone, on site) | Job card: address, access, ETA, checklist | Room view with a marker: "leak under bathroom sink, stopcock behind panel left". Building view for "plant room in basement, key safe 2" | The fix steps: a checklist with large tap targets, photo upload, "done" |
| Guest (phone, no login) | Voice / chat + parcel-style tracker | Optional "tap where it is" on their own apartment picture. Fast, fun, and it fills the `location` slot without questions | Everything else. Guests must never need the picture: voice/chat stays primary |

**Monday-value hook:** model a small **asset registry** per unit (boiler, router, stopcock, fuse box, each with
room + anchor point). The playbook links `case_type → asset`. Then the marker is data, not decoration.

## 3. Zoom levels

| Level | Decision | How |
|---|---|---|
| Room | **Build**, 2–3 templates | Pre-rendered isometric PNG per unit type (studio / 1-bed / 2-bed) + SVG hotspot layer from asset anchors |
| Building | **Build**, procedural | Isometric SVG stack generated from mock data (building → floors → units). Units colored by status. Scope widening animates here |
| City block | **Cut** | No data for it. No track value |
| Map | **Fake** as a flat SVG Europe dot map with city counts (ClickHouse live numbers). Used for 8 s at the end | No tiles, no MapLibre |
| Globe | **Cut** | Pure eye candy. If the user insists: `cobe` (~5 kB, WebGL) as a 5 s intro, behind a flag, built last |

## 4. Tech path

**Recommendation: SVG + pre-rendered PNG, no WebGL in the product.** This keeps every budget and needs no CSP
change. Values marked *(verify)* need a check against the strict-CSP Playwright gate.

| Option | Bundle (Brotli) | CSP impact | Verdict |
|---|---|---|---|
| Isometric SVG (building) + StyleX + WAAPI / View Transitions | ~3–8 kB own code | None | **Use** |
| PNG rooms + SVG hotspots | images only, `img-src 'self'` | None | **Use** |
| React Three Fiber + drei | three core alone ≈ 150 kB+, R3F ≈ +40 kB *(verify)* — 3–4× the 50 kB route budget | WebGL itself: none. drei traps: `useGLTF` Draco decoder loads from a CDN and needs `'wasm-unsafe-eval'`; `Environment` presets fetch HDR from a CDN; `Text` (troika) needs `worker-src blob:` and a font | Only for an optional desktop operator room view, as a named lazy chunk with its own budget, warmed on intent. No Draco, no KTX2, no presets, labels via `Html`. Plain three.js: ~40 kB smaller, slower to build, same CSP traps → not worth it |
| MapLibre / deck.gl / three-globe | large; MapLibre needs `worker-src blob:` + tile hosts in `connect-src` | Opens the CSP | **Cut** |

**Assets:** Kenney CC0 furniture kits (GLB + isometric renders *(verify)*) for one consistent style. Render the 2–3
room templates **once, offline** (Blender or a throwaway R3F page) to PNG. No Blender MCP, no AI 3D generation:
both cost hours and give an inconsistent style.

**Many apartments:** procedural floor plans are not realistic, and the mock data likely has none. Use templates by
unit type; generate the building from data (floors from unit numbers if missing), labelled "illustrative layout".

**Performance and accessibility:** SVG/PNG runs on any phone. Every visual has a list twin (same data, keyboard
reachable). Hotspots are `<button>` elements with labels. `prefers-reduced-motion` → instant cuts. Camera moves
< 1.5 s. If R3F is added anyway: `frameloop="demand"`, DPR cap 1.5, no real-time shadows, WebGL-context-lost →
flat fallback.

## 5. Who builds it

| Work | Model | Hours (SVG path) | Hours (R3F path) |
|---|---|---|---|
| Visual system: iso grid, palette, cutaway design, scope-widening choreography (taste ≥ 7) | opus-5.5 authors | 4–6 | 6–8 |
| Building generator from mock data + tests (each unit appears once, status maps to color) | gpt-6.2-sol | 2–3 | 4–6 |
| Room templates + asset anchors + hotspots | opus-5.5 (render), sol (anchor JSON) | 4–5 | 10–14 |
| CSP / budget / perf hardening | gpt-6.2-sol, then astra review | 1 | 4–6 |
| Europe dot map | sol | 1–2 | 3–5 (globe) |
| **Total** | | **12–17 h** | **27–39 h** |

Blender MCP: not needed. Three offline renders plus procedural SVG are enough.

## 6. Revised 3-minute demo

2FA fact: guests have no authenticator app. **TOTP is the staff factor; guests step up with SMS or WhatsApp
(Vonage), choosing the channel.** Showing only TOTP loses the Vonage evidence.

| t (s) | Screen | Beat |
|---|---|---|
| 0–20 | Guest A phone | Voice (Gradium): "No hot water." Agent asks one question. Room picture: guest taps the shower. |
| 20–35 | Guest A phone | Agent reads the water-heater check from the playbook (Gemini chose step `hw.check_heater`, engine ran it). Check fails → ticket. Tracker: "Assigned → technician 14:00". |
| 35–50 | Ops board | Staff signed in (TOTP). Ticket arrives live via SSE: owner, scope chip `unit`, "because: rule hw.no_hot_water". |
| 50–65 | Guest B phone | Unit 7, same building, opens the guest link on a new device → picks WhatsApp → enters the Vonage code (protects reservation details on an unknown device; same step-up gates door codes) → chat: "shower is cold". |
| 65–95 | Ops board + building cutaway | **Wow.** No second ticket. Scope chip flips `unit → building`; the cutaway opens, units 4 and 7 glow, the riser line runs to the basement boiler. "because: 2 cases, same building, 40 min → hw.shared_supply". Each guest gets one private line with the next update time. |
| 95–115 | Technician phone | Job card: building view → "plant room, basement, key safe 2". Checklist from the playbook. |
| 115–135 | Ops board | Playbook offers €40 credit for guest A; approval needs a step-up → staff enters TOTP. Guest A gets one sentence. |
| 135–150 | All | Technician taps "done" → building incident closes, both child tickets close; units cool to green. Guests get "Works again?" — guest A taps yes. |
| 150–170 | Playbook | Mentor changes "2 cases in 60 min" → "in 90 min". Replay over the example cases: "3 of 24 outcomes change". |
| 170–180 | Europe dot map | Zoom out: live city counts from ClickHouse. Close line. |

3D/iso screen time ≈ 55 s, camera motion < 6 s in total. Keep a recorded fallback for the projector.

## 7. Top 5 risks and cuts

| # | Risk | Mitigation / cut |
|---|---|---|
| 1 | 3D eats the engine time; the demo looks great but the scope logic is shallow | Hard gate: no visual work until scope widening + playbook tests pass on the flat board |
| 2 | R3F/drei breaks the 150/50 kB budgets or the strict CSP (CDN decoders, blob workers, wasm) | SVG/PNG path. If R3F: one named chunk, separate budget, CSP-violation probe in Playwright |
| 3 | Mock data lacks floors, plans or geo | Templates by unit type, floors derived from unit numbers, "illustrative layout" label |
| 4 | Judges read it as a toy ("would we use it on Monday?") | Board stays home; iso views open only in context; every view has a list twin; pitch the asset registry as the ops value |
| 5 | GPU / phone / projector failure on stage | No WebGL in core path, reduced-motion mode, recorded fallback video |

Cut list: globe, 3D map, city block, orbit presets, decorative props, Blender MCP, AI 3D generation, MapLibre.
