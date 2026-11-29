import { useEffect, useRef, useState } from "react";
import type * as React from "react";
import { buttonVariants } from "@/components/ui/button-variants";
import type { ReleaseKeyBox } from "./api";
import { Modal } from "./modal";
import { BigCode, clock, CodeField, Submit, submittedCode, useSecondsLeft } from "./parts";

const title = "pr-10 font-heading text-xl font-semibold";
const description = "mt-2 text-sm leading-relaxed text-muted-foreground";

function Confirm({
  unitLabel,
  release,
  onReleased,
}: {
  unitLabel: string;
  release: ReleaseKeyBox;
  onReleased: (code: string, deadline: number) => void;
}) {
  const field = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();
  const mounted = useRef(true);
  useEffect(
    () => () => {
      mounted.current = false;
    },
    [],
  );

  useEffect(() => {
    // A dialog asks for the code on purpose, so the field takes focus, except on touch, where
    // that would cover the dialog with the keyboard before it was read.
    if (!window.matchMedia("(pointer: coarse)").matches) field.current?.focus();
  }, []);

  async function submit(event: React.SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const code = submittedCode(form);
    if (!code) {
      setError("Enter the 6 digits from your app.");
      return;
    }
    setPending(true);
    setError(undefined);
    const result = await release(code);
    // The dialog was closed while the request ran. The answer is dropped: a code must not sit
    // in memory, or appear in a later opening that never asked for it.
    if (!mounted.current) return;
    if (
      result !== "invalid" &&
      result !== "signed_out" &&
      result !== "unavailable" &&
      result !== "failed"
    ) {
      return onReleased(result.keyBoxCode, Date.now() + result.expiresInSeconds * 1000);
    }
    setPending(false);
    form.reset();
    field.current?.focus();
    setError(
      result === "invalid"
        ? "That code didn't work. A code you already used is refused: wait for a new one."
        : result === "signed_out"
          ? "You are signed out. Sign in again to open the key box."
          : result === "unavailable"
            ? "This key box can't be opened from this job. Ask operations to check the assignment."
            : "We couldn't reach the server. Check your connection and try again.",
    );
  }

  return (
    <form method="post" noValidate onSubmit={submit} className="grid gap-5">
      <div>
        <h2 className={title}>Confirm it's you</h2>
        <p className={description}>
          Enter a new code from your authenticator app to see the key box code for {unitLabel}.
        </p>
      </div>
      <CodeField ref={field} label="Authenticator code" error={error} />
      <Submit pending={pending} pendingLabel="Checking…">
        Show key box code
      </Submit>
    </form>
  );
}

function Released({
  unitLabel,
  code,
  deadline,
  onExpire,
  onHide,
}: {
  unitLabel: string;
  code: string;
  deadline: number;
  onExpire: () => void;
  onHide: () => void;
}) {
  const seconds = useSecondsLeft(deadline);
  const total = useRef(seconds);
  const region = useRef<HTMLDivElement>(null);

  useEffect(() => {
    // The code field that had focus is gone; land on the code so a screen reader reads it.
    region.current?.focus();
  }, []);
  useEffect(() => {
    if (seconds === 0) onExpire();
  }, [seconds, onExpire]);

  return (
    <div className="grid gap-6">
      <div>
        <h2 className={title}>Key box, {unitLabel}</h2>
        <p className={description}>
          Don't write it down or share it. Ask again if you need it later.
        </p>
      </div>
      {/* Nothing sensitive stays in the document once the time is up, even while the dialog fades. */}
      {seconds > 0 && (
        <div
          ref={region}
          tabIndex={-1}
          className="grid gap-4 rounded-xl bg-muted px-4 py-7 outline-none"
        >
          <BigCode label={`Key box code for ${unitLabel}`} code={code} />
          <div className="mx-auto grid w-full max-w-56 gap-2 text-center">
            <meter
              aria-hidden="true"
              className="h-1.5 w-full"
              min={0}
              max={total.current}
              value={seconds}
            />
            {/* role="timer" is not announced on every tick. */}
            <p role="timer" className="text-sm text-muted-foreground tabular-nums">
              Hides in {clock(seconds)}
            </p>
          </div>
        </div>
      )}
      <button
        type="button"
        className={buttonVariants({ variant: "outline", size: "lg", className: "h-11! w-full" })}
        onClick={onHide}
      >
        Hide now
      </button>
    </div>
  );
}

/**
 * The technician's step-up for a key box: a button that opens a dialog, asks for a fresh
 * authenticator code and then shows the key-box code for the time the server allows (60 s).
 * At zero, or when the dialog is closed, the code leaves the page and focus returns to the button.
 */
export function KeyBoxStepUp({
  unitLabel,
  release,
}: {
  unitLabel: string;
  release: ReleaseKeyBox;
}) {
  const [shown, setShown] = useState<{ code: string; deadline: number }>();
  const [expired, setExpired] = useState(false);

  return (
    <div className="grid justify-items-start gap-2">
      <Modal
        trigger="Show key box code"
        label={shown ? `Key box, ${unitLabel}` : "Confirm it's you"}
        onOpenChange={(open) => {
          // Forget the code on every open and close, so it is never kept longer than it is shown.
          setShown(undefined);
          if (open) setExpired(false);
        }}
      >
        {(close) => (
          <div className="p-6 sm:p-8">
            {shown ? (
              <Released
                unitLabel={unitLabel}
                code={shown.code}
                deadline={shown.deadline}
                onHide={close}
                onExpire={() => {
                  close();
                  setExpired(true);
                }}
              />
            ) : (
              <Confirm
                unitLabel={unitLabel}
                release={release}
                onReleased={(code, deadline) => setShown({ code, deadline })}
              />
            )}
          </div>
        )}
      </Modal>
      <p role="status" className="text-sm text-muted-foreground">
        {expired ? "The code is hidden again. Ask for it again if you still need it." : ""}
      </p>
    </div>
  );
}
