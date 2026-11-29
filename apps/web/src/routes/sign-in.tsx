import { createFileRoute, redirect, useRouter } from "@tanstack/react-router";
import { staffAuth } from "@/auth/api";
import { LoginSplit } from "@/auth/login-split";
import { safeRedirect } from "@/auth/redirect";
import { SignInFlow } from "@/auth/sign-in-flow";
import { z } from "zod/mini";

// Anything but a string (TanStack parses `?redirect=1` as a number) counts as no target.
const search = z.object({ redirect: z.catch(z.optional(z.string()), undefined) });

// The page a protected route such as /ops redirects to. The landing opens the same form in a
// dialog (SignInDialog); this route exists so a redirect has somewhere to land.
export const Route = createFileRoute("/sign-in")({
  validateSearch: search,
  loaderDeps: ({ search: { redirect: target } }) => ({ target }),
  loader: async ({ deps }) => {
    const session = await staffAuth.session();
    // Someone already signed in goes straight on, through the same check as after a sign-in.
    if (session === "full") {
      throw redirect({ href: safeRedirect(deps.target, window.location.origin), replace: true });
    }
    return session;
  },
  // The session can change in another tab; ask again on every visit.
  staleTime: 0,
  gcTime: 0,
  component: SignIn,
});

function SignIn() {
  const session = Route.useLoaderData();
  const { redirect: target } = Route.useSearch();
  const router = useRouter();
  return (
    <main>
      <LoginSplit variant="page">
        <SignInFlow
          auth={staffAuth}
          session={session}
          onDone={() => router.history.replace(safeRedirect(target, window.location.origin))}
        />
      </LoginSplit>
    </main>
  );
}
