import { createFileRoute, Link } from "@tanstack/react-router";
import { buttonVariants } from "@/components/ui/button-variants";

export const Route = createFileRoute("/app")({ component: Overview });

function Overview() {
  return (
    <div className="flex flex-col items-start gap-4">
      <img
        className="block rounded-xl ring-1 ring-foreground/10"
        fetchPriority="high"
        src="/overview.png"
        width="128"
        height="128"
        alt=""
      />
      <h1 className="font-heading text-2xl font-semibold">Spare Key</h1>
      <p className="max-w-prose text-muted-foreground">
        Browse furnished apartments and their reservations.
      </p>
      <Link to="/units" className={buttonVariants({ size: "lg" })}>
        Browse units
      </Link>
    </div>
  );
}
