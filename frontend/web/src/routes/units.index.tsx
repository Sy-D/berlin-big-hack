import type { units as fixtureUnits } from "@sparekey/shared/fixtures";
import { useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useDeferredValue, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { unitsQuery } from "../queries";

const pageSize = 50;

export const Route = createFileRoute("/units/")({
  loader: async ({ context }) => {
    await context.queryClient.query(unitsQuery);
  },
  component: Units,
});

function Units() {
  const { data: units } = useSuspenseQuery(unitsQuery);
  const [filter, setFilter] = useState("");
  const [page, setPage] = useState(0);
  const normalizedFilter = filter.trim().toLowerCase();
  const search = useDeferredValue(normalizedFilter);
  const filterPending = search !== normalizedFilter;
  return (
    <>
      <h1 className="font-heading text-4xl font-normal text-balance sm:text-5xl">Units</h1>
      <div className="mt-6 grid max-w-sm gap-2">
        <Label htmlFor="unit-filter">Filter units</Label>
        <Input
          id="unit-filter"
          type="search"
          value={filter}
          onChange={(event) => {
            setFilter(event.currentTarget.value);
            setPage(0);
          }}
        />
      </div>
      <UnitList
        units={units}
        search={search}
        page={page}
        filterPending={filterPending}
        setPage={setPage}
      />
    </>
  );
}

type UnitListProps = {
  units: typeof fixtureUnits;
  search: string;
  page: number;
  filterPending: boolean;
  setPage: (page: number) => void;
};

function UnitList({ units, search, page, filterPending, setPage }: UnitListProps) {
  const filtered = units.filter((unit) =>
    `${unit.name} ${unit.district}`.toLowerCase().includes(search),
  );
  const first = page * pageSize;
  const last = Math.min(first + pageSize, filtered.length);

  return (
    <>
      <p
        role="status"
        className="mt-8 font-mono text-xs text-muted-foreground uppercase tabular-nums"
      >
        {filtered.length === 0
          ? "No matching units"
          : `Showing ${first + 1}–${last} of ${filtered.length} units`}
      </p>
      <ul className="mt-3 grid gap-1">
        {filtered.slice(first, last).map((unit) => (
          <li
            key={unit.id}
            className="flex items-baseline justify-between gap-4 rounded-lg bg-muted px-4 py-3"
          >
            <Link
              to="/units/$unitId"
              params={{ unitId: unit.id }}
              preload={false}
              className="font-heading text-lg underline decoration-foreground/30 underline-offset-4 transition-[text-decoration-color] duration-150 hover:decoration-foreground"
            >
              {unit.name}
            </Link>
            <span className="text-sm text-muted-foreground">{unit.district}</span>
          </li>
        ))}
      </ul>
      <div className="mt-4 flex flex-wrap justify-end gap-2">
        <Button
          variant="outline"
          isDisabled={filterPending || page === 0}
          onPress={() => setPage(page - 1)}
        >
          Previous page
        </Button>
        <Button
          variant="outline"
          isDisabled={filterPending || last >= filtered.length}
          onPress={() => setPage(page + 1)}
        >
          Next page
        </Button>
      </div>
    </>
  );
}
