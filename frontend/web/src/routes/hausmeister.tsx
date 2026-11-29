import { createFileRoute, redirect } from "@tanstack/react-router";

// The old address of the caretaker dashboard. Redirects to `/` with the Tickets tab and preserves search params.
export const Route = createFileRoute("/hausmeister")({
  beforeLoad: ({ search }) => {
    throw redirect({ to: "/", search: { panel: "tickets", ...search }, replace: true });
  },
});
