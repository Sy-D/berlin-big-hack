// Starts the API (watch mode, reads .env) and the Vite dev server together.
// Vite forwards API routes to the API, see frontend/web/vite.config.ts.
const children = [
  Bun.spawn(["bun", "--env-file=.env", "--watch", "backend/api/src/index.ts"], {
    stdio: ["inherit", "inherit", "inherit"],
  }),
  Bun.spawn(["bun", "--bun", "vite"], {
    cwd: "frontend/web",
    stdio: ["inherit", "inherit", "inherit"],
  }),
];

const stop = () => {
  for (const child of children) child.kill();
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);

const code = await Promise.race(children.map((child) => child.exited));
stop();
process.exit(code);
