import { z } from "zod";

const maxFloors = 8;
const maxUnitsPerFloor = 6;
const maxUnits = maxFloors * maxUnitsPerFloor;
const id = z.string().min(1).max(128);
/** The unit templates the web app draws (frontend/web/public/models/textured). */
export const TEMPLATE_IDS = ["apartment", "studio", "two_room"] as const;
export type TemplateId = (typeof TEMPLATE_IDS)[number];
const unitSchema = z.strictObject({
  id,
  floor: z
    .int()
    .min(0)
    .max(maxFloors - 1),
  position: z
    .int()
    .min(0)
    .max(maxUnitsPerFloor - 1),
  templateId: z.enum(TEMPLATE_IDS),
  sharedAssetIds: z.array(id).max(3),
});
const assetSchema = z.strictObject({
  id,
  kind: z.enum(["riser", "uplink", "boiler"]),
  units: z.array(id).min(1).max(maxUnits),
});

export const buildingInputSchema = z
  .strictObject({
    building: z.strictObject({
      id,
      floors: z.int().min(1).max(maxFloors),
      unitsPerFloor: z.int().min(1).max(maxUnitsPerFloor).optional(),
    }),
    units: z.array(unitSchema).max(maxUnits),
    sharedAssets: z.array(assetSchema).max(48),
  })
  .superRefine(({ building, units, sharedAssets }, ctx) => {
    const slots = new Set<string>();
    const columnTemplates = new Map<number, TemplateId>();
    const unitsById = new Map(units.map((unit) => [unit.id, unit]));
    const assetsById = new Map(sharedAssets.map((asset) => [asset.id, asset]));

    if (unitsById.size !== units.length) {
      ctx.addIssue({ code: "custom", path: ["units"], message: "Unit IDs must be unique" });
    }
    if (assetsById.size !== sharedAssets.length) {
      ctx.addIssue({ code: "custom", path: ["sharedAssets"], message: "Asset IDs must be unique" });
    }

    for (const [index, unit] of units.entries()) {
      const slot = `${unit.floor}:${unit.position}`;
      if (slots.has(slot)) {
        ctx.addIssue({ code: "custom", path: ["units", index], message: "Unit slot is occupied" });
      }
      slots.add(slot);
      // A column is as wide as its template, so every storey in it must use the same one.
      const columnTemplate = columnTemplates.get(unit.position) ?? unit.templateId;
      if (columnTemplate !== unit.templateId) {
        ctx.addIssue({
          code: "custom",
          path: ["units", index, "templateId"],
          message: "Units in one position must share a template",
        });
      }
      columnTemplates.set(unit.position, columnTemplate);
      if (unit.floor >= building.floors) {
        ctx.addIssue({
          code: "custom",
          path: ["units", index, "floor"],
          message: "Outside building",
        });
      }
      if (unit.position >= (building.unitsPerFloor ?? maxUnitsPerFloor)) {
        ctx.addIssue({
          code: "custom",
          path: ["units", index, "position"],
          message: "Outside floor",
        });
      }
      if (
        new Set(unit.sharedAssetIds).size !== unit.sharedAssetIds.length ||
        unit.sharedAssetIds.some((assetId) => !assetsById.get(assetId)?.units.includes(unit.id))
      ) {
        ctx.addIssue({
          code: "custom",
          path: ["units", index, "sharedAssetIds"],
          message: "Expected unique assets that list this unit",
        });
      }
    }

    const trunks = new Set<string>();
    for (const [index, asset] of sharedAssets.entries()) {
      if (
        new Set(asset.units).size !== asset.units.length ||
        asset.units.some((unitId) => !unitsById.get(unitId)?.sharedAssetIds.includes(asset.id))
      ) {
        ctx.addIssue({
          code: "custom",
          path: ["sharedAssets", index, "units"],
          message: "Expected unique units that list this asset",
        });
        continue;
      }
      const trunkPosition = Math.min(
        ...asset.units.map((unitId) => unitsById.get(unitId)?.position ?? Infinity),
      );
      const trunk = `${asset.kind}:${trunkPosition}`;
      if (trunks.has(trunk)) {
        ctx.addIssue({
          code: "custom",
          path: ["sharedAssets", index],
          message: "Assets of the same kind must have different trunk columns",
        });
      }
      trunks.add(trunk);
    }
  });

export type BuildingInput = z.input<typeof buildingInputSchema>;
