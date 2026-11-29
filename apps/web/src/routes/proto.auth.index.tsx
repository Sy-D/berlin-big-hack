import { createFileRoute, useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { staffAuth } from "@/auth/api";
import { demoStaffAuth } from "@/auth/demo";
import { Lead, StepHeader, StepHeading } from "@/auth/parts";
import { ProtoPage } from "@/auth/proto-page";
import { defaultRedirect } from "@/auth/redirect";
import { SignInDialog } from "@/auth/sign-in-dialog";
import { z } from "zod/mini";

// Demo page for the sign-in dialog until the landing header carries the button. `api=live`
// switches from demo data to the real API and, as on the landing, goes on to the board; the
// end-to-end test uses it.
const search = z.object({ api: z.catch(z.optional(z.literal("live")), undefined) });

export const Route = createFileRoute("/proto/auth/")({ validateSearch: search, component: Proto });

function Proto() {
  const { api } = Route.useSearch();
  const router = useRouter();
  const [signedIn, setSignedIn] = useState(false);
  return (
    <ProtoPage
      action={
        <SignInDialog
          // A new dialog after a demo sign-in, so the next opening starts at the password.
          key={String(signedIn)}
          auth={api ? staffAuth : demoStaffAuth}
          onDone={() => (api ? router.history.push(defaultRedirect) : setSignedIn(true))}
        />
      }
    >
      <StepHeader>
        <StepHeading>{signedIn ? "Signed in" : "The landing goes here"}</StepHeading>
        <Lead>
          {signedIn
            ? "In the app you now land on the board."
            : "Staff open the sign-in with the Log in button at the top right."}
        </Lead>
      </StepHeader>
    </ProtoPage>
  );
}
