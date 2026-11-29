import { createFileRoute } from "@tanstack/react-router";
import { HausmeisterPage } from "@/hausmeister/page";

// The Hausmeister dashboard: the caretaker's buildings in 3D, lit by live tickets from the case brain.
export const Route = createFileRoute("/hausmeister")({ component: HausmeisterPage });
