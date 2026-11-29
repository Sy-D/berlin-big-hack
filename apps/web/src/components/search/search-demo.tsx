import { useState } from "react";
import { Button } from "@/components/ui/button";
import { demoPortfolio } from "./data";
import { createIndex, isOpenTicket, type SearchSelection } from "./engine";
import { PortfolioSearch } from "./portfolio-search";
import { UnitHoverCard } from "./unit-hover-card";

const index = createIndex(demoPortfolio);
const heroUnits = [...index.unitById.values()].filter((unit) => unit.building.id === "berlin-demo");

/** /proto/search, inside the app shell: the search above a stand-in for the 3D model, and what it hands the landing page. */
export function SearchDemo() {
  const [selection, setSelection] = useState<SearchSelection | null>(null);
  const [reported, setReported] = useState<string | null>(null);
  const reportedUnit = reported === null ? undefined : index.unitById.get(reported);

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-1">
        <h1 className="font-heading text-xl font-semibold">Search and filters</h1>
        <p className="text-sm text-pretty text-muted-foreground">
          Prototype for the landing page. Choosing a result calls <code>onSelect</code>, which will
          fly the camera to it.
        </p>
      </header>

      <section
        aria-label="The building"
        className="relative isolate flex min-h-[30rem] flex-col justify-end overflow-hidden rounded-2xl bg-muted p-4 ring-1 ring-foreground/5"
      >
        <PortfolioSearch
          onSelect={setSelection}
          className="absolute inset-x-3 top-3 z-10 max-w-xl sm:inset-x-4 sm:top-4"
        />
        <div className="flex flex-col gap-1 text-sm">
          <span className="text-muted-foreground">3D model stand-in. Last onSelect:</span>
          <output data-testid="selection" className="font-mono text-xs break-all">
            {selection ? JSON.stringify(selection) : "none yet"}
          </output>
        </div>
      </section>

      <section aria-labelledby="units-heading" className="flex flex-col gap-3">
        <div className="flex flex-col gap-0.5">
          <h2 id="units-heading" className="font-heading text-base font-semibold">
            Units in Kastanienallee 12
          </h2>
          <p className="text-sm text-muted-foreground">
            Hover, focus or long-press a unit for its card.
          </p>
        </div>
        <ul className="flex flex-wrap gap-2">
          {heroUnits.map((unit) => {
            const open = unit.tickets.filter(isOpenTicket).length;
            return (
              <li key={unit.id}>
                <UnitHoverCard unit={unit} onReport={setReported}>
                  <Button
                    variant="outline"
                    onPress={() => setSelection({ kind: "unit", id: unit.id })}
                  >
                    {unit.label}
                    {open > 0 && (
                      <span className="text-xs text-muted-foreground tabular-nums">
                        {open} open
                      </span>
                    )}
                  </Button>
                </UnitHoverCard>
              </li>
            );
          })}
        </ul>
        <p role="status" data-testid="report" className="min-h-5 text-sm">
          {reportedUnit
            ? `Reporting a problem in ${reportedUnit.label}, ${reportedUnit.building.name}`
            : ""}
        </p>
      </section>
    </div>
  );
}
