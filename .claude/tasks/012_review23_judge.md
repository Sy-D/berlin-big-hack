# Judge ruling: PR #23 (`feat/blender-apartment`, head c4cb0ec)

Judge: opus-5.5, read-only. Inputs: `012_review23_fable.md` (F), `012_review23_neon.md` (N), the diff, the three stills,
issues #6 and #16. Verification: a separate background Blender 5.2 (`-b --factory-startup`, output to /tmp only), a PNG
chunk scanner, a GLB JSON parse, and `zstd -dc` on the `.blend`.

**Verdict: 2 blockers (privacy). Merge after the checklist.** The geometry, names, budgets and reproducible build are
sound. The headless rebuild gives a byte-identical GLB (sha256 `b40c1ea4…`).

## Rulings

| # | Finding (source) | Ruling | Evidence / reason | Minimal fix | Sev |
|---|---|---|---|---|---|
| 1 | PNG `tEXt` leaks a local path (N) | **agree** | All 3 PNGs: `File=/Users/<user>/.t3/worktrees/berlin-big-hack/t3-…/assets3d/apartment.blend`, plus `Date` and `RenderTime`. I set every `render.use_stamp_*` (16 props) to False and rebuilt: 0 text chunks, sizes unchanged (±0.3 KB). | Before rendering, set every `scene.render` property whose name starts with `use_stamp` to False. Re-render. | **blocker** |
| 2 | `.blend` committed, with an embedded path (N) | **agree, raised to blocker** | The zstd payload holds `/Users/<user>` (the remembered directory of the "Save As" operator). My clean `--factory-startup` rebuild still embeds it, so no setting fixes it. The file is derived (rebuilt in about 2 s) and is not served. | `git rm --cached assets3d/apartment.blend`, add it to `.gitignore`, and gate `save_as_mainfile` behind `-- --save-blend`. Update the README file table and the "Rebuild" text. | **blocker** |
| 3 | Leak persists in history | judge's addition | Both leaks are in commit c4cb0ec on the public branch. A fix commit on top removes nothing. GitHub keeps the old commit through `refs/pull/23`. That residue is low risk, because the author name is already public in commit metadata. | Amend the single commit, force-push, squash-merge. Do not report the leak as "gone". | (part of 1–2) |
| 4 | `Closes #16`, but no Building camera (F 3a) | **agree** | #16 asks for Building, Unit, Fault and Technician presets. The PR body admits that Building is missing. | Change it to "Part of #16". Move the Building preset to the building issue. Per F, define it in the web scene with the `Cam_Unit` direction. | should |
| 5 | Overexposed, no value separation (F 2, F 4.1) | **partial** | The stills confirm it. The bathroom is a white block and the toilet is invisible in `Cam_Unit`. Wall albedo 0.86 also ships in the GLB, which leaves no headroom for a highlight. "Three.js will blow out" depends on the web lights. | Wall albedo to about 0.68–0.72 (F's 0.60 risks a gloomy look; judge by the render). Tile to a distinct blue-grey of about 0.55. Fills and world strength down about 30–40 %. | should |
| 6 | `Cam_Unit` clips the north corner and leaves empty space at the bottom (F 2, F 4.6) | **agree** | Visible in `apartment_unit.png`: the top edge cuts the north corner. | Raise the `centre` z from 0.6 to about 1.0. If needed, set `ortho_scale` to 11.5. | should |
| 7 | Split `Shell_Floor` per room (F 4.3) | **agree** | A room tint is the only highlight that reads at 320 px. The per-room boxes already exist (`build_apartment.py:94-98`). Only the join changes. | Use `Floor_Living`, `Floor_Kitchen`, `Floor_Hall`, `Floor_Bathroom` and `Floor_Bedroom`, and keep the slab as `Shell_Slab`. Update the README names. | should |
| 8 | Bathroom still: perspective distortion, bedroom fills a third of the frame (F 2, F 4.2) | **partial** | Confirmed: the tank leans and the bed takes the foreground. This still is the guest's "room picture" (#6, 0–20 s), so a judge sees it. The entrance still is not in the #6 flow (the technician gets a "plant room" still). | Make only `Cam_Fault_Bathroom` an orthographic crop in the `Cam_Unit` direction, ortho scale about 4–4.5, centred on the bathroom. Leave the entrance camera alone. | should |
| 9 | Key box inside the flat (F 3e, F 4.5) | **partial** | The logic is right: a key safe sits outside the door. But the only frame that shows it clearly is `Cam_Technician_Entrance`, and #6 does not use that frame. In `Cam_Unit` it is a dark dot. | Defer until the entrance still enters the demo. Then put it on the corridor face, add a 1 m landing and shoot from the landing. | nit |
| 10 | `Asset_*` load as `THREE.Group` (N) | **partial** | Each `Asset_*` mesh has 2–4 primitives (GLB parse). Per the GLTFLoader source, a node with several primitives loads as a Group with child meshes. three is not installed here, so this was not run. Only the README is affected. | Add one README line: "look up by name with `getObjectByName`; the node is a Group, so traverse its children for materials". | nit |
| 11 | Wall caps up to z 2.515, above the storey pitch (N) | **partial** | Measured: `Shell_Walls` z = 0.0 … 2.515. In a stack the 1.5 cm strip sits inside the upper slab. The only coplanar faces are on the north-east facades, which the south-west camera never sees. No still changes. | Optional one-liner in `room_helpers.wall`: change `t0, t1 = z1, z1 + 0.015` to `z1 - 0.015, z1`. | nit |
| 12 | T-junction partition overlap causes z-fighting (N) | **disagree** | The only coplanar overlaps are cap top faces, and they share the `cap` material. Same material on the same plane shows no visible flicker. The rest of each overlap is inside the other solid. | None. | — |
| 13 | TV above the cut spine wall (N) | **partial** | `tv` z 0.80–1.45 against a wall cut at 1.1. In the still it reads as a TV on its stand. | Optional: `tv` to z 0.55–1.10. | nit |
| 14 | Router: tiny and dark on the black TV; stopcock is a speck (F 4.7, F 3d) | **partial** | True, but neither asset is in the hot-water story in #6. | Defer to when a router or stopcock case exists. | nit |
| 15 | Boiler vs. tank vs. basement boiler story (F 1) | **disagree as a PR defect** | This is a mock-data decision. #16 requires both meshes. | Decide in the mock data. No model change. | — |
| 16 | Warm hues clash with alert colours (F 2) | **partial** | Copper on the riser is physically right. The alert colour is a web choice: an emissive override in a cool colour. | Web side. | nit |
| 17 | Transparent background, no contact shadow, stray transparent corners (F 2, F 3b) | **agree, web side** | — | Tinted card plus CSS `drop-shadow` in the app. Fix 8 removes the corners. | nit |
| 18 | Bathroom PNG at 385 KB, 4 % under the limit (F 3c) | **agree** | Measured 385,158 B. Any relight can push it over 400 KB. | Re-measure after fixes 5–8. If it is over, crop tighter or let the web pipeline convert to WebP. | (check) |
| 19 | Marker JSON for the PNG fallback (F 4.4) | **partial** | Useful only for the optional "guest taps the shower" step. The cameras are already in the GLB. | Defer to the web or guest-view issue. | nit |
| 20 | Docstring omits `--factory-startup` (N) | **agree** | `build_apartment.py:4` and README:26 disagree. | Fix line 4. | nit |
| 21 | Door handle floats 1 cm off the leaf (N) | **agree on the fact, reject the fix** | Invisible in every still and at web zoom. | None. | — |
| 22 | `doubleSided: true` on all materials (N) | **disagree** | At 3,300 triangles the cost is nil, and double-sided faces are safer for a cutaway. | None. | — |
| 23 | Add an `--output-dir` flag (N) | **disagree** | Out of demo scope. The `__globals__` patch I used for the /tmp rebuild is enough for checks. | None. | — |
| 24 | Icosphere plants look like stock low-poly (F 2) | **disagree** | Polish that does not change what a judge sees. | None. | — |

## Fix checklist for the Blender implementer (in order)

- [ ] 1. `build_apartment.py` `export()`: before the render loop, set every `scene.render.use_stamp*` property to False:
      `for p in r.bl_rna.properties: if p.identifier.startswith("use_stamp"): setattr(r, p.identifier, False)`.
- [ ] 2. Gate `bpy.ops.wm.save_as_mainfile` behind `"--save-blend" in sys.argv`. Run `git rm --cached assets3d/apartment.blend`. Add `assets3d/apartment.blend` to `.gitignore`.
- [ ] 3. Constants: wall albedo about 0.70, tile blue-grey about 0.55, fills and world strength down 30–40 % (the sun stays).
      `Cam_Unit` centre z to about 1.0 (ortho_scale 11.5 if the corner still clips).
- [ ] 4. `Cam_Fault_Bathroom` to an orthographic crop: same direction as `Cam_Unit`, ortho_scale about 4–4.5, aimed at the bathroom centre (about 6.0, 4.8, 0.9).
- [ ] 5. Split the floor join into `Floor_*` per room plus `Shell_Slab`.
- [ ] 6. Optional one-liners: inset the wall caps (#11), lower the TV (#13).
- [ ] 7. Rebuild: `blender -b --factory-startup -P assets3d/build_apartment.py`. Look at all three stills. Judge the walls and bathroom against the old stills: lighter is not the goal, separation is.
- [ ] 8. Verify:
      - each PNG has 0 `tEXt`/`iTXt`/`zTXt` chunks (chunk scan);
      - each PNG is ≤ 400 KB;
      - `git ls-files assets3d` does not list the `.blend`;
      - `grep -a /Users` over the GLB and PNGs is empty;
      - the GLB holds 7 `Asset_*` nodes and 3 cameras.
- [ ] 9. `assets3d/README.md`:
      - update the file table, the Rebuild section, the `Floor_*` names and the camera description;
      - add the Group note (#10);
      - add `--factory-startup` to the docstring (#20).
      Then run `bun run fmt:check`.
- [ ] 10. PR body: change "Closes #16" to "Part of #16". Move the Building preset to the building issue.
- [ ] 11. Amend the single commit and force-push (no fix-on-top). Squash-merge.
