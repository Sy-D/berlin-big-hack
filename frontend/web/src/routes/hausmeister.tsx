import { createFileRoute, redirect } from "@tanstack/react-router";

// The old address of the caretaker dashboard. Links from before the rename, and the case brain's /twin/ redirect,
// still land on it; the query string comes along.
export const Route = createFileRoute("/hausmeister")({
  beforeLoad: ({ search }) => {
    throw redirect({ to: "/caretaker", search, replace: true });
  },
});
