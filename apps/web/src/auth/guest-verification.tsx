import { useEffect, useRef, useState } from "react";
import type * as React from "react";
import { Button } from "@/components/ui/button";
import type { Channel, GuestStepUp } from "./api";
import {
  BigCode,
  clock,
  CodeField,
  FieldError,
  Lead,
  StepHeader,
  StepHeading,
  Submit,
  submittedCode,
  TextButton,
  useSecondsLeft,
  useStepFocus,
} from "./parts";

const channelName = { sms: "SMS", whatsapp: "WhatsApp" } as const;
// The API refuses to cancel a code during its first 30 s, so a new one cannot be asked for sooner.
const resendAfterSeconds = 30;
const unreachable = "We couldn't reach the server. Check your connection and try again.";

interface Destination {
  phoneHint: string;
  channel: Channel;
}

function Choose({
  destination,
  notice,
  onSend,
}: {
  destination: Destination;
  notice: string | undefined;
  onSend: (channel: Channel) => Promise<string | undefined>;
}) {
  const focus = useStepFocus();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState(notice);

  async function submit(event: React.SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const channel = new FormData(event.currentTarget).get("channel");
    if (channel !== "sms" && channel !== "whatsapp") return;
    setPending(true);
    setError(undefined);
    const failed = await onSend(channel);
    if (failed) {
      setPending(false);
      setError(failed);
    }
  }

  return (
    <form method="post" noValidate onSubmit={submit} className="grid gap-5">
      <StepHeader>
        <StepHeading ref={focus.heading}>Confirm it's you</StepHeading>
        <Lead>
          We send a 6-digit code to the phone number on your booking, {destination.phoneHint}.
        </Lead>
      </StepHeader>
      <fieldset className="grid gap-2" aria-describedby={error ? "guest-channel-error" : undefined}>
        <legend className="mb-2 text-sm font-medium">How should we send it?</legend>
        {(["sms", "whatsapp"] as const).map((channel) => (
          // The whole row is the label, so there is no dead zone between the radio and its text.
          <label
            key={channel}
            className="flex min-h-12 cursor-pointer items-center gap-3 rounded-xl border border-input px-4 text-base font-medium transition-colors has-checked:border-primary has-checked:bg-muted has-focus-visible:ring-3 has-focus-visible:ring-ring"
          >
            <input
              type="radio"
              name="channel"
              value={channel}
              defaultChecked={channel === destination.channel}
              className="size-4 accent-primary outline-none"
            />
            {channelName[channel]}
          </label>
        ))}
      </fieldset>
      <FieldError id="guest-channel-error">{error}</FieldError>
      <Submit pending={pending} pendingLabel="Sending…">
        Send code
      </Submit>
    </form>
  );
}

function Enter({
  stepUp,
  destination,
  channel,
  challenge,
  status,
  onReleased,
  onResend,
  onCancel,
  onClosed,
}: {
  stepUp: GuestStepUp;
  destination: Destination;
  channel: Channel;
  challenge: { id: string; sentAt: number };
  // Held by the parent: a new code remounts this step.
  status: string;
  onReleased: (keyBoxCode: string) => void;
  onResend: () => Promise<string | undefined>;
  /** Cancels the code on the server. False when the server refused, so the code is still live. */
  onCancel: () => Promise<boolean>;
  /** The code is closed or expired: back to the channel choice with the reason. */
  onClosed: (notice: string) => void;
}) {
  const focus = useStepFocus();
  const wait = useSecondsLeft(challenge.sentAt + resendAfterSeconds * 1000);
  const [pending, setPending] = useState(false);
  const [resending, setResending] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [error, setError] = useState<string>();

  async function submit(event: React.SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const code = submittedCode(form);
    if (!code) {
      setError("Enter the 6 digits we sent you.");
      return;
    }
    setPending(true);
    setError(undefined);
    const result = await stepUp.check(challenge.id, code);
    if (result === "closed") return onClosed("That code is no longer valid. Send a new one.");
    setPending(false);
    if (result === "unavailable") {
      setError("There is no key box code for this booking. Message us and we will help.");
    } else if (result === "failed") {
      setError(unreachable);
    } else if ("keyBoxCode" in result) {
      return onReleased(result.keyBoxCode);
    } else {
      const left = result.attemptsLeft;
      setError(`That code isn't right. You have ${left} ${left === 1 ? "try" : "tries"} left.`);
    }
    form.reset();
    focus.field.current?.focus();
  }

  return (
    <form method="post" noValidate onSubmit={submit} className="grid gap-5">
      <StepHeader>
        <StepHeading ref={focus.heading}>Enter the code</StepHeading>
        <Lead>
          We sent it by {channelName[channel]} to {destination.phoneHint}. It is valid for 3
          minutes.
        </Lead>
      </StepHeader>
      <CodeField ref={focus.field} label="Code" error={error} />
      <Submit pending={pending} pendingLabel="Checking…">
        Verify
      </Submit>
      <div className="-mt-2 flex flex-wrap justify-between gap-x-6">
        <TextButton
          disabled={wait > 0 || resending}
          onClick={async () => {
            setResending(true);
            setError(undefined);
            const failed = await onResend();
            setResending(false);
            if (failed) setError(failed);
          }}
        >
          {wait > 0 ? `Send a new code in ${clock(wait)}` : "Send a new code"}
        </TextButton>
        <TextButton
          // The API refuses to cancel a code in its first 30 s. Leaving sooner would strand the
          // guest: the old code stays live, so no new one can be sent, and its field is gone.
          disabled={wait > 0 || cancelling}
          onClick={async () => {
            setCancelling(true);
            setError(undefined);
            if (await onCancel()) return;
            setCancelling(false);
            setError("We couldn't cancel the code. Use it, or try again.");
          }}
        >
          Cancel
        </TextButton>
      </div>
      <p role="status" className="sr-only">
        {status}
      </p>
    </form>
  );
}

