import * as stylex from "@stylexjs/stylex";
import { createRootRouteWithContext, Link, Outlet } from "@tanstack/react-router";
import type { QueryClient } from "@tanstack/react-query";
import { styles } from "../styles";

interface RouterContext {
  queryClient: QueryClient;
}

export const Route = createRootRouteWithContext<RouterContext>()({
  component: Shell,
  notFoundComponent: () => <h1>Page not found</h1>,
  errorComponent: () => <h1>Unable to load this page</h1>,
});

function Shell() {
  return (
    <div {...stylex.props(styles.shell)} data-renderer={webRenderer}>
      <nav aria-label="Main" {...stylex.props(styles.controls)}>
        <Link to="/">Overview</Link>
        <Link to="/units">Units</Link>
      </nav>
      <main>
        <Outlet />
      </main>
    </div>
  );
}
