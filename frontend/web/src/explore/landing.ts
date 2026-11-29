// The only file that reaches into the landing page's building. It changes in parallel, so a rebase touches this
// adapter and nothing else.
export { layout } from "../landing/building/building-layout";
export {
  RISER_UNIT_IDS,
  UNIT_IDS,
  partName,
  type Part,
  type PartKind,
  unitList,
} from "../landing/parts";
export type { SceneView, SplitScene } from "../landing/scene";

/** The apartment model the close-up loads. Its node names (Asset_Riser, Shell_FrontDoor, ...) are in closeup-scene.ts. */
export const APARTMENT_MODEL_URL = "/models/apartment.glb";

/** three.js and the building model load as their own chunk, after the page is up. */
export function loadBuildingScene() {
  return import("../landing/scene");
}
