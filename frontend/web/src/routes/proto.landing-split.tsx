import { createFileRoute, redirect } from "@tanstack/react-router";

// The split-view prototype grew into the landing page; its old address forwards there.
export const Route = createFileRoute("/proto/landing-split")({
  beforeLoad: () => {
    throw redirect({ to: "/", replace: true });
  },
});
