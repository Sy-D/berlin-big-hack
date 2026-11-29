import base from "./playwright.config";
export default {
  ...base,
  use: { ...base.use, baseURL: "http://127.0.0.1:4183" },
  webServer: { command: "PORT=4183 bun scripts/serve.ts", url: "http://127.0.0.1:4183/index.html" },
};
