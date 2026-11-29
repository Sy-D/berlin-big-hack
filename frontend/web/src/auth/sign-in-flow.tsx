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
  onNext: (step: Step) => void;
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
    if (result === "mfa_pending") return onNext("code");
    if (result === "enroll_required") return onNext("enroll");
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
  onDone,
  onRestart,
}: {
  auth: StaffAuth;
  onDone: () => void;
  onRestart: (notice?: string) => void;
}) {
  const focus = useStepFocus();
  const [method, setMethod] = useState<"totp" | "backup">("totp");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();

  async function submit(event: React.SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const backup = new FormData(form).get("backup");
    const code = method === "totp" ? submittedCode(form) : backup instanceof File ? null : backup;
    if (!code?.trim()) {
      setError(
        method === "totp" ? "Enter the 6 digits from your app." : "Enter one of your backup codes.",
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
        : method === "totp"
          ? "That code didn't work. Wait for your app to show a new one, then try again."
          : "That backup code didn't work. Each code works once.",
    );
  }

  return (
    <form method="post" noValidate onSubmit={submit} className="grid gap-5">
      <StepHeader>
        <StepHeading ref={focus.heading}>
          {method === "totp" ? "Enter your code" : "Use a backup code"}
        </StepHeading>
        <Lead>
          {method === "totp"
            ? "Open your authenticator app and enter the 6-digit code for Spare Key."
            : "Enter one of the backup codes you saved when you set up your authenticator."}
        </Lead>
      </StepHeader>
      {method === "totp" ? (
        <CodeField ref={focus.field} label="Authenticator code" error={error} />
      ) : (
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
      )}
      <Submit pending={pending} pendingLabel="Checking…">
        Verify
      </Submit>
      <div className="-mt-2 flex flex-wrap justify-between gap-x-6">
        <TextButton
          onClick={() => {
            setMethod(method === "totp" ? "backup" : "totp");
            setError(undefined);
          }}
        >
          {method === "totp" ? "Use a backup code" : "Use your authenticator app"}
        </TextButton>
        <TextButton
          onClick={() => {
            // Drops the half-open session so the password step starts clean.
            void auth.logout();
            onRestart();
          }}
        >
          Start over
        </TextButton>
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
 * Password, then the authenticator code. An account without an authenticator sets one up first.
 * `session` is the state found on arrival, so a reload in the middle resumes at the right step.
 */
export function SignInFlow({
  auth,
  session,
  onDone,
}: {
  auth: StaffAuth;
  session: SessionState;
  onDone: () => void;
}) {
  const [step, setStep] = useState(() => stepFor(session));
  const [notice, setNotice] = useState<string>();
  const restart = (reason?: string) => {
    setNotice(reason);
    setStep("credentials");
  };

  if (step === "code") return <Code auth={auth} onDone={onDone} onRestart={restart} />;
  if (step === "enroll") {
    return (
      <Suspense fallback={<p className="text-muted-foreground">Loading…</p>}>
        <Enrollment auth={auth} onDone={onDone} onExpired={() => restart(timedOut)} />
      </Suspense>
    );
  }
  return <Credentials auth={auth} notice={notice} onNext={setStep} />;
}
