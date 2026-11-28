# PR #32 Review (`feat/building-layout`, part of #4)

**Scope:** Pure TypeScript `@spare-key/building` package (`packages/building/`) generating deterministic Y-up scene data (unit transforms, slabs, cutaway walls, shared asset risers/branches, ortho cameras, `highlight`).

## Verification & Gates

| Check | Outcome | Notes |
| --- | --- | --- |
| `bun run fmt:check` / `bun run lint` / `bun run check` / `bun run build` | Pass | 0 format issues, 0 oxlint/anti-slop warnings, clean `tsc` & Vite/Bun builds |
| `bun test packages/building/src/layout.test.ts` | Pass (6/6) | 50 assertions, 1 snapshot; `apps/api/src/auth.test.ts` fails locally only without `AUTH_TEST_DATABASE_URL` |
| `bun run audit` / `gitleaks` / `semgrep` / `trivy` | Pass | 0 vulnerabilities, 0 leaks, 0 SAST findings, 0 HIGH/CRITICAL misconfigs |
| Geometry vs `assets3d/README.md` & `apartment.glb` | Verified | Origin `(0,0,0)`, interior `7.5×6 m`, exterior `7.9×6.4 m` (`[-0.2..7.7, -6.2..0.2]`), pitch `2.75 m` (`0.25` slab + `2.5` room), `Asset_Riser` `[5.6, -5.92]` (`y: -0.25..2.5`), `Asset_Boiler` `[2.71, -5.83]`, SW ortho isometric `(-1,+1,+1)/√3` (35.264°) and exact projected AABB bounds |
| Riser continuity, determinism & edge cases (1–8 floors, gaps) | Verified | Continuous `floor 0..topFloor` trunk across unserved gaps, deterministic canonical sorting by `(floor, position)` and `asset.id` |

## Findings

| Severity | Location | Problem | Failure scenario | Smallest fix |
| --- | --- | --- | --- | --- |
| **should** | `packages/building/src/index.ts:38,132-140`, `packages/building/README.md:17` | `Segment` exposes `{ nodeId, floor, start, end }`, omitting `slotOffset` / `transform`, while `UNIT_WIDTH` (`7.9`) and `assetPorts` are unexported. | `README.md:17` tells three.js to preserve `Asset_Riser`'s template-local transform (`[5.6, 1.125, -5.92]` in `apartment.glb`) and translate by storey + slot offsets. A renderer cannot get the slot offset without subtracting hardcoded `[5.6, -5.92]` from `start`, or else double-offsets the riser by `+5.6, -5.92`. | Add `transform: { position: Vector3; rotationY: number }` (slot/storey offset) on `Segment`, or document positioning `Asset_Riser` geometry directly at `(start + end) / 2` (its bounding-box center). |
| **should** | `packages/building/src/index.ts:101-123,183`, `packages/building/README.md:16` | `slabs[floor].bounds.max[1]` is `floor * 2.75`, coplanar with `Floor_*` (`y ∈ [-0.02, 0]`) instead of `Shell_Slab`'s `-0.02` top; omitting `Shell_*` leaves a `0.4 m` un-walled strip between adjacent units. | `Floor_*` instances Z-fight with `slabs` unless every floor material sets `polygonOffset`, and east-side fixtures (`Asset_WaterHeater`, `wc_tank` at `x = 7.5`) float without a party wall when `unitsPerFloor >= 2`. | Note the `0.4 m` party-wall omission (or emit `0.3 m` cut dividers between columns) and stop `slabs` under units at `y - 0.02` (or keep `polygonOffset` explicitly required). |
| **should** | `packages/building/src/input.ts:5,17,22,33,69,82` | `README.md:3` designates `buildingInputSchema.parse` for external data, but `sharedAssets`, `unit.sharedAssetIds`, `asset.units`, and `id` have no `.max(...)` bounds; `id` allows whitespace (`"   "`), and `superRefine` uses `.includes()` inside loops. | Untrusted payloads with huge `sharedAssets` / `asset.units` arrays trigger quadratic scans before rejection; whitespace IDs produce invalid `nodeId`s (`"unit:   "`). | Set `id = z.string().trim().min(1).max(128)`, cap array lengths (`max(48)`), and replace `.includes()` with `Set` lookups in `superRefine`. |
| **should** | `packages/building/src/index.ts:17-46,201` | Node/element types (`CameraPreset`, `UnitNode`, `FloorSlab`, `WallSide`, `ExteriorWall`, `Segment`, `AssetPath`, `HighlightSelection`) are unexported. | `apps/web` renderer helpers must use `BuildingScene["units"][number]` indexed-access types, clashing with workspace `named types` conventions. | Export those types from `packages/building/src/index.ts`. |
| **nit** | `packages/building/src/index.ts:58-62`, `packages/building/README.md:8,17` | `assetPorts.uplink` (`[5.95, -5.92]`) is a synthetic bathroom-chase column beside `Asset_Stopcock`, not `Asset_Router` (`[4.29, -2.60]` in `apartment.glb`), contradicting README line 8. | Template authors or renderer maintainers expect `uplink` at `Asset_Router`. | Document in `README.md` that `uplink` routes through the `[5.95, -5.92]` utility chase rather than `Asset_Router`. |
| **nit** | `packages/building/src/index.ts:87,130,147,173`, `packages/building/src/__snapshots__/layout.test.ts.snap:7` | IEEE-754 arithmetic produces `15.600000000000001` (`2 * 7.9 - 0.2`) and `47.20000000000001`, baked into the snapshot and forcing `toBeCloseTo` in tests. | Noisy snapshot diffs and brittle exact-equality checks downstream. | Round grid coordinates to `1e-6` m (`Math.round(v * 1e6) / 1e6`). |
| **nit** | `packages/building/src/layout.test.ts:100-108,143-159` | Reorder test has only 1 `sharedAsset` (`inputAssets.toSorted` is unexercised); negative tests omit duplicate asset IDs, empty/whitespace IDs, non-integer `floor`, and valid-unit-omitting-asset asymmetry. | A regression in multi-asset sorting or `sharedAssets` `superRefine` checks would not be caught. | Add a second asset to the reorder test and those four cases to `invalidInputs`. |

## Assessment

- **Concept & Case API fit:** Clean, minimal, pure-TS package with zero runtime bloat beyond `zod`. `highlight()` selects units independently of asset membership, matching PR #29's `seed-demo.ts` where units `2..7` share `riserId` while only ticket-affected units (`4` and `7`) should glow.
- **Test quality:** Outcomes and spatial invariants are genuinely asserted (pitch, segment continuity across unserved floors, branch chaining, bounds, camera containment); none pass vacuously.
- **Security:** No PII, secrets, or logging; strict objects and integer/range bounds hold on all geometry inputs apart from the unbounded/untrimmed IDs noted above.
- **Note:** At the SE corner (`index.ts:108-115`), the `0.3 m` cut south wall spans the full corner while `build_apartment.py` runs the `2.5 m` east wall to the SE corner—a minor cutaway improvement with no Z-overlap.

**Score: 8.5 / 10**
