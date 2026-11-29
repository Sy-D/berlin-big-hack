import { createFileRoute, redirect } from "@tanstack/react-router";
import { z } from "zod/mini";
import { staffAuth } from "@/auth/api";
import { LandingSplitPage } from "@/landing/page";

const searchSchema = z.object({
  panel: z.optional(z.enum(["chat", "tickets"])),
});

// The operations / caretaker split view: 3D building on the left, Chat | Tickets on the right.
// Protected: requires a full staff session (password + TOTP).
export const Route = createFileRoute("/ops")({
  validateSearch: (search) => searchSchema.parse(search),
  beforeLoad: async ({ location }) => {
    const state = await staffAuth.session();
    if (state !== "full") {
      throw redirect({
        to: "/",
        search: { login: true, redirect: location.href },
        replace: true,
      });
    }
  },
  component: LandingSplitPage,
});
