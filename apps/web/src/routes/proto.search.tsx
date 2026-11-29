import { createFileRoute } from "@tanstack/react-router";
import { SearchDemo } from "@/components/search/search-demo";

export const Route = createFileRoute("/proto/search")({ component: SearchDemo });
