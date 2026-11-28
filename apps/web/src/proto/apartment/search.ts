import { z } from "zod/mini";

// Kept apart from registry.ts: the route file imports this into the entry chunk.
export const lookIds = ["flat", "studio", "baked", "textured", "ops"] as const;
export type LookId = (typeof lookIds)[number];

/** An unknown or missing `v` falls back to the baseline instead of failing the route. */
export const searchSchema = z.object({ v: z.catch(z.enum(lookIds), "flat") });
