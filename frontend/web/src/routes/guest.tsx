import { createFileRoute, redirect } from "@tanstack/react-router";

// The guest flow now lives on `/`.
export const Route = createFileRoute("/guest")({
  beforeLoad: () => {
    throw redirect({ to: "/", replace: true });
  },
});
