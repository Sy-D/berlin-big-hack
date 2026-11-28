import { createFileRoute } from "@tanstack/react-router";
import { heroStill } from "@/proto/landing-layers/hero-still";
import { LandingLayers } from "@/proto/landing-layers/page";

export const Route = createFileRoute("/proto/landing-layers")({
  // beforeLoad stays in the entry bundle, so the hero still starts loading before the page chunk.
  beforeLoad: () => {
    if (document.querySelector(`link[rel="preload"][href="${heroStill}"]`)) return;
    const link = document.createElement("link");
    link.rel = "preload";
    link.as = "image";
    link.href = heroStill;
    link.setAttribute("fetchpriority", "high");
    document.head.append(link);
  },
  component: LandingLayers,
});
