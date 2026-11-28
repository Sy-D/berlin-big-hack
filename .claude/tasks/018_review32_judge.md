# PR #32 judge ruling (head bd69f8b)

Judge: opus-5.5, read-only. Evidence comes from a temp worktree (removed afterwards), reverted mutations, and a GLB JSON dump of `apps/web/public/models/apartment.glb`.

| # | Finding (source) | Ruling | Evidence | Minimal fix | Sev |
| --- | --- | --- | --- | --- | --- |
| A1 | Two risers in one column share coordinates (Astra) | **Partial** | Reproduced: `r1` (unit on floor 0, slot 0) and `r2` (unit on floor 1, slot 0) both emit `[5.6,-0.25,-5.92]→[5.6,2.5,-5.92]`. The template has one `Asset_Riser` port, so this input has no physical meaning. Demo data cannot hit it: `seed-demo.ts` on `feat/case-api` has one `riserId` and one `uplinkId` for units 2–7. Riser and uplink trunks stay 0.35 m apart. | `superRefine`: reject two assets of the same `kind` whose trunk column (lowest served position) is the same. Add one README sentence. Add a test. | nit |
| A2 | Tests stay green with full-height cut walls and `frameHeight = 0` (Astra) | **Agree** | Reproduced: `CUT_HEIGHT = 2.5` plus `frameHeight: 0 * …` gives 6/6 pass and the snapshot still matches. The camera math is correct: the projection onto right `(1,0,1)/√2` and up `(1,2,−1)/√6` matches `frameWidth`/`frameHeight`. Only the tests are missing. The cutaway is the demo's view, so this gap matters. | Assert `bounds.max[1] − min[1]` for each side (0.3 cut, 2.5 full). Assert that the eight projected corners of the tall scene fit within `frameWidth × frameHeight`. | should |
| A3 | Fractional-position fixture reuses unit ID "1" (Astra) | **Agree** | Reproduced: `position: z.number()` still passes all tests. The fixture fails on the duplicate ID, not on the fraction. | Give the fixture `id: "fraction"`. | nit |
| H1 | Riser segment has no slot offset. README says to keep template transform plus slot offset, but `UNIT_WIDTH` is not exported (Hydrogen) | **Partial** | The README instruction cannot be followed without hard-coding 7.9 or 5.6. The GLB node `Asset_Riser` has translation `[5.6, 1.125, −5.92]`, and its mesh is centred (y ±1.375). So `(start+end)/2` is the exact world position. The fix can be README-only. This is the demo's hero object, and a double offset puts the glowing pipe 5.6 m off. | README: "Place each `Asset_Riser` instance at the segment midpoint with identity rotation (the mesh is centred on its node)." Optional: add `center: Vector3` to `Segment`. | should |
| H2a | Slab top coplanar with `Floor_*` (Hydrogen) | **Partial** | GLB: `Floor_*` top is y = 0, `Shell_Slab` top is −0.02. Procedural slab top is y = 0, so the faces are coplanar. README line 16 already says to depth-offset room floors. This is documented, but the trap can be removed at the source. | `slabs[floor].bounds.max[1] = y − 0.02`, as in `Shell_Slab`. Then remove the depth-offset sentence. | nit |
| H2b | No party walls between columns in the overview (Hydrogen) | **Agree** | The README tells the overview to omit `Shell_*`, and `Shell_Walls` is one merged mesh. So nothing separates columns 0 and 1 (x 7.5–7.9 per boundary). `wc_tank` (x 7.32–7.5) stands against empty space. Units 4 and 7 are in column 1, next to column 0, so the two apartments look like one open floor. | In `exteriorWalls` (or a sibling), emit one **cut** (0.3 m) wall per floor per column boundary, `x ∈ [k·7.9−0.4, k·7.9]`. Make it cut and not full height, because a full wall would hide column 1 from the south-west camera. Add `side: "party"` or a separate list. | should |
| H3 | No array or ID caps, quadratic `.includes`, whitespace IDs (Hydrogen) | **Partial** | 20 000 assets × 20 000 IDs parse in 276 ms, so the worst case is mild. Input comes from the web mapper over our own case API, not from guests. `"   "` is accepted, but `"unit:   "` is a valid, stable string key and harms nothing. AGENTS.md asks for bounded boundary validation, and caps cost one line. | `sharedAssets.max(48)`, `sharedAssetIds.max(3)`, `asset.units.max(48)`, `id.max(128)`. Skip trim and Set rewrites. | nit |
| H4 | Node types not exported (Hydrogen) | **Agree** | The renderer needs `Segment`, `CameraPreset`, `UnitNode` and the others for props. `BuildingScene["units"][number]` works, but it is noise. | Export the eight types. | nit |
| H5 | `uplink` port is not at `Asset_Router` (Hydrogen) | **Partial** | True: port `[5.95,−5.92]` vs router `[4.29,−2.60]`. README line 8 does not claim the router. It says "asset port positions", and those are not defined anywhere in the README. | One README line: uplink runs in the bathroom utility chase at x 5.95, beside the riser. | nit |
| H6 | `15.600000000000001` float noise (Hydrogen) | **Disagree** | This is cosmetic. Exact IEEE output is deterministic, so the snapshot is stable. Rounding adds code for no behaviour change. | None. | — |
| H7 | Reorder test has one asset; negative-case gaps (Hydrogen) | **Agree** | Reversing `sharedAssets` is not exercised, so the asset sort is unverified. Duplicate asset IDs, a non-integer floor and one-sided links (unit lists asset, asset omits unit) are not tested. | Add a second asset to the reorder fixture and add these three invalid cases. | nit |

## Judge note (not raised by reviewers)

The demo fixture puts only units 4 and 7 on the riser. The seed puts units 2–7 on it. With the README's layout, at least two of the other four units must sit in column 0 (there are 8 slots and 4 and 7 take two of column 1's four). So the trunk moves to column 0, and 4 and 7 get floor-level branches. The pipe that lights up then does not run up through 4 and 7. Decide which picture the demo wants. Then either place the seed's riser units in column 1, or have the mapper pass only the ticket's column. Add a fixture that mirrors the seed. Severity: should (demo story).

## Fix checklist (in order)

1. [ ] H1: README riser placement at the segment midpoint (or add `Segment.center`).
2. [ ] H2b: emit 0.3 m cut party walls at column boundaries, and test them.
3. [ ] A2: test wall heights per side, and test that projected corners fit the camera frame.
4. [ ] Judge note: align the demo fixture and mapper guidance with the seed's 6-unit riser.
5. [ ] H2a: slab top at `y − 0.02`, and remove the depth-offset sentence.
6. [ ] A3 + H7: fix the fraction fixture ID, add a second asset to the reorder test, add three invalid cases.
7. [ ] H4: export node types.
8. [ ] A1: reject same-kind assets that share a trunk column.
9. [ ] H3: `.max()` caps on arrays and IDs.
10. [ ] H5: README note on the uplink chase.

Not fixed: H6. The basement endpoint for the boiler beat (Astra's issue #6 remark) is outside this PR.
