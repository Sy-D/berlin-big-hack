import { type JumpToOptions, Map as MapLibre, Marker, setWorkerUrl } from "maplibre-gl";
import stylesheetUrl from "maplibre-gl/dist/maplibre-gl.css?url";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";

// MapLibre loaded as its own chunk. Three choices keep the production CSP as it is:
// - The worker is a same-origin file, so MapLibre starts it with `new Worker(url)` and never builds a blob URL.
// - Every OpenFreeMap URL is rewritten to our proxy (/api/map/, backend/api/src/map-proxy.ts): connect-src 'self'.
// - No built-in controls: their icons are data: URLs in maplibre-gl.css. The page draws its own attribution.

setWorkerUrl(workerUrl);

const UPSTREAM = "https://tiles.openfreemap.org/";
const MAX_ZOOM = 17;
/** The least space between two dots, in pixels. Closer dots are pushed apart along the line between them. */
const DOT_GAP = 4;

export interface MapView {
  readonly center: readonly [number, number];
  readonly zoom: number;
  readonly pitch?: number;
  readonly bearing?: number;
}

export interface MapHandlers {
  /** A zoom the guest made with a wheel, trackpad or fingers, not one of ours. */
  readonly onUserZoom: (zoom: number, center: readonly [number, number]) => void;
  /** The wheel kept pushing in at the closest zoom. */
  readonly onPushIn: (center: readonly [number, number]) => void;
  readonly onReady: () => void;
  /** The style or a resource it needs failed before the map ever drew. */
  readonly onFailed: () => void;
}

export interface MapScene {
  show(view: MapView, reducedMotion: boolean): void;
  /** Centres an element on a point. Returns the function that removes it. */
  place(element: HTMLElement, position: readonly [number, number]): () => void;
  /** Nudges touching dots apart; the map does it on every move, the page after it changes which dots show. */
  spread(): void;
  resize(): void;
  dispose(): void;
}

function cameraFor(view: MapView): JumpToOptions {
  return {
    center: [view.center[0], view.center[1]],
    zoom: view.zoom,
    pitch: view.pitch ?? 0,
    bearing: view.bearing ?? 0,
  };
}

/** MapLibre's own stylesheet, as a same-origin file (style-src-elem 'self'). Resolves once it applies. */
function loadStylesheet() {
  const existing = document.querySelector<HTMLLinkElement>(`link[href="${stylesheetUrl}"]`);
  if (existing?.sheet) return Promise.resolve();
  const link = existing ?? document.createElement("link");
  link.rel = "stylesheet";
  link.href = stylesheetUrl;
  const loaded = new Promise<void>((resolve, reject) => {
    link.addEventListener("load", () => resolve(), { once: true });
    link.addEventListener("error", () => reject(new Error("MapLibre stylesheet failed")), {
      once: true,
    });
  });
  if (!existing) document.head.append(link);
  return loaded;
}

function proxied(url: string) {
  return url.startsWith(UPSTREAM)
    ? { url: `${location.origin}/api/map/${url.slice(UPSTREAM.length)}` }
    : { url };
}

export async function createMapScene(
  container: HTMLElement,
  initial: MapView,
  handlers: MapHandlers,
): Promise<MapScene> {
  await loadStylesheet();
  const map = new MapLibre({
    container,
    style: proxied(`${UPSTREAM}styles/positron`).url,
    transformRequest: proxied,
    ...cameraFor(initial),
    maxZoom: MAX_ZOOM,
    attributionControl: false,
    keyboard: false,
    pitchWithRotate: false,
    renderWorldCopies: false,
  });
  map.on("style.load", () => map.setProjection({ type: "globe" }));
  // With the keyboard handlers off, a focusable canvas is an empty tab stop before the dots.
  map.getCanvas().tabIndex = -1;
  let loaded = false;
  map.once("load", () => {
    loaded = true;
    handlers.onReady();
  });
  map.once("error", () => {
    if (!loaded) handlers.onFailed();
  });

  const centre = (): readonly [number, number] => {
    const { lng, lat } = map.getCenter();
    return [lng, lat];
  };
  map.on("zoomend", (event) => {
    if (event.originalEvent) handlers.onUserZoom(map.getZoom(), centre());
  });
  const handleWheel = (event: WheelEvent) => {
    if (event.deltaY < 0 && map.getZoom() >= MAX_ZOOM - 0.05) handlers.onPushIn(centre());
  };
  container.addEventListener("wheel", handleWheel, { passive: true });

  // Dots that would touch are nudged apart. An empty marker (a place not on this level) has no width and is skipped.
  const markers = new Set<Marker>();
  const spread = () => {
    const shown = [...markers].flatMap((marker) => {
      const radius = marker.getElement().getBoundingClientRect().width / 2;
      return radius > 0
        ? [{ marker, radius, point: map.project(marker.getLngLat()), x: 0, y: 0 }]
        : [];
    });
    for (const [index, a] of shown.entries()) {
      for (const b of shown.slice(index + 1)) {
        const dx = b.point.x - a.point.x;
        const dy = b.point.y - a.point.y;
        const distance = Math.hypot(dx, dy);
        const push = (a.radius + b.radius + DOT_GAP - distance) / 2;
        if (push <= 0) continue;
        const [ux, uy] = distance > 0 ? [dx / distance, dy / distance] : [1, 0];
        a.x -= ux * push;
        a.y -= uy * push;
        b.x += ux * push;
        b.y += uy * push;
      }
    }
    for (const { marker, x, y } of shown) marker.setOffset([x, y]);
  };
  map.on("move", spread);

  return {
    show(view, reducedMotion) {
      const camera = cameraFor(view);
      if (reducedMotion) map.jumpTo(camera);
      else map.flyTo({ ...camera, duration: 1600, curve: 1.6 });
    },
    place(element, position) {
      const marker = new Marker({ element, anchor: "center" })
        .setLngLat([position[0], position[1]])
        .addTo(map);
      markers.add(marker);
      return () => {
        markers.delete(marker);
        marker.remove();
      };
    },
    spread,
    resize() {
      map.resize();
    },
    dispose() {
      container.removeEventListener("wheel", handleWheel);
      map.remove();
    },
  };
}
