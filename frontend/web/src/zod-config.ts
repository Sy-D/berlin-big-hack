import { z } from "zod";

// Zod's object parser probes `new Function` once per schema; the production CSP (no 'unsafe-eval') reports that probe
// as a violation even though zod catches it. Jitless parsing skips the probe. main.tsx imports this module first, so
// the setting is in place before any schema is built.
export const zodJitless = z.config({ jitless: true }).jitless === true;
