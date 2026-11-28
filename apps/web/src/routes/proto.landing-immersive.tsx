import { createFileRoute } from "@tanstack/react-router";
import LandingImmersive from "../proto/landing-immersive/page";

export const Route = createFileRoute("/proto/landing-immersive")({ component: LandingImmersive });
