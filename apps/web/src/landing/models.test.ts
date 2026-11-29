import { expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { z } from "zod";
import { layout } from "./building/building-layout";
import { FLOOR_NAMES, MODEL_OF, MODELS, NODE_OF } from "./scene";

// The scene throws when a model lacks a part a guest can mark, and GLTFLoader drops an image it cannot load without an
// error. These checks read the committed GLBs, so a re-bake that renames a part or embeds an image fails here.
const gltfSchema = z.object({
  nodes: z.array(z.object({ name: z.string().optional() })),
  images: z.array(z.object({ uri: z.string().optional(), bufferView: z.number().optional() })),
  materials: z.array(
    z.object({ name: z.string(), occlusionTexture: z.object({ texCoord: z.number() }).optional() }),
  ),
});

const folder = new URL(`../../public${MODELS}`, import.meta.url);

function readGltf(file: string) {
  const bytes = readFileSync(new URL(file, folder));
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  expect(bytes.subarray(0, 4).toString()).toBe("glTF");
  const length = view.getUint32(12, true);
  expect(bytes.subarray(16, 20).toString()).toBe("JSON");
  return gltfSchema.parse(JSON.parse(bytes.subarray(20, 20 + length).toString()));
}

const usedTemplates = new Set<string>(layout.units.map((unit) => unit.templateId));

for (const [templateId, file] of Object.entries(MODEL_OF)) {
  test(`${file} has every part a guest can mark, its lightmap and only image files beside it`, () => {
    expect(usedTemplates.has(templateId)).toBe(true);
    const gltf = readGltf(file);
    const names = new Set(gltf.nodes.map((node) => node.name));
    for (const name of Object.values(NODE_OF)) expect(names).toContain(name);
    expect(FLOOR_NAMES.filter((name) => names.has(name)).length).toBeGreaterThanOrEqual(4);

    for (const material of gltf.materials) {
      expect({ material: material.name, lightmapUv: material.occlusionTexture?.texCoord }).toEqual({
        material: material.name,
        lightmapUv: 1,
      });
    }
    for (const image of gltf.images) {
      expect(image.bufferView).toBeUndefined();
      const uri = image.uri ?? "";
      expect(uri).toMatch(/^[\w-]+\.png$/);
      expect(existsSync(new URL(uri, folder))).toBe(true);
      if (uri.endsWith("_lightmap.png")) {
        expect(existsSync(new URL(uri.replace(".png", "_1024.png"), folder))).toBe(true);
      }
    }
  });
}
