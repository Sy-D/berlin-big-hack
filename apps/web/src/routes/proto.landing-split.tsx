import { createFileRoute, redirect } from "@tanstack/react-router";

// The split view grew into the landing page; the prototype address forwards there.
export const Route = createFileRoute("/proto/landing-split")({
  beforeLoad: () => {
    throw redirect({ to: "/", replace: true });
  },
});
