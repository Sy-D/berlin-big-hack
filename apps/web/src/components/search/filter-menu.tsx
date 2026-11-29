import { cn } from "cn";
import { ChevronDownIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { MenuButton, MenuItem, MenuItemDescription, MenuItemLabel } from "@/components/ui/menu";
import { FACET_LABEL, type Facet, type FacetOption } from "./engine";
import styles from "./search.module.css";

interface FilterMenuProps {
  readonly facet: Facet;
  readonly options: readonly FacetOption[];
  readonly selected: readonly string[];
  readonly onChange: (values: string[]) => void;
}

/**
 * One facet as a multi-select menu. Each option shows how many tickets it would leave; an option that would leave
 * none is disabled unless it is already chosen.
 */
export function FilterMenu({ facet, options, selected, onChange }: FilterMenuProps) {
  const label = FACET_LABEL[facet];
  const count = selected.length;
  return (
    <MenuButton
      aria-label={label}
      trigger={
        <>
          {label}
          {count > 0 && (
            <>
              <span
                aria-hidden="true"
                className="grid h-4 min-w-4 place-items-center rounded-sm bg-primary px-1 text-[10px] leading-none font-semibold text-primary-foreground tabular-nums"
              >
                {count}
              </span>
              <span className="sr-only">{count} chosen</span>
            </>
          )}
          <ChevronDownIcon aria-hidden="true" className="size-3.5 text-muted-foreground" />
        </>
      }
      triggerClassName={cn(
        styles.press,
        "inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-border bg-background pr-2 pl-2.5 text-sm font-medium outline-none select-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 pointer-coarse:min-h-11 [@media(hover:hover)]:hover:bg-muted",
        count > 0 && "border-primary/40 bg-primary/5",
      )}
      items={options}
      selectionMode="multiple"
      selectedKeys={selected}
      disabledKeys={options
        .filter((option) => option.count === 0 && !selected.includes(option.value))
        .map((option) => option.value)}
      onSelectionChange={(keys) =>
        onChange(keys === "all" ? options.map((option) => option.value) : [...keys].map(String))
      }
      footer={(close) =>
        count > 0 && (
          <Button
            variant="ghost"
            size="sm"
            className="justify-start border-t-0"
            onPress={() => {
              onChange([]);
              close();
            }}
          >
            Clear {label.toLowerCase()}
          </Button>
        )
      }
    >
      {(option) => (
        <MenuItem key={option.value} textValue={option.label}>
          <MenuItemLabel>{option.label}</MenuItemLabel>
          <MenuItemDescription>{option.count}</MenuItemDescription>
        </MenuItem>
      )}
    </MenuButton>
  );
}
