import { useEffect, useId, useRef, useState } from "react";
import type * as React from "react";
import { buttonVariants } from "@/components/ui/button-variants";
import { inputClassName } from "@/components/ui/input-variants";

// Native inputs and buttons with the shared class tokens, not the React Aria components: the
// sign-in dialog sits on the landing page, which does not load React Aria, and the route budget
// has no room for it.

/**
 * Moves focus when a step appears. With a fine pointer the first field takes it, so typing can
 * start at once. On touch that would open the keyboard unasked, so the heading takes it instead
 * and a screen reader announces the new step.
 */
export function useStepFocus() {
  const heading = useRef<HTMLHeadingElement>(null);
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const touch = window.matchMedia("(pointer: coarse)").matches;
    (touch ? heading.current : (field.current ?? heading.current))?.focus();
  }, []);
  return { heading, field };
}

/** The title of a step. It can take focus, so a screen reader announces the new step. */
export function StepHeading({
  ref,
  children,
}: {
  ref?: React.Ref<HTMLHeadingElement>;
  children: React.ReactNode;
}) {
  return (
    <h1
      ref={ref}
      tabIndex={-1}
      className="font-heading text-2xl font-semibold text-balance outline-none"
    >
      {children}
    </h1>
  );
}

export function Lead({ children }: { children: React.ReactNode }) {
  return <p className="text-sm leading-relaxed text-balance text-muted-foreground">{children}</p>;
}

export function StepHeader({ children }: { children: React.ReactNode }) {
  return <div className="flex flex-col items-center gap-2 text-center">{children}</div>;
}

const labelClass = "text-sm leading-none font-medium select-none";
// No class merging here (it would add 9 kB to the landing): `!` makes these sizes win over the
// shared input classes whatever the order in the stylesheet.
const fieldSize = {
  text: "h-11! px-3! text-base!",
  // The left padding equals the tracking, so the trailing letter-space does not pull the digits
  // off centre.
  code: "h-14! pl-[0.35em]! text-center text-2xl! font-medium tracking-[0.35em] tabular-nums",
} as const;

export function FieldError({ id, children }: { id: string; children: React.ReactNode }) {
  // Rendered only with a message, next to the field that caused it.
  return children ? (
    <p id={id} role="alert" className="text-sm text-destructive">
      {children}
    </p>
  ) : null;
}

export function TextField({
  label,
  error,
  size = "text",
  ...props
}: Omit<React.ComponentProps<"input">, "id" | "size" | "className"> & {
  label: string;
  error?: string | undefined;
  size?: keyof typeof fieldSize;
}) {
  const id = useId();
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={id} className={labelClass}>
        {label}
      </label>
      <input
        id={id}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        className={`${inputClassName} ${fieldSize[size]}`}
        {...props}
      />
      <FieldError id={`${id}-error`}>{error}</FieldError>
    </div>
  );
}

/**
 * One input for a 6-digit code. A single field keeps paste, SMS autofill and password managers
 * working; the digits are spaced with tracking instead of six boxes.
 */
export function CodeField({
  label,
  error,
  ref,
}: {
  label: string;
  error?: string | undefined;
  ref?: React.Ref<HTMLInputElement>;
}) {
  return (
    <TextField
      ref={ref}
      label={label}
      error={error}
      name="code"
      inputMode="numeric"
      autoComplete="one-time-code"
      pattern="\d{6}"
      required
      enterKeyHint="done"
      spellCheck={false}
      autoCorrect="off"
      size="code"
      onInput={(event) => {
        // No maxLength: it would cut a pasted "123 456" before the space is removed.
        event.currentTarget.value = event.currentTarget.value.replace(/\D/g, "").slice(0, 6);
      }}
    />
  );
}

/** Six digits from a submitted code form, or null when the field holds anything else. */
export function submittedCode(form: HTMLFormElement) {
  const value = new FormData(form).get("code");
  return value instanceof File || !value || !/^\d{6}$/.test(value) ? null : value;
}

export function Submit({
  pending,
  pendingLabel,
  children,
}: {
  pending: boolean;
  pendingLabel: string;
  children: React.ReactNode;
}) {
  // Disabled while the request runs, so a second Enter or tap cannot send it twice.
  return (
    <button
      type="submit"
      disabled={pending}
      className={buttonVariants({ size: "lg", className: "h-11! w-full" })}
    >
      {pending ? pendingLabel : children}
    </button>
  );
}

export function TextButton(props: Omit<React.ComponentProps<"button">, "className">) {
  return (
    <button
      type="button"
      className="min-h-11 rounded-sm text-sm font-medium tabular-nums underline decoration-foreground/30 underline-offset-4 outline-none hover:decoration-foreground focus-visible:ring-3 focus-visible:ring-ring disabled:text-muted-foreground disabled:no-underline"
      {...props}
    />
  );
}

function secondsUntil(deadline: number) {
  return Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
}

/** Whole seconds until `deadline` (epoch ms), counted on the wall clock so a sleeping tab cannot stretch it. */
export function useSecondsLeft(deadline: number) {
  const [seconds, setSeconds] = useState(() => secondsUntil(deadline));
  useEffect(() => {
    const tick = () => setSeconds(secondsUntil(deadline));
    tick();
    const timer = setInterval(tick, 250);
    // Background tabs throttle timers; catch up the moment the tab is shown again.
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [deadline]);
  return seconds;
}

export function clock(seconds: number) {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

/** A released code in large tabular digits. Screen readers get the digits one by one. */
export function BigCode({ label, code }: { label: string; code: string }) {
  return (
    <p className="text-center">
      <span className="sr-only">
        {label}: {code.split("").join(" ")}
      </span>
      <span
        aria-hidden="true"
        className="block pl-[0.18em] text-6xl font-semibold tracking-[0.18em] tabular-nums select-all"
      >
        {code}
      </span>
    </p>
  );
}
