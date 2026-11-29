import * as React from "react";
import { cn } from "cn";
import { SearchIcon, XIcon } from "lucide-react";
import {
  type AriaComboBoxProps,
  type AriaListBoxOptions,
  mergeProps,
  useComboBox,
  useObjectRef,
  useListBox,
  useListBoxSection,
  useOption,
} from "react-aria";
import { Button } from "react-aria-components";
import { type ComboBoxState, Item, type Node, Section, useComboBoxState } from "react-stately";
import { Popover } from "./popover";

// Built on the react-aria hooks and the react-stately collection, not on the React Aria Components ComboBox: those
// build their collection by rendering into a document of their own, which the Redact renderer does not support.

interface ComboBoxProps<T> extends Omit<
  AriaComboBoxProps<T>,
  "allowsCustomValue" | "allowsEmptyCollection" | "label"
> {
  "aria-label": string;
  placeholder?: string;
  className?: string;
  /** Shown in the popover when nothing matches. */
  emptyState?: React.ReactNode;
  /** Under the suggestions, for example key hints. */
  footer?: React.ReactNode;
  /** The text field, for moving focus back to it. */
  inputRef?: React.Ref<HTMLInputElement>;
}

/**
 * A search field whose suggestions open under it as the user types, on ArrowDown, or on a click once it holds a query.
 * The caller filters (pass `items` and `inputValue`); the field keeps what was typed when focus leaves, so a filter
 * menu can be used in between.
 */
function ComboBox<T extends object>({
  className,
  placeholder,
  emptyState,
  footer,
  inputRef: forwardedInputRef,
  ...props
}: ComboBoxProps<T>) {
  const state = useComboBoxState({
    ...props,
    allowsCustomValue: true,
    allowsEmptyCollection: true,
  });
  const groupRef = React.useRef<HTMLDivElement>(null);
  const inputRef = useObjectRef(forwardedInputRef);
  const listBoxRef = React.useRef<HTMLUListElement>(null);
  const popoverRef = React.useRef<HTMLElement>(null);
  const { inputProps, listBoxProps } = useComboBox(
    { ...props, inputRef, listBoxRef, popoverRef },
    state,
  );

  return (
    <div
      ref={groupRef}
      data-slot="combobox"
      className={cn(
        "relative flex items-center rounded-xl border border-input bg-background transition-[border-color,box-shadow] duration-150 ease-out focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/20",
        className,
      )}
    >
      <SearchIcon
        aria-hidden="true"
        className="pointer-events-none absolute left-3 size-4 text-muted-foreground"
      />
      <input
        {...mergeProps(inputProps, {
          // A click on a field that already holds a query shows its suggestions again.
          onClick: () => {
            if (!state.isOpen && state.inputValue !== "") state.open(null, "manual");
          },
        })}
        ref={inputRef}
        placeholder={placeholder}
        spellCheck={false}
        data-1p-ignore=""
        className="h-11 w-full min-w-0 rounded-xl bg-transparent pr-11 pl-9 text-base outline-none placeholder:text-muted-foreground md:text-sm"
      />
      {state.inputValue !== "" && (
        <Button
          aria-label="Clear search"
          preventFocusOnPress
          onPress={() => {
            state.setInputValue("");
            inputRef.current?.focus();
          }}
          className="absolute right-2 grid size-7 place-items-center rounded-md text-muted-foreground outline-none transition-[color,background-color] duration-150 ease-out after:absolute after:-inset-2 hover:bg-muted hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          <XIcon aria-hidden="true" className="size-4" />
        </Button>
      )}
      <Popover
        ref={popoverRef}
        triggerRef={groupRef}
        isOpen={state.isOpen}
        onOpenChange={(open) => {
          if (!open) state.close();
        }}
        isNonModal
        placement="bottom start"
        className="w-(--trigger-width) p-1"
      >
        {state.collection.size === 0 ? (
          <div className="px-3 py-6 text-center text-sm text-muted-foreground">{emptyState}</div>
        ) : (
          <ListBox {...listBoxProps} listBoxRef={listBoxRef} state={state} />
        )}
        {footer}
      </Popover>
    </div>
  );
}

function ListBox<T>({
  state,
  listBoxRef,
  ...props
}: AriaListBoxOptions<T> & {
  state: ComboBoxState<T>;
  listBoxRef: React.RefObject<HTMLUListElement | null>;
}) {
  const { listBoxProps } = useListBox(props, state, listBoxRef);
  return (
    <ul
      {...listBoxProps}
      ref={listBoxRef}
      className="max-h-[min(60dvh,28rem)] overflow-y-auto overscroll-contain outline-none"
    >
      {[...state.collection].map((node) =>
        node.type === "section" ? (
          <ListBoxSection key={node.key} node={node} state={state} />
        ) : (
          <Option key={node.key} node={node} state={state} />
        ),
      )}
    </ul>
  );
}

function ListBoxSection<T>({ node, state }: { node: Node<T>; state: ComboBoxState<T> }) {
  const { itemProps, headingProps, groupProps } = useListBoxSection({
    heading: node.rendered,
    "aria-label": node["aria-label"] ?? node.textValue,
  });
  return (
    <li {...itemProps} className="not-first:mt-1 not-first:border-t not-first:pt-1">
      {node.rendered && (
        <span
          {...headingProps}
          className="flex items-center justify-between px-2 pt-1.5 pb-1 text-xs font-medium text-muted-foreground"
        >
          {node.rendered}
        </span>
      )}
      <ul {...groupProps}>
        {[...(state.collection.getChildren?.(node.key) ?? node.childNodes)].map((child) => (
          <Option key={child.key} node={child} state={state} />
        ))}
      </ul>
    </li>
  );
}

function Option<T>({ node, state }: { node: Node<T>; state: ComboBoxState<T> }) {
  const ref = React.useRef<HTMLLIElement>(null);
  const { optionProps, isFocused, isDisabled } = useOption({ key: node.key }, state, ref);
  return (
    <li
      {...optionProps}
      ref={ref}
      data-focused={isFocused || undefined}
      data-disabled={isDisabled || undefined}
      className="flex cursor-default items-center gap-3 rounded-lg px-2 py-2 outline-none select-none data-disabled:opacity-50 data-focused:bg-accent data-focused:text-accent-foreground pointer-coarse:min-h-11"
    >
      {node.rendered}
    </li>
  );
}

export { ComboBox, Item as ComboBoxItem, Section as ComboBoxSection };
