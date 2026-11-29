import { createFileRoute } from "@tanstack/react-router";
import { LandingPrompt } from "@/proto/landing-prompt/page";

export const Route = createFileRoute("/proto/landing-prompt")({ component: LandingPrompt });
