import { createRootRouteWithContext, Link, Outlet, useLocation } from "@tanstack/react-router";
import type { QueryClient } from "@tanstack/react-query";
import { buttonVariants } from "@/components/ui/button-variants";

interface RouterContext {
  queryClient: QueryClient;
}

export const Route = createRootRouteWithContext<RouterContext>()({
  component: Shell,
  notFoundComponent: () => <h1 className="font-heading text-2xl font-semibold">Page not found</h1>,
  errorComponent: () => (
    <h1 className="font-heading text-2xl font-semibold">Unable to load this page</h1>
  ),
});

const navLink = buttonVariants({
  variant: "ghost",
  className:
    "text-muted-foreground aria-[current=page]:bg-muted aria-[current=page]:text-foreground",
});

function Shell() {
  // The landing, sign-in and the prototype pages under /proto/ bring their own full-bleed layout
  // and landmarks.
  const bare = useLocation({
    select: ({ pathname }) =>
      pathname === "/" || pathname === "/sign-in" || pathname.startsWith("/proto/"),
  });
  if (bare) {
    return (
      <div data-renderer={webRenderer}>
        <Outlet />
      </div>
    );
  }
  return (
    <div className="mx-auto max-w-3xl px-6 pb-16" data-renderer={webRenderer}>
      <header className="flex flex-wrap items-center justify-between gap-3 border-b py-4">
        <span className="font-heading text-sm font-semibold">Spare Key</span>
        <nav aria-label="Main" className="flex flex-wrap items-center gap-1">
          <Link to="/app" activeOptions={{ exact: true }} className={navLink}>
            Overview
          </Link>
          <Link to="/units" className={navLink}>
            Units
          </Link>
        </nav>
      </header>
      <main className="pt-8">
        <Outlet />
      </main>
    </div>
  );
}
