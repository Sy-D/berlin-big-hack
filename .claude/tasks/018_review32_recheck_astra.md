# PR #32 recheck at 16e7c0b

Reviewed bd69f8b..16e7c0b. All ten fixes are verified within PR #32. File references below are under packages/building. Test line numbers refer to src/layout.test.ts.

| Step | Ruling | Implementation and covering test |
| --- | --- | --- |
| 1. Riser placement | Verified | README.md:17 specifies world-space midpoint and identity rotation. src/index.ts:147 computes the midpoint. Tests at 121 and 307 check centres in two columns. |
| 2. Party walls | Verified | src/index.ts:131 emits one wall per internal boundary on each floor. Test at 70 checks six party walls, their IDs, extents and heights. |
| 3. Cutaway and camera | Verified | Tests at 54 and 95 project all eight tall-scene corners and measure actual wall heights by side. See mutations below. |
| 4. Demo layout | Verified for this PR | README.md:11 and fixture at 18 use three units per floor in floor-major order. Test at 102 checks exact membership 1/4/7, continuous vertical endpoints, passage through 4/7 and zero branches. Snapshot at 187 checks placements and ticket selection. |
| 5. Slab clearance | Verified | src/index.ts:217 recesses the top by 0.02 m. Test at 50 checks the upper slab. README.md:15 documents the clearance and drops the old workaround. |
| 6. Ordering and invalid inputs | Verified | Test at 164 reverses two assets and their members. Cases at 238–257 cover duplicate asset IDs, a one-sided link, a uniquely identified fractional position and a fractional floor. |
| 7. Type exports | Verified | src/index.ts:18–52 and :236 export all eight types. Tests import them at 6–14 and typecheck passes. |
| 8. Trunk collisions | Verified | src/input.ts:93 keys on kind and leftmost served position. Test at 272 rejects colliding risers on different floors and accepts separate columns. |
| 9. Caps | Verified | src/input.ts:6, :18, :23 and :34 enforce ID and link limits. Tests at 314 and 325 check the ID boundary and each oversized array. |
| 10. Uplink chase | Verified | README.md:18 locates the chase at x = 5.95 m. Test at 146 checks the text against the generated port and checks its coordinates. |

**Mutation results.** In a detached worktree I changed one value at a time, ran the building suite and restored the file. All six mutations failed. Full-height cut walls failed the wall-height assertion. Zero frame height failed projected-corner containment. Accepting fractional positions failed invalid-input validation. Halving party-wall thickness failed its x-extent check, removing slab recess failed the top elevation check, and shifting the riser 0.1 m failed its vertical-path coordinates. Restored suite passed 11/11.

**Gates and reviews.** All eight local gates passed. The full suite passed 204/204 with an isolated PostgreSQL database after the first run lacked AUTH_TEST_DATABASE_URL. CI reported 14 successful checks, including all code and security gates. CodeRabbit was pending with zero unresolved threads. No regression found in the reviewed diff.

**Demo integration.** The separate case-API branch at 47ecd65 still seeds units 2–7 with one riser (apps/api/src/seed-demo.ts:20–24). Following the mapper guidance with those rows cannot produce the reviewed fixture. Before the integrated demo, update that seed to create units 1–9 and assign the hot-water riser only to 1, 4 and 7.

Score: 10/10 for the reviewed fixes  
ready to merge: no (CodeRabbit check pending)  
Remaining required changes to PR #32: none. Remaining merge condition: CodeRabbit completes successfully.
