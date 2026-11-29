import { useRef, useState } from "react";
import { cn } from "cn";
import { ComboBox, ComboBoxItem, ComboBoxSection } from "@/components/ui/combobox";
import { ActiveFilters } from "./active-filters";
import {
  createIndex,
  FACETS,
  facetOptions,
  type Filters,
  filterChips,
  NO_FILTERS,
  type Portfolio,
  removeChip,
  type SearchHit,
  type SearchSelection,
  search,
  setFacet,
} from "./engine";
import { FilterMenu } from "./filter-menu";
import { GroupHeading, ResultRow } from "./result-row";

interface PortfolioSearchProps {
  readonly portfolio: Portfolio;
  /** A building, unit or ticket was chosen; the page selects it and the camera frames its flat. */
  readonly onSelect: (selection: SearchSelection) => void;
  readonly className?: string | undefined;
}

const hitKey = (hit: SearchSelection) => `${hit.kind}:${hit.id}`;

/**
 * The search above the 3D building: a typeahead over buildings, units and tickets, grouped by kind, with filter menus
 * (building, status, problem, urgency) and removable chips for the active filters.
 */
export function PortfolioSearch({ portfolio, onSelect, className }: PortfolioSearchProps) {
  const index = createIndex(portfolio);
  const [query, setQuery] = useState("");
  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
  const groups = search(index, query, filters);
  const hits = new Map<string, SearchHit>(
    groups.flatMap((group) => group.hits.map((hit) => [hitKey(hit), hit] as const)),
  );
  const chips = filterChips(index, filters);
  const fieldRef = useRef<HTMLInputElement>(null);
  // The chips unmount with the last filter; focus goes back to the field instead of falling to the page.
  const updateFilters = (next: Filters) => {
    setFilters(next);
    if (filterChips(index, next).length === 0) fieldRef.current?.focus();
  };

  return (
    <div
      role="search"
      aria-label="Buildings, units and tickets"
      className={cn("flex flex-col gap-2", className)}
    >
      <ComboBox
        aria-label="Search buildings, units and tickets"
        placeholder="Search a flat, a building or a ticket"
        inputRef={fieldRef}
        inputValue={query}
        onInputChange={setQuery}
        items={groups}
        onSelectionChange={(key) => {
          const hit = key === null ? undefined : hits.get(String(key));
          if (hit) onSelect({ kind: hit.kind, id: hit.id });
        }}
        emptyState={<EmptyState query={query} filterCount={chips.length} />}
        footer={groups.length > 0 ? <KeyHints /> : null}
      >
        {(group) => (
          <ComboBoxSection
            key={group.kind}
            aria-label={group.label}
            title={<GroupHeading group={group} />}
            items={group.hits}
          >
            {(hit) => (
              <ComboBoxItem key={hitKey(hit)} textValue={hit.textValue}>
                <ResultRow hit={hit} query={query} />
              </ComboBoxItem>
            )}
          </ComboBoxSection>
        )}
      </ComboBox>
      <div role="group" aria-label="Filters" className="flex flex-wrap items-center gap-1.5">
        {FACETS.map((facet) => (
          <FilterMenu
            key={facet}
            facet={facet}
            options={facetOptions(index, query, filters, facet)}
            selected={filters[facet]}
            onChange={(values) => setFilters((current) => setFacet(index, current, facet, values))}
          />
        ))}
      </div>
      {chips.length > 0 ? (
        <ActiveFilters
          chips={chips}
          onRemove={(removed) =>
            updateFilters(removed.reduce((next, chip) => removeChip(index, next, chip), filters))
          }
          onClear={() => updateFilters(NO_FILTERS)}
        />
      ) : null}
    </div>
  );
}

function EmptyState({
  query,
  filterCount,
}: {
  readonly query: string;
  readonly filterCount: number;
}) {
  const trimmed = query.trim();
  return (
    <>
      <p className="font-heading text-base text-foreground">
        {trimmed ? `Nothing matches “${trimmed}”` : "Nothing matches these filters"}
      </p>
      <p className="mt-1 text-pretty">
        {filterCount > 0
          ? `${filterCount} ${filterCount === 1 ? "filter is" : "filters are"} on. Remove one to see more.`
          : "Try a flat name, a building or a problem such as heating."}
      </p>
    </>
  );
}

function Key({ children }: { readonly children: string }) {
  return (
    <kbd className="inline-grid h-5 min-w-5 place-items-center rounded-sm bg-muted px-1 font-mono text-[11px] text-foreground">
      {children}
    </kbd>
  );
}

function KeyHints() {
  return (
    <div
      aria-hidden="true"
      className="mt-1 flex items-center gap-4 border-t border-border px-2 pt-2 pb-1 font-mono text-[11px] uppercase text-muted-foreground pointer-coarse:hidden"
    >
      <span className="inline-flex items-center gap-1">
        <Key>↑</Key>
        <Key>↓</Key> move
      </span>
      <span className="inline-flex items-center gap-1">
        <Key>↵</Key> show in the model
      </span>
      <span className="inline-flex items-center gap-1">
        <Key>Esc</Key> close
      </span>
    </div>
  );
}
