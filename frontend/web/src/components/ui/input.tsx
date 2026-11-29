import * as React from "react";
import { cn } from "cn";
import { composeRenderProps, Input as InputPrimitive } from "react-aria-components";

function Input({ className, type, ...props }: React.ComponentProps<typeof InputPrimitive>) {
  return (
    <InputPrimitive
      type={type}
      data-slot="input"
      className={composeRenderProps(className, (renderClassName) =>
        cn(
          "h-10 w-full pointer-coarse:min-h-11 min-w-0 rounded-lg border border-transparent bg-muted px-3 py-1 text-base transition-[box-shadow,background-color] duration-150 ease-out outline-none hover:bg-secondary file:inline-flex file:h-6 file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-foreground placeholder:text-muted-foreground focus-visible:bg-background focus-visible:ring-2 focus-visible:ring-foreground disabled:pointer-events-none disabled:cursor-not-allowed disabled:bg-input/50 disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20",
          renderClassName,
        ),
      )}
      {...props}
    />
  );
}

export { Input };
