import { Button } from "@/components/ui/button";
import { Tag, TagGroup } from "@/components/ui/tag-group";
import type { FilterChip } from "./engine";

interface ActiveFiltersProps {
  readonly chips: readonly FilterChip[];
  readonly onRemove: (chips: FilterChip[]) => void;
  readonly onClear: () => void;
}

/** One chip per chosen value; each removes only itself. */
export function ActiveFilters({ chips, onRemove, onClear }: ActiveFiltersProps) {
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <TagGroup
        aria-label="Active filters"
        items={chips}
        onRemove={(keys) => onRemove(chips.filter((chip) => keys.has(chip.key)))}
      >
        {(chip) => (
          <Tag key={chip.key} textValue={chip.label}>
            {chip.label}
          </Tag>
        )}
      </TagGroup>
      <Button variant="ghost" size="xs" className="text-muted-foreground" onPress={onClear}>
        Clear all
      </Button>
    </div>
  );
}
