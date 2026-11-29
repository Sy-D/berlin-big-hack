import { config, z } from "zod/mini";

// Zod's object parser probes `new Function` once. The CSP blocks it and the browser reports a
// `script-src` violation even though Zod catches the error. Jitless parsing skips the probe. The
// setting is global to Zod's core; browser modules that parse objects import `z` from here so that
// it is applied first. It is not set in main.tsx because that would put Zod in every route's
// cold JS.
config({ jitless: true });

export { z };
