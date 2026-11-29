import type * as React from "react";
import { cn } from "cn";
import {
  composeRenderProps,
  Popover as PopoverPrimitive,
  type PopoverProps,
} from "react-aria-components";

/**
 * The floating surface under menus, the search results and hover cards. It grows from its trigger: 180 ms from
 * opacity 0, scale 0.97 and a 4px blur on an ease-out curve, and leaves in 100 ms. No motion under reduced motion.
 */
export const popoverSurface =
  "origin-(--trigger-anchor-point) rounded-xl bg-popover/90 text-sm text-popover-foreground shadow-[0_12px_32px_rgb(0_0_0/0.14)] outline-none backdrop-blur-[14px] backdrop-saturate-150 ease-[cubic-bezier(0.23,1,0.32,1)] data-entering:animate-in data-entering:duration-180 data-entering:fade-in-0 data-entering:zoom-in-97 data-entering:blur-in-4 data-exiting:animate-out data-exiting:duration-100 data-exiting:ease-in data-exiting:fade-out-0 data-exiting:zoom-out-98 motion-reduce:data-entering:animate-none motion-reduce:data-exiting:animate-none";

function Popover({
  className,
  offset = 6,
  ...props
}: PopoverProps & React.RefAttributes<HTMLElement>) {
  return (
    <PopoverPrimitive
      data-slot="popover"
      offset={offset}
      className={composeRenderProps(className, (renderClassName) =>
        cn(popoverSurface, renderClassName),
      )}
      {...props}
    />
  );
}

export { Popover };
