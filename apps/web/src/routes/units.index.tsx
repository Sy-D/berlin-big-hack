import * as stylex from "@stylexjs/stylex";
import type { units as fixtureUnits } from "@spare-key/shared/fixtures";
import { useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useDeferredValue, useState } from "react";
import { unitsQuery } from "../queries";
import { styles } from "../styles";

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
      <h1>Units</h1>
      <div {...stylex.props(styles.controls)}>
        <label htmlFor="unit-filter">Filter units</label>
        <input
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
      <p role="status">
        {filtered.length === 0
          ? "No matching units"
          : `Showing ${first + 1}–${last} of ${filtered.length} units`}
      </p>
      <ul>
        {filtered.slice(first, last).map((unit) => (
          <li key={unit.id}>
            <Link to="/units/$unitId" params={{ unitId: unit.id }} preload={false}>
              {unit.name}
            </Link>{" "}
            · {unit.district}
          </li>
        ))}
      </ul>
      <div {...stylex.props(styles.controls)}>
        <button
          type="button"
          disabled={filterPending || page === 0}
          onClick={() => setPage(page - 1)}
        >
          Previous page
        </button>
        <button
          type="button"
          disabled={filterPending || last >= filtered.length}
          onClick={() => setPage(page + 1)}
        >
          Next page
        </button>
      </div>
    </>
  );
}
