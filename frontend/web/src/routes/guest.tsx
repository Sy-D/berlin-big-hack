import { createFileRoute } from "@tanstack/react-router";
import { GuestPage } from "@/guest/page";

// The guest flow: the prompt hero, the hero chat and the building story.
export const Route = createFileRoute("/guest")({
  component: GuestPage,
});
