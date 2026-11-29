import { useRef, useState } from "react";
import { cn } from "cn";
import { ComboBox, ComboBoxItem, ComboBoxSection } from "@/components/ui/combobox";
import { ActiveFilters } from "./active-filters";
import { demoPortfolio, type Portfolio } from "./data";
import {
  createIndex,
  FACETS,
  facetOptions,
  type Filters,
  filterChips,
  NO_FILTERS,
  removeChip,
  type SearchHit,
  type SearchSelection,
  search,
  selectedValues,
  setFacet,
} from "./engine";
import { FilterMenu } from "./filter-menu";
import { GroupHeading, ResultRow } from "./result-row";

interface PortfolioSearchProps {
  readonly portfolio?: Portfolio;
  /** A city, building, unit or ticket was chosen; the landing page flies the camera there. */
  readonly onSelect: (selection: SearchSelection) => void;
  readonly className?: string;
}

const hitKey = (hit: SearchSelection) => `${hit.kind}:${hit.id}`;

/**
 * The search above the 3D model: a typeahead over cities, buildings, units and tickets, grouped by kind, with facet
 * menus and removable chips for the active filters.
 */
export function PortfolioSearch({
  portfolio = demoPortfolio,
  onSelect,
  className,
}: PortfolioSearchProps) {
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
      aria-label="Units and tickets"
      className={cn("flex flex-col gap-2", className)}
    >
      <ComboBox
        aria-label="Search cities, buildings, units and tickets"
        placeholder="Search a unit, street, city or ticket"
        inputRef={fieldRef}
        inputValue={query}
        onInputChange={setQuery}
        items={groups}
        onSelectionChange={(key) => {
          const hit = key === null ? undefined : hits.get(String(key));
          if (hit) onSelect({ kind: hit.kind, id: hit.id });
        }}
        emptyState={<EmptyState query={query} filterCount={chips.length} />}
        footer={groups.length > 0 && <KeyHints />}
        className="bg-background/95 shadow-sm"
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
            selected={selectedValues(filters, facet)}
            onChange={(values) => setFilters((current) => setFacet(current, facet, values))}
          />
        ))}
      </div>
      {chips.length > 0 && (
        <ActiveFilters
          chips={chips}
          onRemove={(removed) =>
            updateFilters(removed.reduce((next, chip) => removeChip(next, chip), filters))
          }
          onClear={() => updateFilters(NO_FILTERS)}
        />
      )}
    </div>
  );
}

function EmptyState({ query, filterCount }: { query: string; filterCount: number }) {
  const trimmed = query.trim();
  return (
    <>
      <p className="font-medium text-foreground">
        {trimmed ? `Nothing matches “${trimmed}”` : "Nothing matches these filters"}
      </p>
      <p className="mt-1 text-pretty">
        {filterCount > 0
          ? `${filterCount} ${filterCount === 1 ? "filter is" : "filters are"} on. Remove one to see more.`
          : "Try a unit number, a street or a ticket number such as T-1042."}
      </p>
    </>
  );
}

function Key({ children }: { children: string }) {
  return (
    <kbd className="inline-grid h-5 min-w-5 place-items-center rounded border bg-card px-1 font-sans text-[11px] text-foreground">
      {children}
    </kbd>
  );
}

function KeyHints() {
  return (
    <div
      aria-hidden="true"
      className="mt-1 flex items-center gap-4 border-t px-2 pt-2 pb-1 text-xs text-muted-foreground pointer-coarse:hidden"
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
