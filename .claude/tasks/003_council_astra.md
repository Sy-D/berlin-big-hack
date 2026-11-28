# Astra council report · Arbio property view

**Build the unit-to-building reveal.** Score **8/10** for a ticket-linked cutaway, **3/10** for the full globe-to-room journey. The strongest frame is the instant an operator can see two independent reports on the same uplink, approve one maintenance assignment, and explain the decision. That demonstrates technical complexity, gives the cutaway a creative purpose, and answers Monday’s question of who goes where. The playbook supplies the evidence. A camera move alone cannot explain the escalation.

| Role | Where the spatial view earns screen space | Where flat UI wins |
|---|---|---|
| Operator | On the selected ticket, show two labeled units and the shared asset. Outline the proposed scope. After approval, highlight the building boundary and mark only the units with reports. | Start in the owner queue. Keep evidence, current owner, approval, undo and next guest update visible beside the drawing. |
| Technician | Show a fixed cutaway when a verified location distinguishes two assets, e.g. the lobby network cabinet versus the router in 2A. | Lead on mobile with address, entrance, floor, asset label, reported symptom, steps tried and next action. Suppress the pin when location is unknown. |
| Guest | An optional room choice helps distinguish a bathroom leak from a kitchen leak. A guest reporting lost Wi-Fi gains little from positioning a pin. | Open on talk/type. Show a private update and “Working again” confirmation. Keep other units and staff notes outside the guest API response. |

## Zoom and rendering

| Level | Decision |
|---|---|
| Room | Build one illustrative cutaway with a labeled device. Borrow the reference image’s open walls and fixed viewpoint. Drop orbit and furniture inspection. |
| Building | Build a floor stack keyed to unit IDs. Fake continuous zoom with a short crossfade between two aligned drawings. Selection and ticket state stay live. |
| Block | Cut. Adjacent buildings can use different providers. |
| Map | Cut the custom map. Give the assigned technician an address and directions link. |
| Globe | Cut. City and building filters already take an operator to the incident. Skip three-globe, cobe, MapLibre and deck.gl. |

**Use SVG with a fixed isometric projection.** Draw three shaded faces per box, two walls, familiar furniture silhouettes and one prominent asset label. Author one studio template and one building elevation. Hundreds of unit IDs can share templates. Accurate floor plans require verified geometry. Mark the sample layout “Illustrative,” use an unordered unit list when floors are unknown, and seed the demo building’s asset relationships explicitly.

Plain three.js with an orthographic camera is my second choice if rotation becomes a tested technician need. R3F plus drei buys declarative meshes and controls, but adds a renderer integration to qualify with Redact. Procedural boxes suffice for either. Blender plus MCP, generated GLBs, Kenney-style kits and AI meshes all introduce asset work without establishing where a real cabinet sits. If WebGL ships later, render on demand and reuse geometry. [R3F performance guidance](https://r3f.docs.pmnd.rs/advanced/scaling-performance)

Dynamic-import the drawing on ticket-panel focus, hover or tap. Keep it outside the login, guest and board entry graphs. Measure production Brotli totals including shared imports against 150 kB cold JS, 50 kB route JS and 20 kB first-view CSS. Use compiled StyleX and local paths. WebGL alone requires no blob worker or Wasm permission. Skip Draco/KTX2 decoder workers, blob URLs and Wasm compilation rather than widening CSP. Keep one origin on the OpenTofu-provisioned Google Cloud deployment. [Three.js decoder documentation](https://threejs.org/docs/pages/DRACOLoader.html)

Render only the selected building. Verify on the demo laptop and a phone while voice streams. On narrow screens use the list first. Provide keyboard buttons, text status, a screen-reader announcement after approval and an instant transition for reduced motion.

**Builder and estimate.** Assign gpt-6.2-astra the ticket-to-view integration and geometry. Budget 8–12 engineer-hours assuming case events and role APIs exist. Allow 2 hours for templates, 3–4 for selection and scope updates, 2–3 for mobile/accessibility, 1–3 for bundle checks and rehearsal. Auth, voice and cloud setup are separate.

## Three-minute demo

| Clock | Action and visible result |
|---|---|
| 0:00–0:18 | Guest in 2A opens their reservation link and says “Wi-Fi stopped working.” Gradium captures the report and speaks the reply. |
| 0:18–0:38 | Gemini selects the allowed second-device question. Guest confirms both devices fail. Show the executed playbook step, unit ticket and maintenance owner. |
| 0:38–0:58 | Operator opens the room cutaway. A second reservation in 3B submits the same symptom. Evidence panel names the shared uplink and both timestamps. |
| 0:58–1:20 | Operator approves the suggested link. Pull back to the building. The same ticket keeps its ID and owner, two units are marked, and the reason is recorded. |
| 1:20–1:42 | Technician opens the assignment and requests restricted cabinet access instructions. Show enrolled factor choices, authenticator selected by default, optional user-selected SMS or WhatsApp via Vonage. Complete TOTP live. |
| 1:42–2:05 | Technician sees the verified cabinet location, completes the playbook check and records service restored. Show the operator’s update arriving live. |
| 2:05–2:30 | Each guest receives a private restoration update. Guest in 2A confirms by voice. Keep 3B’s case awaiting confirmation. |
| 2:30–3:00 | Replay the mentor’s example with two different uplinks. The playbook withholds the merge suggestion. End on the owner and next action for 3B. |

## Five risks and cuts

1. False correlation sends one technician to two unrelated faults. Require a known shared asset and human approval.
2. Illustrative layouts misdirect staff. Show precise pins only on verified locations.
3. Art consumes the build. At hour four, cut room furnishings before cutting the live scope update.
4. Access details leak. Enforce role, assignment and fresh factor server-side. Send only outcome metadata to SIEM.
5. Network delays stall the stage. Rehearse with enrolled TOTP, keep typed input ready, and label any replayed guest event.
