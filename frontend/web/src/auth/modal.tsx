import { useEffect, useRef, useState } from "react";
import type * as React from "react";
import { buttonVariants } from "@/components/ui/button-variants";

/**
 * A button and the modal dialog it opens, on the native <dialog>: the browser keeps focus inside
 * and closes on Escape. Used instead of the React Aria dialog because the landing page does not
 * load React Aria and the route budgets have no room for it.
 *
 * The content exists only while the dialog is open, so every opening starts from its first state
 * and nothing it held outlives the dialog.
 */
export function Modal({
  trigger,
  label,
  wide = false,
  defaultOpen = false,
  onOpenChange,
  children,
}: {
  trigger: string;
  /** The dialog's accessible name. */
  label: string;
  /** Room for the split sign-in layout on large screens. */
  wide?: boolean;
  /** Open the dialog immediately on mount (e.g. when redirected from a protected route). */
  defaultOpen?: boolean | undefined;
  onOpenChange?: ((open: boolean) => void) | undefined;
  children: (close: () => void) => React.ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const downOnBackdrop = useRef(false);
  const [open, setOpen] = useState(defaultOpen);
  const close = () => dialog.current?.close();

  useEffect(() => {
    if (defaultOpen && dialog.current && !dialog.current.open) {
      setOpen(true);
      dialog.current.showModal();
    }
  }, [defaultOpen]);

  return (
    <>
      <button
        ref={button}
        type="button"
        className={buttonVariants({ variant: "outline", size: "lg" })}
        onClick={() => {
          setOpen(true);
          onOpenChange?.(true);
          dialog.current?.showModal();
        }}
      >
        {trigger}
      </button>
      <dialog
        ref={dialog}
        aria-label={label}
        className={`m-auto max-h-[calc(100dvh-2rem)] w-full max-w-[calc(100%-2rem)] overflow-y-auto overscroll-contain rounded-(--radius-card) bg-background text-foreground backdrop:bg-black/15 backdrop:backdrop-blur-xs sm:max-w-md ${wide ? "lg:max-w-4xl" : ""}`}
        onClose={() => {
          setOpen(false);
          onOpenChange?.(false);
          // Explicit: Safari does not focus a button on click, so the browser's own return of
          // focus would have nowhere to go.
          button.current?.focus();
        }}
        onKeyDown={(event) => {
          // The browser closes the dialog on Escape. The key must not also reach a page-level
          // handler behind it, such as the landing's, which would end the chat as well.
          if (event.key === "Escape") event.stopPropagation();
        }}
        onPointerDown={(event) => {
          downOnBackdrop.current = event.target === event.currentTarget;
        }}
        onClick={(event) => {
          // A click on the backdrop lands on the dialog element itself. So does the click of a
          // drag that starts on text inside and ends outside, for example while selecting the
          // backup codes; only a press that also began on the backdrop closes.
          if (event.target === event.currentTarget && downOnBackdrop.current) close();
        }}
      >
        {open && (
          <div className="relative">
            {children(close)}
            <button
              type="button"
              aria-label="Close"
              className={buttonVariants({
                variant: "ghost",
                size: "icon-lg",
                className: "absolute top-2 right-2 bg-background/80",
              })}
              onClick={close}
            >
              {/* Inline: one icon is not worth an icon library on the landing. */}
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                aria-hidden="true"
              >
                <path d="M18 6 6 18M6 6l12 12" />
              </svg>
            </button>
          </div>
        )}
      </dialog>
    </>
  );
}
