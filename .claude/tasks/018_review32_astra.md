| Severity | File and line | Problem and failure scenario | Smallest fix |
| --- | --- | --- | --- |
| Should | `packages/building/src/index.ts:129` | Two different riser IDs can occupy the same physical pipe. I built two units in slot 0 on successive floors, each served by its own riser. Both assets returned a ground segment from `[5.6, -0.25, -5.92]` to `[5.6, 2.5, -5.92]`. Selecting the upper unit’s riser draws the same ground pipe as the lower unit’s independent supply. Separate node IDs cannot distinguish coincident meshes visually. | If each template has one physical riser port per column, reject distinct risers that claim the same trunk and document that constraint. Otherwise give independent trunks distinct routes and join them to their served ports. Test the two-asset case. |
| Should | `packages/building/src/layout.test.ts:43` | The cutaway assertions inspect side names and flags, and the camera assertions inspect the target and relative width. Changing `CUT_HEIGHT` from 0.3 to 2.5 and `frameHeight` to zero together left all six tests and the snapshot green. These regressions would hide interiors and crop the building on wide screens. | Check the actual wall heights for all four sides. Project the eight corners of a tall scene’s bounds onto the preset’s camera axes and assert they fit the supplied frame. |
| Nit | `packages/building/src/layout.test.ts:150` | The fractional-position fixture also repeats an existing unit ID. Removing the integer requirement on position would still leave this test green. | Give this fixture a unique ID, or change the position of an existing unit in place. |

The four-floor demo’s riser matches the Blender pipe centre and spans each slab boundary without a gap. The snapshot records actual transforms, segment endpoints and highlighted IDs. Sorting units by floor and slot and shared assets by ID makes output independent of input order. The determinism fixture exercises unit and member order but contains only one asset. Reversing two assets would also cover the asset sort.

Issue #6 describes a riser reaching a basement boiler. This PR’s documented scene ends at the underside of the ground slab. A renderer implementing that demo beat still needs a basement endpoint or separately authored geometry.

Reviewed head `bd69f8b75324dd99ea4aedb9a4ce2f827b87e9e0`. All local gates passed, including 199 tests against isolated PostgreSQL 17. The two temporary geometry mutations were reverted.

**Score 8/10.**
