# PR #23 re-check (`feat/blender-apartment`, `6d50d71` vs `c4cb0ec`)

Reviewer: Gemini 4 Neon (read-only; temp worktree `/tmp/neon-rc23` removed). Branch commits in `origin/main..origin/feat/blender-apartment`: `7c8523b`, `6d50d71` (`c4cb0ec` is not an ancestor).

## 1. Judge fix checklist (11 steps)

| Step | Status | Location | Verification |
| --- | --- | --- | --- |
| 1. Disable `render.use_stamp*` | **verified** | `assets3d/build_apartment.py:462-464` | 0 `tEXt`/`iTXt`/`zTXt` chunks across all 6 PNG blobs in `7c8523b` and `6d50d71` (only 54 B 72-DPI TIFF `eXIf`). Dirty-stamp variant (all 16 `use_stamp* = True` + `stamp_note_text = "/Users/fakeuser/..."`) produced byte-identical PNGs with 0 text chunks and no leak. |
| 2. Gate `.blend`, untrack, ignore | **verified** | `assets3d/build_apartment.py:440-443,486`; `.gitignore:13` | `git ls-files assets3d` and `git ls-tree` on both commits list no `.blend`; `git check-ignore -v assets3d/apartment.blend` matches `.gitignore:13`. Headless default and `-- --no-stills` write no `.blend`; `-- --save-blend` writes `153,025 B`. |
| 3. Palette, lights, `Cam_Unit` | **verified** | `assets3d/build_apartment.py:52,55,158-160,166,179-180` | `wall` `(0.70, 0.67, 0.62)`, `tile` `(0.48, 0.55, 0.60)`, fills `80/60 -> 50/38`, world `0.6 -> 0.4`, sun `2.2` unchanged. `Cam_Unit` target `z=1.0`, `ortho_scale=11.5`. Stills show clear fixture-to-wall separation; `apartment_unit.png` alpha margins L=57, T=13, R=57, B=30 px (north corner unclipped). |
| 4. `Cam_Fault_Bathroom` ortho | **verified** | `assets3d/build_apartment.py:182-183` | GLB `Cam_Fault_Bathroom` is `orthographic` (`xmag=2, ymag=1.5`), identical quaternion to `Cam_Unit`, target `(6.15, 4.95, 1.2)`. Still is a pure zoom: vertical tank/riser, fixtures legible, bed reduced. `Cam_Technician_Entrance` stays perspective (`lens=30`). |
| 5. Per-room `Floor_*` + slab | **verified** | `assets3d/build_apartment.py:95-101` | GLB holds 5 single-primitive floors (`Floor_Living`, `Floor_Kitchen`, `Floor_Hall`, `Floor_Bathroom`, `Floor_Bedroom`, 12 tris each) + `Shell_Slab` (12 tris); `Shell_Floor` gone. |
| 6. Inset caps + lower TV | **verified** | `assets3d/room_helpers.py:130-144`; `assets3d/build_apartment.py:259` | GLB `Shell_Walls` height `Y=[0.0000, 2.5000]` (was `2.5150`); `Asset_Riser` `Y=[-0.2500, 2.5000]`. TV `z=0.55..1.10`, sits cleanly below the 1.1 m spine cap in `apartment_unit.png`. |
| 7. Headless rebuild + visuals | **verified** | `apps/web/public/models/*` | Separate Blender 5.2 (`-b --factory-startup`) rebuild to `/tmp` matched committed `apartment.glb` (`8a36a50fd016`) and all 3 PNGs (`f3b4227b9da1`, `cdb254682dcf`, `d3ab079f30e4`) byte-for-byte. All 3 stills read cleanly as images. |
| 8. Privacy, budgets, GLB | **verified** | `apps/web/public/models/*` | PNGs: `277,008 B` (unit), `362,048 B` (bathroom), `353,508 B` (entrance), all 960x720 and `<= 400 KB`, 0 text chunks. GLB: `201,576 B`, 24 nodes, 21 meshes, 7 `Asset_*` nodes, 3 cameras, 0 lights/textures, no Draco. Case-insensitive scan for `/users/`, username and `worktrees` across GLB, PNGs and all files in both commits: 0 hits. |
| 9. README, docstring, fmt | **verified** | `assets3d/README.md:6-10,24-31,60-98`; `assets3d/build_apartment.py:4-6` | File table drops `.blend`; Rebuild covers `-- --save-blend` and stamps off; `Floor_*`, cameras, Building-in-web and `THREE.Group` notes added; docstring adds `--factory-startup`. `bun run fmt:check` clean. |
| 10. PR body `Part of #16` | **verified** | PR #23 body | Line 1 reads `Part of #16`; open points note the Building camera belongs in the web scene and no building issue exists yet (confirmed via `gh issue list --state all`). |
| 11. Rewrite history, push | **verified** | `origin/main..origin/feat/blender-apartment` | Rewritten and force-pushed (`7c8523b` + `6d50d71`); neither commit contains `.blend` or PNG text chunks. PR comment notes `c4cb0ec` remains accessible by SHA on GitHub until GC. Squash-merge collapses the 2 commits. |

## 2. Gates & variants

- **Gates** (in `/tmp/neon-rc23`): `fmt:check`, `lint` (0 errors/warnings), `check` (0 errors), `bun test` (1/1), `bun run audit` (0 vulns), `gitleaks` (`origin/main..HEAD` and `--all`: 0 leaks), `semgrep` (0 findings), `trivy fs` (0 HIGH/CRITICAL). All CI checks on `6d50d71` are green.
- **Variants** (separate headless Blender -> `/tmp`): (1) default rebuild -> 4/4 outputs byte-identical, no `.blend`; (2) `__main__` CLI `-- --no-stills` -> GLB only, byte-identical; (3) `-- --save-blend` -> `.blend` written on demand; (4) pre-enabled `use_stamp*` + secret `stamp_note_text` -> 0 text chunks, no leak, PNGs byte-identical.

## 3. CodeRabbit threads

- **Open inline threads**: 0.
- **Resolved inline thread** (`PRRT_kwDOV_QCeM69FKBz`, `build_apartment.py:177`, `Cam_Unit` `ortho_scale=12.5`): **already fixed** via target `z=1.0` + `ortho_scale=11.5` in `6d50d71` (13 px top margin, keeps unit larger at 320 px).
- **Linked Issues warning** (add `Cam_Building`, ortho `Cam_Technician_Entrance`): **disagree** — per judge rulings #4 and #8 (`Part of #16`, Building preset in web scene, entrance stays perspective).
- **Security Architecture note (Low)** (`reset_scene()` wipes open session): **disagree** — developer-only interactive MCP path; headless rebuild uses `--factory-startup`.

## 4. Regressions

None. All capped wall segments are `>= 0.30 m` (no degenerate geometry from `-0.015 m` inset) and all 7 `Asset_*` origins are unchanged. (Minor doc nits: `assets3d/README.md:18` omits dimensions/transparency for `apartment_technician_entrance.png`; PR comment cites 14/31 px margins vs 0-indexed 13/30 px.)

**Score:** 9.5/10
**ready to merge: yes** (squash-merge)
**Remaining required changes:** None.
