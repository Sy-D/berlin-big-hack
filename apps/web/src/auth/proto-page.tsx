import { Link } from "@tanstack/react-router";
import type * as React from "react";
import { demoCode } from "./demo";

const link =
  "inline-flex min-h-11 items-center rounded-lg px-3 text-sm font-medium text-muted-foreground outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring aria-[current=page]:bg-muted aria-[current=page]:text-foreground";

/**
 * The demo pages for the auth components: a stand-in for the landing header (brand left, an
 * action slot top right) and links between the three demos.
 */
export function ProtoPage({
  action,
  children,
}: {
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="flex min-h-dvh flex-col bg-muted text-foreground">
      <header className="flex items-center justify-between gap-4 px-6 py-5 sm:px-10">
        <span className="font-heading text-lg leading-none font-semibold">Spare Key</span>
        {action}
      </header>
      <nav aria-label="Auth demos" className="flex flex-wrap gap-1 px-4 sm:px-8">
        <Link to="/proto/auth" search={{}} className={link}>
          Log in
        </Link>
        <Link to="/proto/auth/key-box" search={{}} className={link}>
          Key box
        </Link>
        <Link to="/proto/auth/guest" search={{}} className={link}>
          Guest
        </Link>
      </nav>
      <main className="grid flex-1 place-items-center px-4 pt-6 pb-20">{children}</main>
      <p className="px-6 pb-5 text-center text-sm text-muted-foreground">
        Demo data: any email and password, code {demoCode}. The password "new" starts the
        authenticator setup.
      </p>
    </div>
  );
}

export function ProtoCard({ children }: { children: React.ReactNode }) {
  return (
    <div className="w-full max-w-[26rem] rounded-xl bg-background p-6 ring-1 ring-foreground/10 sm:p-9">
      {children}
    </div>
  );
}
