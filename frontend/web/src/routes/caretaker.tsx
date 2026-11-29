import { createFileRoute } from "@tanstack/react-router";
import { CaretakerPage } from "@/caretaker/page";

// The caretaker dashboard: the caretaker's buildings in 3D, lit by live tickets from the case brain.
export const Route = createFileRoute("/caretaker")({ component: CaretakerPage });
