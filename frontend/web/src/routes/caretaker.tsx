import { createFileRoute, redirect } from "@tanstack/react-router";

// The caretaker view lives on `/ops` (with the Tickets tab). Keep search params on redirect.
export const Route = createFileRoute("/caretaker")({
  beforeLoad: ({ search }) => {
    throw redirect({ to: "/ops", search: { panel: "tickets", ...search }, replace: true });
  },
});
