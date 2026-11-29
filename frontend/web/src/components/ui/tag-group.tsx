import * as React from "react";
import { cn } from "cn";
import { XIcon } from "lucide-react";
import {
  type AriaButtonProps,
  type AriaTagGroupProps,
  useButton,
  useTag,
  useTagGroup,
} from "react-aria";
import { Item, type ListState, type Node, useListState } from "react-stately";

// Hooks rather than the React Aria Components TagGroup; see combobox.tsx.

/**
 * Removable chips. Arrow keys move between them; Backspace or Delete removes the focused one, and so does its X.
 */
function TagGroup<T extends object>({
  className,
  ...props
}: AriaTagGroupProps<T> & { className?: string }) {
  const ref = React.useRef<HTMLDivElement>(null);
  const state = useListState(props);
  const { gridProps } = useTagGroup(props, state, ref);
  return (
    <div
      {...gridProps}
      ref={ref}
      data-slot="tag-group"
      className={cn("flex flex-wrap gap-1.5", className)}
    >
      {[...state.collection].map((item) => (
        <Tag key={item.key} item={item} state={state} />
      ))}
    </div>
  );
}

function Tag<T>({ item, state }: { item: Node<T>; state: ListState<T> }) {
  const ref = React.useRef<HTMLDivElement>(null);
  const { rowProps, gridCellProps, removeButtonProps, allowsRemoving } = useTag(
    { item },
    state,
    ref,
  );
  return (
    <div
      {...rowProps}
      ref={ref}
      className="inline-flex h-7 items-center rounded-md bg-lime pr-1 pl-2.5 font-mono text-xs uppercase text-foreground outline-none duration-150 ease-out animate-in fade-in-0 zoom-in-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground motion-reduce:animate-none"
    >
      <div {...gridCellProps} className="flex items-center gap-1">
        {item.rendered}
        {allowsRemoving && <RemoveButton {...removeButtonProps} />}
      </div>
    </div>
  );
}

function RemoveButton(props: AriaButtonProps) {
  const ref = React.useRef<HTMLButtonElement>(null);
  const { buttonProps } = useButton(props, ref);
  return (
    <button
      {...buttonProps}
      ref={ref}
      className="relative grid size-5 place-items-center rounded-sm text-foreground outline-none transition-[color,background-color] duration-150 ease-out after:absolute after:-inset-1.5 hover:bg-foreground/10 hover:text-foreground focus-visible:outline-2 focus-visible:outline-foreground"
    >
      <XIcon aria-hidden="true" className="size-3" />
    </button>
  );
}

export { Item as Tag, TagGroup };
