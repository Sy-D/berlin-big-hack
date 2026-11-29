import { createFileRoute } from "@tanstack/react-router";
import { LandingPromptNeonPage } from "@/proto/landing-prompt-neon/page";

export const Route = createFileRoute("/proto/landing-prompt-neon")({
  component: LandingPromptNeonPage,
});
