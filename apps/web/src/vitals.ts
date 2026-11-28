import { onCLS, onINP, onLCP } from "web-vitals/attribution";
import { router } from "./router";

type Vital = "CLS" | "INP" | "LCP" | "revisit-navigation";

export interface RouteVisit {
  readonly start: number;
  readonly route: string;
}

interface VitalsContext {
  entryRoute: string;
  entryPath: string;
  history: readonly RouteVisit[];
}

function report(name: Vital, value: number, route: string) {
  const release = import.meta.env.VITE_PUBLIC_RELEASE ?? "local";
  navigator.sendBeacon("/api/vitals", JSON.stringify({ name, value, route, release }));
}

export function observeVitals({ entryRoute, entryPath, history }: VitalsContext) {
  const visited = new Set([entryPath]);
  let navigationStart = 0;

  function routeAt(time: number | undefined) {
    if (time === undefined) return entryRoute;
    return history.findLast((entry) => entry.start <= time)?.route ?? entryRoute;
  }

  router.subscribe("onBeforeNavigate", () => {
    navigationStart = performance.now();
  });

  router.subscribe("onRendered", ({ toLocation }) => {
    if (navigationStart && visited.has(toLocation.pathname)) {
      const start = navigationStart;
      const route = history.at(-1)?.route ?? entryRoute;
      requestAnimationFrame(() => report("revisit-navigation", performance.now() - start, route));
    }
    visited.add(toLocation.pathname);
    navigationStart = 0;
  });

  onLCP(({ name, value }) => report(name, value, entryRoute));
  onINP(({ name, value, attribution }) =>
    report(name, value, routeAt(attribution.interactionTime)),
  );
  onCLS(({ name, value, attribution }) =>
    report(name, value, routeAt(attribution.largestShiftTime)),
  );
}
