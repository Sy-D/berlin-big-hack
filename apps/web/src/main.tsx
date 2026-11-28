import { QueryClientProvider } from "@tanstack/react-query";
import { RouterProvider } from "@tanstack/react-router";
import { createRoot } from "react-dom/client";
import { queryClient } from "./queries";
import { router } from "./router";

const root = document.getElementById("app");
if (!root) throw new Error("Missing application root");

if (import.meta.env.PROD && Math.random() < 0.1) {
  const stop = router.subscribe("onRendered", ({ toLocation }) => {
    stop();
    const route = router.state.matches.at(-1)?.routeId ?? "__root__";
    void import("./vitals").then(
      ({ observeVitals }) => observeVitals(route, toLocation.pathname),
      () => {},
    );
  });
}

createRoot(root).render(
  <QueryClientProvider client={queryClient}>
    <RouterProvider router={router} />
  </QueryClientProvider>,
);
