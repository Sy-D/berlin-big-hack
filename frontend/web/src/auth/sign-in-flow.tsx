import { lazy, Suspense, useState } from "react";
import type * as React from "react";
import type { SessionState, StaffAuth } from "./api";
import {
  CodeField,
  Lead,
  StepHeader,
  StepHeading,
  Submit,
  submittedCode,
  TextButton,
  TextField,
  useStepFocus,
} from "./parts";

// Enrollment brings the QR encoder; only an account without an authenticator needs it.
const Enrollment = lazy(() => import("./enrollment"));

type Step = "credentials" | "code" | "enroll";

const unreachable = "We couldn't reach the server. Check your connection and try again.";
const timedOut = "Your sign-in timed out. Enter your password again.";

function Credentials({
  auth,
  notice,
  onNext,
}: {
  auth: StaffAuth;
  notice: string | undefined;
  onNext: (step: Step, methods?: string[]) => void;
}) {
  const focus = useStepFocus();
  const [pending, setPending] = useState(false);
  const [errors, setErrors] = useState<{ email?: string; password?: string }>({});

  async function submit(event: React.SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const email = data.get("email");
    const password = data.get("password");
    if (email instanceof File || password instanceof File) return;
    // Checked on submit, not while typing: nobody is told off for an unfinished address.
    if (!email?.trim() || form.querySelector("[name=email]:invalid")) {
      setErrors({ email: "Enter your work email address." });
      return;
    }
    if (!password) {
      setErrors({ password: "Enter your password." });
      return;
    }
    setPending(true);
    setErrors({});
    const result = await auth.login(email.trim(), password);
    if (result === "enroll_required") return onNext("enroll");
    if (result !== "invalid" && result !== "limited" && result !== "failed") {
      return onNext("code", result.methods);
    }
    setPending(false);
    setErrors({
      password:
        result === "invalid"
          ? "That email and password don't match. Check both and try again."
          : result === "limited"
            ? "Too many attempts. Wait five minutes, then try again."
            : unreachable,
    });
  }

  return (
    // method="post": if this form is ever submitted without the script (before it loads, or after
    // it fails), the browser must send the fields in a request body and never in the URL.
    <form method="post" noValidate onSubmit={submit} className="grid gap-5">
      <StepHeader>
        <StepHeading ref={focus.heading}>Log in</StepHeading>
        <Lead>{notice ?? "Use your Spare Key staff account."}</Lead>
      </StepHeader>
      <TextField
        ref={focus.field}
        label="Email"
        name="email"
        type="email"
        autoComplete="username"
        autoCapitalize="none"
        spellCheck={false}
        required
        error={errors.email}
      />
      <TextField
        label="Password"
        name="password"
        type="password"
        autoComplete="current-password"
        required
        error={errors.password}
      />
      <Submit pending={pending} pendingLabel="Signing in…">
        Continue
      </Submit>
    </form>
  );
}

