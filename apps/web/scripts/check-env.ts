import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { build } from "vite";

const canary = "synthetic-private-build-marker";
const publicMarker = "synthetic-public-build-marker";
process.env.VITE_PRIVATE_CANARY = canary;
process.env.VITE_PUBLIC_CANARY = publicMarker;

const output = mkdtempSync(join(tmpdir(), "spare-key-env-"));
try {
  await build({
    build: { outDir: output, emptyOutDir: false },
    plugins: [
      {
        name: "test-client-env-allowlist",
        transform(source, id) {
          if (!id.endsWith("/src/main.tsx")) return;
          return `${source}
document.documentElement.dataset.privateCanary = import.meta.env.VITE_PRIVATE_CANARY;
document.documentElement.dataset.publicCanary = import.meta.env.VITE_PUBLIC_CANARY;
`;
        },
      },
    ],
  });

  let hasPublicMarker = false;
  for (const file of readdirSync(output, { recursive: true, withFileTypes: true })) {
    if (!file.isFile()) continue;
    const contents = readFileSync(join(file.parentPath, file.name));
    if (contents.includes(canary)) throw new Error(`Private variable exposed in ${file.name}`);
    if (contents.includes(publicMarker)) hasPublicMarker = true;
  }
  if (!hasPublicMarker) throw new Error("Public marker was missing from the test build");
} finally {
  rmSync(output, { recursive: true, force: true });
}
process.stdout.write("Private environment value absent from the client build.\n");
