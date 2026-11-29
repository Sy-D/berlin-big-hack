import { expect, test } from "@playwright/test";
import { OrthographicCamera, Vector3 } from "three";
import { buildings } from "../src/caretaker/buildings-layout";
import { CAMERA_DISTANCE, FILL, MODELS, VIEW } from "../src/landing/scene";
import { watchConsole } from "./watch-console";

// /caretaker draws its buildings with the landing page's scene and the textured apartment model. The case brain is
// not part of the built app, so the test answers its API with one caretaker and one open ticket.
const building = buildings.find((candidate) => candidate.name === "Lindenhof Vorderhaus");
const topFloor = building?.layout.units.toSorted((a, b) => b.floor - a.floor)[0];
const flat = building?.units.find((unit) => unit.id === topFloor?.unitId);

test("the caretaker view draws the building with the textured apartment and a tap opens a flat", async ({
  page,
}) => {
  if (!building || !topFloor || !flat) throw new Error("No Lindenhof Vorderhaus in the data");
  const problems = await watchConsole(page);
  const fetched: string[] = [];
  const failed: string[] = [];
  page.on("response", (response) => {
    const { pathname } = new URL(response.url());
    if (response.status() >= 400) failed.push(`${response.status()} ${pathname}`);
    if (pathname.startsWith(MODELS)) fetched.push(pathname.slice(MODELS.length));
  });
  page.on("requestfailed", (request) => failed.push(`failed ${request.url()}`));
  await page.route("/brain/api/hausmeister", (route) =>
    route.fulfill({
      json: [
        {
          id: "hm-1",
          name: "Test Caretaker",
          area: "Mitte",
          buildings: [{ id: building.id, name: building.name }],
          open: 1,
          blocked: 0,
        },
      ],
    }),
  );
  await page.route("/brain/api/hausmeister/tickets?hausmeister=hm-1", (route) =>
    route.fulfill({
      json: [
        {
          id: "t-1",
          title: "Dripping tap",
          building_id: building.id,
          hausmeister_id: "hm-1",
          status: "open",
          category: "plumbing",
          priority: "P3",
          unit_id: flat.id,
          case_id: null,
          source: "guest",
          note: "",
          jobs: [],
          alternatives: null,
          removed: false,
          archived: false,
          updated_at: "2026-11-29T10:00:00Z",
        },
      ],
    }),
  );
  await page.route("/brain/api/stream?*", (route) =>
    route.fulfill({ contentType: "text/event-stream", body: "" }),
  );
  await page.emulateMedia({ reducedMotion: "reduce" });

  await page.goto("/caretaker");
  const view = page.locator(`section[aria-label="3D view of ${building.name}"][data-ready]`);
  await expect(view).toBeAttached();
  await expect(view.locator(`[data-unit="${flat.id}"]`)).toContainText("1 open");
  await page.waitForLoadState("networkidle");
  expect(failed).toEqual([]);
  expect(fetched).toContain("apartment_textured.glb");
  expect(fetched).toContain("apartment_lightmap.png");
  expect(fetched.filter((file) => !file.startsWith("apartment_"))).toEqual([]);

  // Aim at the middle of the top-floor flat with the overview camera the scene sets for the whole building.
  const canvas = view.locator("canvas");
  const box = await canvas.boundingBox();
  if (!box) throw new Error("No canvas");
  const { target, frameWidth, frameHeight } = building.layout.overviewCamera;
  const height = Math.max(frameHeight, frameWidth / (box.width / box.height)) / FILL;
  const width = (height * box.width) / box.height;
  const camera = new OrthographicCamera(-width / 2, width / 2, height / 2, -height / 2, 0.1, 300);
  camera.position.set(...target).addScaledVector(VIEW, CAMERA_DISTANCE);
  camera.lookAt(new Vector3(...target));
  camera.updateMatrixWorld();
  const { min, max } = topFloor.bounds;
  const { x, y } = new Vector3(...min)
    .add(new Vector3(...max))
    .multiplyScalar(0.5)
    .project(camera);
  await page.mouse.click(box.x + ((x + 1) / 2) * box.width, box.y + ((1 - y) / 2) * box.height);
  await expect(
    page.getByRole("group", { name: "Flats" }).getByRole("button", { name: flat.label }),
  ).toHaveAttribute("aria-pressed", "true");
  expect(problems).toEqual([]);
});

test("the old /hausmeister address lands on /caretaker with its query string", async ({ page }) => {
  await page.route("/brain/api/**", (route) => route.fulfill({ status: 503 }));
  await page.goto("/hausmeister?building=bld-c4dd6b9eba2c&unit=unt-04d1cfc2733a");
  await expect(page).toHaveURL(/\/caretaker\?building=bld-c4dd6b9eba2c&unit=unt-04d1cfc2733a$/);
  await expect(page.getByText("Caretaker", { exact: true }).first()).toBeVisible();
});
