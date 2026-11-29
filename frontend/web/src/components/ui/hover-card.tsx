import { cn } from "cn";
import {
  Popover as PopoverPrimitive,
  PreviewTrigger,
  type PopoverProps,
  type PreviewTriggerProps,
} from "react-aria-components";

// shadcn's HoverCard on React Aria: PreviewTrigger opens a non-modal popover on hover, on keyboard focus and on a
// long press. The first child is the trigger (a React Aria Button or Link), the second is HoverCardContent.

function HoverCard({ delay = 300, closeDelay = 150, ...props }: PreviewTriggerProps) {
  return <PreviewTrigger delay={delay} closeDelay={closeDelay} {...props} />;
}

function HoverCardContent({
  className,
  placement = "top",
  offset = 8,
  ...props
}: Omit<PopoverProps, "className"> & { className?: string | undefined }) {
  return (
    <PopoverPrimitive
      data-slot="hover-card-content"
      placement={placement}
      offset={offset}
      className={cn(
        "z-50 w-64 rounded-lg bg-popover p-3 text-sm text-popover-foreground shadow-md ring-1 ring-foreground/10 outline-hidden duration-100 data-entering:animate-in data-entering:fade-in-0 data-entering:zoom-in-95 data-exiting:animate-out data-exiting:fade-out-0 data-exiting:zoom-out-95 motion-reduce:data-entering:animate-none motion-reduce:data-exiting:animate-none",
        className,
      )}
      {...props}
    />
  );
}

export { HoverCard, HoverCardContent };
