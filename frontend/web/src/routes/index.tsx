import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod/mini";
import { GuestPage } from "@/guest/page";

const searchSchema = z.object({
  login: z.optional(z.boolean()),
  redirect: z.optional(z.string()),
});

// Public landing page: the guest flow with the 3D apartment, prompt bar, story and staff Log in dialog.
export const Route = createFileRoute("/")({
  validateSearch: (search) => searchSchema.parse(search),
  component: GuestPage,
});
