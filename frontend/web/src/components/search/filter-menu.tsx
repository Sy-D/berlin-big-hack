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
          {count > 0 ? (
            <>
              <span
                aria-hidden="true"
                className="grid h-4 min-w-4 place-items-center rounded-sm bg-foreground px-1 text-[10px] leading-none text-background tabular-nums"
              >
                {count}
              </span>
              <span className="sr-only">{count} chosen</span>
            </>
          ) : null}
          <ChevronDownIcon aria-hidden="true" className="size-3.5" />
        </>
      }
      triggerClassName={cn(
        styles.press,
        "inline-flex h-10 shrink-0 items-center gap-1.5 rounded-lg bg-muted pr-2.5 pl-3 font-mono text-xs uppercase outline-none select-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground pointer-coarse:min-h-11 [@media(hover:hover)]:hover:shadow-[var(--overlay-hover)]",
        count > 0 && styles.active,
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
        count > 0 ? (
          <Button
            variant="ghost"
            size="sm"
            className="justify-start"
            onPress={() => {
              onChange([]);
              close();
            }}
          >
            Clear {label.toLowerCase()}
          </Button>
        ) : null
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
