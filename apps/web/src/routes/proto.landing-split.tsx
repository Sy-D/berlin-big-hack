import { createFileRoute } from "@tanstack/react-router";
import { LandingSplitPage } from "@/proto/landing-split/page";

export const Route = createFileRoute("/proto/landing-split")({
  component: LandingSplitPage,
});
