import type * as React from "react";
import { cn } from "cn";
import {
  Dialog,
  PreviewTrigger,
  type PopoverProps,
  type PreviewTriggerProps,
} from "react-aria-components";
import { Popover } from "./popover";

/**
 * A card that opens on hover, on keyboard focus (after the delay, so tabbing past does not open it; Tab then moves
 * into the card) and on long press. Children are the trigger, a focusable React Aria element such as a Button or
 * Link, followed by `HoverCardContent`. Moving between triggers while one card is open skips the delay and the motion.
 */
function HoverCard({ delay = 500, closeDelay = 150, ...props }: PreviewTriggerProps) {
  return <PreviewTrigger delay={delay} closeDelay={closeDelay} {...props} />;
}

function HoverCardContent({
  className,
  children,
  "aria-label": ariaLabel,
  placement = "top",
  ...props
}: Omit<PopoverProps, "children" | "className"> & {
  className?: string | undefined;
  children: React.ReactNode;
  "aria-label": string;
}) {
  return (
    <Popover
      data-slot="hover-card"
      placement={placement}
      offset={8}
      className={cn("w-64 p-3", className)}
      {...props}
    >
      <Dialog aria-label={ariaLabel} className="flex flex-col gap-3 outline-none">
        {children}
      </Dialog>
    </Popover>
  );
}

export { HoverCard, HoverCardContent };
