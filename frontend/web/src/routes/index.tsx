import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod/mini";
import { LandingSplitPage } from "@/landing/page";

const searchSchema = z.object({
  panel: z.optional(z.enum(["chat", "tickets"])),
});

// The operations / caretaker split view: 3D building on the left, Chat | Tickets on the right.
export const Route = createFileRoute("/")({
  validateSearch: (search) => searchSchema.parse(search),
  component: LandingSplitPage,
});
