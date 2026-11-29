import { createRootRouteWithContext, Link, Outlet, useLocation } from "@tanstack/react-router";
import type { QueryClient } from "@tanstack/react-query";
import { buttonVariants } from "@/components/ui/button-variants";

interface RouterContext {
  queryClient: QueryClient;
}

export const Route = createRootRouteWithContext<RouterContext>()({
  component: Shell,
  notFoundComponent: () => <h1 className={heading}>Page not found</h1>,
  errorComponent: () => <h1 className={heading}>Unable to load this page</h1>,
});

const heading = "font-heading text-3xl font-normal text-balance sm:text-4xl";
const navLink = buttonVariants({
  variant: "ghost",
  className: "aria-[current=page]:bg-lime",
});
// Pages that bring their own full-bleed layout and landmarks.
const BARE = new Set(["/", "/ops", "/caretaker", "/guest", "/hausmeister", "/proto/explore"]);

function Shell() {
  const bare = useLocation({ select: (location) => BARE.has(location.pathname) });
  if (bare) {
    return (
      <div data-renderer={webRenderer}>
        <Outlet />
      </div>
    );
  }
  return (
    <div className="mx-auto w-(--container-page) pb-16" data-renderer={webRenderer}>
      <header className="flex h-16 flex-wrap items-center justify-between gap-3 lg:h-20">
        <Link
          to="/"
          className="font-heading text-2xl leading-none transition-colors hover:text-muted-foreground"
        >
          SpareKey
        </Link>
        <nav aria-label="Main" className="flex flex-wrap items-center gap-2">
          <Link to="/app" activeOptions={{ exact: true }} className={navLink}>
            Overview
          </Link>
          <Link to="/units" className={navLink}>
            Units
          </Link>
        </nav>
      </header>
      <main className="max-w-3xl pt-8 lg:pt-16">
        <Outlet />
      </main>
    </div>
  );
}
