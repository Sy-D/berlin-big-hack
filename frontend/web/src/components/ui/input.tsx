import * as React from "react";
import { cn } from "cn";
import { composeRenderProps, Input as InputPrimitive } from "react-aria-components";
import { inputClassName } from "./input-variants";

function Input({ className, type, ...props }: React.ComponentProps<typeof InputPrimitive>) {
  return (
    <InputPrimitive
      type={type}
      data-slot="input"
      className={composeRenderProps(className, (renderClassName) =>
        cn(inputClassName, renderClassName),
      )}
      {...props}
    />
  );
}

export { Input };
