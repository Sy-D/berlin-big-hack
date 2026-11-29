import { createFileRoute } from "@tanstack/react-router";
import { ExplorePage } from "@/explore/explore";

// The zoom explorer: from one fitting out to the globe. A demo route until it moves into the landing page.
export const Route = createFileRoute("/proto/explore")({
  component: ExplorePage,
});