function Code({
  auth,
  methods,
  onDone,
  onRestart,
}: {
  auth: StaffAuth;
  methods: readonly string[];
  onDone: () => void;
  onRestart: (notice?: string) => void;
}) {
  const focus = useStepFocus();
  const hasWhatsapp = methods.includes("whatsapp");
  const hasTotp = methods.length === 0 || methods.includes("totp");
  const [method, setMethod] = useState<"whatsapp" | "totp" | "backup">(
    hasWhatsapp ? "whatsapp" : "totp",
  );
  const [sentTo, setSentTo] = useState<string>();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();

  async function sendWhatsapp(event: React.SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError(undefined);
    const result = await auth.startWhatsapp();
    setPending(false);
    if (result === "signed_out") return onRestart(timedOut);
    if (result === "limited") {
      setError("Too many code requests. Wait a while, then try again.");
      return;
    }
    if (result === "failed") {
      setError(unreachable);
      return;
    }
    setSentTo(result.to);
  }

  async function submit(event: React.SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const backup = new FormData(form).get("backup");
    const code =
      method === "backup" ? (backup instanceof File ? null : backup) : submittedCode(form);
    if (!code?.trim()) {
      setError(
        method === "whatsapp"
          ? "Enter the 6-digit code sent via WhatsApp."
          : method === "totp"
            ? "Enter the 6 digits from your app."
            : "Enter one of your backup codes.",
      );
      return;
    }
    setPending(true);
    setError(undefined);
    const result = await auth.verify(method, code.trim());
    if (result === "full") return onDone();
    if (result === "signed_out") return onRestart(timedOut);
    setPending(false);
    form.reset();
    focus.field.current?.focus();
    setError(
      result === "failed"
        ? unreachable
        : method === "whatsapp"
          ? "That code didn't work. Check your WhatsApp message and try again."
          : method === "totp"
            ? "That code didn't work. Wait for your app to show a new one, then try again."
            : "That backup code didn't work. Each code works once.",
    );
  }

  const startOver = (
    <TextButton
      onClick={() => {
        // Drops the half-open session so the password step starts clean.
        void auth.logout();
        onRestart();
      }}
    >
      Start over
    </TextButton>
  );

  if (method === "whatsapp" && !sentTo) {
    return (
      <form method="post" noValidate onSubmit={sendWhatsapp} className="grid gap-5">
        <StepHeader>
          <StepHeading ref={focus.heading}>Verify with WhatsApp</StepHeading>
          <Lead>We'll send a 6-digit verification code to your WhatsApp.</Lead>
        </StepHeader>
        {error ? (
          <p role="alert" className="text-center text-sm text-destructive">
            {error}
          </p>
        ) : null}
        <Submit pending={pending} pendingLabel="Sending…">
          Send code via WhatsApp
        </Submit>
        <div className="-mt-2 flex flex-wrap justify-between gap-x-6">
          {hasTotp ? (
            <TextButton
              onClick={() => {
                setMethod("totp");
                setError(undefined);
              }}
            >
              Use your authenticator app
            </TextButton>
          ) : null}
          {startOver}
        </div>
      </form>
    );
  }

  return (
    <form method="post" noValidate onSubmit={submit} className="grid gap-5">
      <StepHeader>
        <StepHeading ref={focus.heading}>
          {method === "backup" ? "Use a backup code" : "Enter your code"}
        </StepHeading>
        <Lead>
          {method === "whatsapp"
            ? `Code sent via WhatsApp to ${sentTo}`
            : method === "totp"
              ? "Open your authenticator app and enter the 6-digit code for Spare Key."
              : "Enter one of the backup codes you saved when you set up your authenticator."}
        </Lead>
      </StepHeader>
      {method === "backup" ? (
        <TextField
          ref={focus.field}
          label="Backup code"
          name="backup"
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          maxLength={64}
          required
          error={error}
        />
      ) : (
        <CodeField
          ref={focus.field}
          label={method === "whatsapp" ? "WhatsApp code" : "Authenticator code"}
          error={error}
        />
      )}
      <Submit pending={pending} pendingLabel="Checking…">
        Verify
      </Submit>
      <div className="-mt-2 flex flex-wrap justify-between gap-x-6">
        {method === "whatsapp" ? (
          hasTotp ? (
            <TextButton
              onClick={() => {
                setMethod("totp");
                setError(undefined);
              }}
            >
              Use your authenticator app
            </TextButton>
          ) : null
        ) : (
          <TextButton
            onClick={() => {
              setMethod(method === "totp" ? "backup" : "totp");
              setError(undefined);
            }}
          >
            {method === "totp" ? "Use a backup code" : "Use your authenticator app"}
          </TextButton>
        )}
        {startOver}
      </div>
    </form>
  );
}

function stepFor(session: SessionState): Step {
  return session === "mfa_pending"
    ? "code"
    : session === "enroll_required"
      ? "enroll"
      : "credentials";
}

/**
 * Password, then the second factor. An account without an authenticator sets one up first.
 * `session` is the state found on arrival, so a reload in the middle resumes at the right step.
 */
export function SignInFlow({
  auth,
  session,
  methods = [],
  onDone,
}: {
  auth: StaffAuth;
  session: SessionState;
  methods?: readonly string[];
  onDone: () => void;
}) {
  const [step, setStep] = useState(() => stepFor(session));
  const [availableMethods, setAvailableMethods] = useState<readonly string[]>(methods);
  const [notice, setNotice] = useState<string>();
  const restart = (reason?: string) => {
    setNotice(reason);
    setAvailableMethods([]);
    setStep("credentials");
  };

  if (step === "code") {
    return <Code auth={auth} methods={availableMethods} onDone={onDone} onRestart={restart} />;
  }
  if (step === "enroll") {
    return (
      <Suspense fallback={<p className="text-muted-foreground">Loading…</p>}>
        <Enrollment auth={auth} onDone={onDone} onExpired={() => restart(timedOut)} />
      </Suspense>
    );
  }
  return (
    <Credentials
      auth={auth}
      notice={notice}
      onNext={(next, nextMethods) => {
        if (nextMethods) setAvailableMethods(nextMethods);
        setStep(next);
      }}
    />
  );
}
