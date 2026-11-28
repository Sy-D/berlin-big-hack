import { createFileRoute } from "@tanstack/react-router";
import { Harness } from "../proto/apartment/Harness";
import { searchSchema } from "../proto/apartment/search";

// Design exploration for issue #4. Not linked from the app; delete with src/proto/apartment.
export const Route = createFileRoute("/proto/apartment")({
  validateSearch: searchSchema,
  component: Harness,
});
