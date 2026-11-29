import * as React from "react";
import { cn } from "cn";
import { CheckIcon } from "lucide-react";
import { type AriaMenuProps, useButton, useMenu, useMenuItem, useMenuTrigger } from "react-aria";
import { Item, type Node, type TreeState, useMenuTriggerState, useTreeState } from "react-stately";
import { Popover } from "./popover";

// Hooks rather than the React Aria Components Menu, for the same reason as combobox.tsx: their collections need a
// renderer that supports a document of its own, and Redact does not.

interface MenuButtonProps<T> extends Omit<AriaMenuProps<T>, "onClose" | "autoFocus"> {
  /** What the trigger shows. */
  trigger: React.ReactNode;
  triggerClassName?: string;
  /** Under the menu, inside the popover; for example a reset button that closes the menu with `close`. */
  footer?: (close: () => void) => React.ReactNode;
  className?: string;
}

/**
 * A button that opens a menu. With `selectionMode="multiple"` the items are checkboxes and the menu stays open while
 * they are toggled. The trigger carries `data-open` while its menu is open.
 */
function MenuButton<T extends object>({
  trigger,
  triggerClassName,
  footer,
  className,
  ...props
}: MenuButtonProps<T>) {
  const state = useMenuTriggerState({});
  const triggerRef = React.useRef<HTMLButtonElement>(null);
  const { menuTriggerProps, menuProps } = useMenuTrigger<T>({}, state, triggerRef);
  const { buttonProps } = useButton(menuTriggerProps, triggerRef);
  return (
    <>
      <button
        {...buttonProps}
        ref={triggerRef}
        data-slot="menu-trigger"
        data-open={state.isOpen || undefined}
        className={triggerClassName}
      >
        {trigger}
      </button>
      <Popover
        triggerRef={triggerRef}
        isOpen={state.isOpen}
        onOpenChange={(open) => {
          if (!open) state.close();
        }}
        placement="bottom start"
        className={cn("flex min-w-52 flex-col gap-1 p-1", className)}
      >
        <MenuList
          {...props}
          {...menuProps}
          autoFocus={state.focusStrategy ?? true}
          onClose={() => state.close()}
        />
        {footer?.(() => state.close())}
      </Popover>
    </>
  );
}

function MenuList<T extends object>(props: AriaMenuProps<T>) {
  const state = useTreeState(props);
  const ref = React.useRef<HTMLDivElement>(null);
  const { menuProps } = useMenu(props, state, ref);
  return (
    <div
      {...menuProps}
      ref={ref}
      className="max-h-72 overflow-y-auto overscroll-contain outline-none"
    >
      {[...state.collection].map((node) => (
        <MenuItem key={node.key} node={node} state={state} />
      ))}
    </div>
  );
}

const MenuItemContext = React.createContext<{
  labelProps: React.HTMLAttributes<HTMLElement>;
  descriptionProps: React.HTMLAttributes<HTMLElement>;
}>({ labelProps: {}, descriptionProps: {} });

function MenuItem<T>({ node, state }: { node: Node<T>; state: TreeState<T> }) {
  const ref = React.useRef<HTMLDivElement>(null);
  const multiple = state.selectionManager.selectionMode === "multiple";
  const { menuItemProps, labelProps, descriptionProps, isFocused, isSelected, isDisabled } =
    useMenuItem({ key: node.key, shouldCloseOnSelect: !multiple }, state, ref);
  return (
    <div
      {...menuItemProps}
      ref={ref}
      data-focused={isFocused || undefined}
      data-disabled={isDisabled || undefined}
      className="flex cursor-default items-center gap-2 rounded-lg px-2 py-1.5 outline-none select-none data-disabled:opacity-50 data-focused:bg-accent data-focused:text-accent-foreground pointer-coarse:min-h-11"
    >
      {multiple && (
        <span
          aria-hidden="true"
          data-selected={isSelected || undefined}
          className="grid size-4 shrink-0 place-items-center rounded-[5px] border border-input text-foreground transition-[background-color,border-color] duration-150 ease-out data-selected:border-lime data-selected:bg-lime motion-reduce:transition-none"
        >
          {isSelected && <CheckIcon className="size-3" strokeWidth={3} />}
        </span>
      )}
      <MenuItemContext value={{ labelProps, descriptionProps }}>{node.rendered}</MenuItemContext>
    </div>
  );
}

function MenuItemLabel({ className, ...props }: React.ComponentProps<"span">) {
  const { labelProps } = React.use(MenuItemContext);
  return <span {...labelProps} className={cn("min-w-0 flex-1 truncate", className)} {...props} />;
}

function MenuItemDescription({ className, ...props }: React.ComponentProps<"span">) {
  const { descriptionProps } = React.use(MenuItemContext);
  return (
    <span
      {...descriptionProps}
      className={cn("font-mono text-xs text-muted-foreground tabular-nums", className)}
      {...props}
    />
  );
}

export { Item as MenuItem, MenuButton, MenuItemDescription, MenuItemLabel };
