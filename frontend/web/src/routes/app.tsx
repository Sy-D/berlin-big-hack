import { createFileRoute, Link } from "@tanstack/react-router";
import { buttonVariants } from "@/components/ui/button-variants";

export const Route = createFileRoute("/app")({ component: Overview });

function Overview() {
  return (
    <div className="flex flex-col items-start gap-6">
      <img
        className="block rounded-card bg-muted"
        fetchPriority="high"
        src="/overview.png"
        width="128"
        height="128"
        alt=""
      />
      <h1 className="font-heading text-4xl font-normal text-balance sm:text-5xl">SpareKey</h1>
      <p className="max-w-prose font-heading text-lg text-muted-foreground">
        Browse furnished apartments and their reservations.
      </p>
      <Link to="/units" className={buttonVariants({ size: "lg", className: "mt-2" })}>
        Browse units
      </Link>
    </div>
  );
}