function sendFailure(result: "busy" | "limited" | "failed") {
  return result === "busy"
    ? "The last code is still active. Use it, or try again in a few minutes."
    : result === "limited"
      ? "Too many codes were requested today. Message us and we will help."
      : unreachable;
}

/**
 * A guest proves they hold the booked phone before the key-box code is shown: choose SMS or
 * WhatsApp, enter the code, with a new code or a way back after 30 seconds.
 */
export function GuestVerification({
  stepUp,
  onVerified,
}: {
  stepUp: GuestStepUp;
  onVerified?: (keyBoxCode: string) => void;
}) {
  const [destination, setDestination] = useState<Destination | "failed" | null>();
  const [attempt, setAttempt] = useState(0);
  const [channel, setChannel] = useState<Channel>("sms");
  const [challenge, setChallenge] = useState<{ id: string; sentAt: number }>();
  const [notice, setNotice] = useState<string>();
  const [status, setStatus] = useState("");
  const [keyBoxCode, setKeyBoxCode] = useState<string>();
  const done = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let current = true;
    void stepUp.destination().then((found) => {
      if (current) setDestination(found);
    });
    return () => {
      current = false;
    };
    // `attempt` asks again from the retry button.
  }, [stepUp, attempt]);
  useEffect(() => {
    if (keyBoxCode) done.current?.focus();
  }, [keyBoxCode]);

  async function send(next: Channel) {
    const result = await stepUp.start(next);
    if (result === "busy" || result === "limited" || result === "failed")
      return sendFailure(result);
    setChannel(next);
    setNotice(undefined);
    setChallenge({ id: result.id, sentAt: Date.now() });
    return undefined;
  }

  if (destination === undefined) return <p className="text-muted-foreground">Loading…</p>;
  if (destination === "failed") {
    return (
      <div className="grid gap-5">
        <StepHeader>
          <StepHeading>We couldn't load your booking</StepHeading>
          <Lead>{unreachable}</Lead>
        </StepHeader>
        <Button
          variant="outline"
          className="h-11 w-full text-base"
          onPress={() => {
            setDestination(undefined);
            setAttempt(attempt + 1);
          }}
        >
          Try again
        </Button>
      </div>
    );
  }
  if (destination === null) {
    return (
      <StepHeader>
        <StepHeading>This link has expired</StepHeading>
        <Lead>Open the newest link we sent you, or message us and we will help.</Lead>
      </StepHeader>
    );
  }
  if (keyBoxCode) {
    return (
      <div className="grid gap-5">
        <StepHeader>
          <StepHeading>Your key box code</StepHeading>
          <Lead>Enter it on the key box at the door, then close the box again.</Lead>
        </StepHeader>
        <div ref={done} tabIndex={-1} className="rounded-xl bg-muted px-4 py-7 outline-none">
          <BigCode label="Key box code" code={keyBoxCode} />
        </div>
        <Button
          variant="outline"
          className="h-11 w-full text-base"
          onPress={() => {
            setKeyBoxCode(undefined);
            setChallenge(undefined);
          }}
        >
          Hide code
        </Button>
      </div>
    );
  }
  if (challenge) {
    return (
      <Enter
        // A new challenge remounts the step, which restarts the wait and clears the field.
        key={challenge.id}
        stepUp={stepUp}
        destination={destination}
        channel={channel}
        challenge={challenge}
        status={status}
        onReleased={(code) => {
          setKeyBoxCode(code);
          onVerified?.(code);
        }}
        onResend={async () => {
          // The old code is cancelled first: only one may be active per phone number.
          await stepUp.cancel(challenge.id);
          const failed = await send(channel);
          if (!failed) setStatus(`New code sent by ${channelName[channel]}.`);
          return failed;
        }}
        onCancel={async () => {
          if (!(await stepUp.cancel(challenge.id))) return false;
          setNotice(undefined);
          setStatus("");
          setChallenge(undefined);
          return true;
        }}
        onClosed={(reason) => {
          setNotice(reason);
          setStatus("");
          setChallenge(undefined);
        }}
      />
    );
  }
  return <Choose destination={destination} notice={notice} onSend={send} />;
}
