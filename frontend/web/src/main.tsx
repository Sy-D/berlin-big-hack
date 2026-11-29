import { zodJitless } from "./zod-config";
import { QueryClientProvider } from "@tanstack/react-query";
import { RouterProvider } from "@tanstack/react-router";
import { createRoot } from "react-dom/client";
import { queryClient } from "./queries";
import { router } from "./router";
import type { RouteVisit } from "./vitals";

// The first import configures zod before any schema exists; the check keeps that import in use.
if (!zodJitless) throw new Error("Zod must parse without `new Function` under the production CSP");

const root = document.getElementById("app");
if (!root) throw new Error("Missing application root");

if (import.meta.env.PROD && Math.random() < 0.1) {
  const history: RouteVisit[] = [];
  const stop = router.subscribe("onRendered", ({ toLocation }) => {
    const route = router.state.matches.at(-1)?.routeId ?? "__root__";
    const isEntry = history.length === 0;
    history.push({ start: isEntry ? 0 : performance.now(), route });
    if (!isEntry) return;

    void import("./vitals").then(
      ({ observeVitals }) =>
        observeVitals({ entryRoute: route, entryPath: toLocation.pathname, history }),
      stop,
    );
  });
}

createRoot(root).render(
  <QueryClientProvider client={queryClient}>
    <RouterProvider router={router} />
  </QueryClientProvider>,
);
