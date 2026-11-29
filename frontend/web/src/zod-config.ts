import { config } from "zod/mini";

// Zod's object parser probes `new Function` once per schema; the production CSP (no 'unsafe-eval') reports that probe
// as a violation even though zod catches it. Jitless parsing skips the probe. main.tsx imports this module first, so
// the setting is in place before any schema is built.
// The app uses zod/mini only: the classic API's chained methods pull most of zod's core into the chunk every route loads
// (PR #59 put /units/$unitId over its cold JS budget that way).
export const zodJitless = config({ jitless: true }).jitless === true;
