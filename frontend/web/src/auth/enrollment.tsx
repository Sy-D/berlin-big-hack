import { useEffect, useRef, useState } from "react";
import type * as React from "react";
import { encode } from "uqr";
import { buttonVariants } from "@/components/ui/button-variants";
import type { StaffAuth } from "./api";
import {
  CodeField,
  Lead,
  StepHeader,
  StepHeading,
  Submit,
  submittedCode,
  useStepFocus,
} from "./parts";

/**
 * The otpauth URI as an inline SVG, always black on white: scanners need that in any theme. The CSP
 * allows neither data: images nor style attributes, so the modules are one path in the document.
 */
function QrCode({ value }: { value: string }) {
  const { data, size } = encode(value, { border: 2 });
  const path = data
    .flatMap((row, y) => row.map((dark, x) => (dark ? `M${x} ${y}h1v1h-1z` : "")))
    .join("");
  return (
    <svg
      role="img"
      aria-label="QR code for your authenticator app"
      viewBox={`0 0 ${size} ${size}`}
      className="size-44 rounded-lg bg-white ring-1 ring-foreground/10 [shape-rendering:crispEdges]"
    >
      <path d={path} fill="black" />
    </svg>
  );
}

function BackupCodes({ codes, onDone }: { codes: string[]; onDone: () => void }) {
  const focus = useStepFocus();
  const [copied, setCopied] = useState(false);
  return (
    <div className="grid gap-5">
      <StepHeader>
        <StepHeading ref={focus.heading}>Save your backup codes</StepHeading>
        <Lead>
          Each code signs you in once if you lose your phone. Keep them somewhere safe: they are not
          shown again.
        </Lead>
      </StepHeader>
      <ul
        aria-label="Backup codes"
        className="grid grid-cols-2 gap-x-6 gap-y-2 rounded-xl bg-muted p-4 font-mono text-sm"
      >
        {codes.map((code) => (
          <li key={code} className="select-all">
            {code}
          </li>
        ))}
      </ul>
      <div className="grid gap-2">
        <button
          type="button"
          className={buttonVariants({ variant: "outline", size: "lg", className: "h-11! w-full" })}
          onClick={async () => {
            await navigator.clipboard.writeText(codes.join("\n"));
            setCopied(true);
          }}
        >
          {copied ? "Copied" : "Copy codes"}
        </button>
        <button
          type="button"
          className={buttonVariants({ size: "lg", className: "h-11! w-full" })}
          onClick={onDone}
        >
          I saved them, continue
        </button>
      </div>
      <p role="status" className="sr-only">
        {copied ? "Backup codes copied." : ""}
      </p>
    </div>
  );
}

/** First sign-in of an account without an authenticator: scan, confirm one code, save the backup codes. */
export default function Enrollment({
  auth,
  onDone,
  onExpired,
}: {
  auth: StaffAuth;
  onDone: () => void;
  onExpired: () => void;
}) {
  const focus = useStepFocus();
  const [uri, setUri] = useState<string>();
  const [backupCodes, setBackupCodes] = useState<string[]>();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();
  const [attempt, setAttempt] = useState(0);

  // The newest callback without making it a dependency: a parent re-render must not stage a second
  // secret, because that would silently replace the one already on screen.
  const expired = useRef(onExpired);
  useEffect(() => {
    expired.current = onExpired;
  });

  useEffect(() => {
    let current = true;
    void auth.stageSetup().then((staged) => {
      if (!current) return;
      if (staged === "signed_out") expired.current();
      else if (staged === "failed") setError("We couldn't start the setup.");
      else setUri(staged.totpURI);
    });
    return () => {
      current = false;
    };
    // `attempt` restarts the request from the retry button.
  }, [auth, attempt]);

  if (backupCodes) return <BackupCodes codes={backupCodes} onDone={onDone} />;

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
    const result = await auth.confirmSetup(code);
    if (result === "signed_out") return onExpired();
    setPending(false);
    if (result === "invalid" || result === "failed") {
      form.reset();
      focus.field.current?.focus();
      setError(
        result === "invalid"
          ? "That code didn't work. Wait for your app to show a new one, then try again."
          : "We couldn't reach the server. Check your connection and try again.",
      );
      return;
    }
    setBackupCodes(result.backupCodes);
  }

  const secret = uri && new URL(uri).searchParams.get("secret");
  return (
    <form method="post" noValidate onSubmit={submit} className="grid gap-5">
      <StepHeader>
        <StepHeading ref={focus.heading}>Set up your authenticator</StepHeading>
        <Lead>You need a 6-digit code to sign in to Spare Key.</Lead>
      </StepHeader>
      <ol className="grid gap-5">
        <li className="grid gap-3">
          <p className="text-sm font-medium">1. Scan this code with your authenticator app</p>
          <div className="flex justify-center">
            {uri ? (
              <QrCode value={uri} />
            ) : (
              <div className="size-44 rounded-lg bg-muted" aria-hidden="true" />
            )}
          </div>
          {secret && (
            <details className="text-sm">
              <summary className="cursor-pointer py-1 text-muted-foreground underline decoration-foreground/30 underline-offset-4">
                Can&apos;t scan? Enter the key by hand
              </summary>
              <p className="mt-1 rounded-lg bg-muted p-3 font-mono text-[0.8125rem] break-all select-all">
                {secret}
              </p>
            </details>
          )}
        </li>
        <li className="grid gap-3">
          <p className="text-sm font-medium">2. Enter the code the app shows</p>
          <CodeField ref={focus.field} label="Authenticator code" error={error} />
        </li>
      </ol>
      {uri ? (
        <Submit pending={pending} pendingLabel="Checking…">
          Turn on
        </Submit>
      ) : (
        error && (
          <button
            type="button"
            className={buttonVariants({
              variant: "outline",
              size: "lg",
              className: "h-11! w-full",
            })}
            onClick={() => {
              setError(undefined);
              setAttempt(attempt + 1);
            }}
          >
            Try again
          </button>
        )
      )}
    </form>
  );
}
