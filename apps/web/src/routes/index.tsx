import { createFileRoute } from "@tanstack/react-router";
import { LandingSplitPage } from "@/proto/landing-split/page";

// The landing page: the building beside the chat.
export const Route = createFileRoute("/")({
  component: LandingSplitPage,
});
