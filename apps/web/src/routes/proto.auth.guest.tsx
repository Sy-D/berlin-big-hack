import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { guestStepUp } from "@/auth/api";
import { demoGuestStepUp } from "@/auth/demo";
import { GuestVerification } from "@/auth/guest-verification";
import { ProtoCard, ProtoPage } from "@/auth/proto-page";
import { z } from "zod/mini";

// `guest` (a reservation link token) switches the screen from demo data to the real API; the
// end-to-end test uses it until the guest view mounts the component itself.
const search = z.object({
  guest: z.catch(z.optional(z.string()), undefined),
});

export const Route = createFileRoute("/proto/auth/guest")({
  validateSearch: search,
  component: Proto,
});

function Proto() {
  const { guest } = Route.useSearch();
  const [stepUp] = useState(() => (guest ? guestStepUp(guest) : demoGuestStepUp()));
  return (
    <ProtoPage>
      <ProtoCard>
        <GuestVerification stepUp={stepUp} />
      </ProtoCard>
    </ProtoPage>
  );
}
