import { ArrowUp, Mic, Square } from "lucide-react";
import {
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
  type Ref,
} from "react";
import styles from "./landing.module.css";
import { useMicrophone, useVoiceLevel } from "./voice";

const voiceStatus = {
  idle: "",
  requesting: "Asking for the microphone…",
  live: "Listening. In the guest app, Spare Key turns this into text.",
  denied: "The microphone is blocked. You can type instead.",
  unsupported: "Voice isn't available here. You can type instead.",
  error: "The microphone didn't start. You can type instead.",
} as const;

/** One line of 20px text at 28px leading. */
const singleLine = 28;

export function Composer({
  value,
  onChange,
  onSend,
  fieldRef,
}: {
  value: string;
  onChange: (value: string) => void;
  onSend: () => void;
  fieldRef: Ref<HTMLDivElement>;
}) {
  const textarea = useRef<HTMLTextAreaElement>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const [tall, setTall] = useState(false);
  const mic = useMicrophone();
  useVoiceLevel(mic.stream, wrap);
  const live = mic.state === "live";
  const empty = value.trim() === "";

  // Auto-grow: measure the content, then let the pill relax into a rounded box once it wraps.
  useLayoutEffect(() => {
    const field = textarea.current;
    if (!field) return;
    field.style.height = "auto";
    field.style.height = `${field.scrollHeight}px`;
    setTall(field.scrollHeight > singleLine + 4);
  }, [value]);

  function submit(event?: FormEvent) {
    event?.preventDefault();
    if (empty) return;
    if (live) mic.stop();
    onSend();
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
    event.preventDefault();
    submit();
  }

  return (
    <form className={styles.form} onSubmit={submit} method="post">
      <div
        ref={wrap}
        className={styles.fieldWrap}
        data-tall={tall || undefined}
        data-live={live || undefined}
      >
        <div aria-hidden className={styles.voiceGlow} />
        <div aria-hidden className={styles.beamGlow} />
        <div aria-hidden className={styles.beam} />
        <div
          ref={fieldRef}
          className={styles.field}
          onPointerDown={(event) => {
            if (event.target === event.currentTarget) textarea.current?.focus();
          }}
        >
          <label htmlFor="problem" className={styles.srOnly}>
            Describe the problem
          </label>
          <textarea
            ref={textarea}
            id="problem"
            name="problem"
            rows={1}
            value={value}
            onChange={(event) => onChange(event.target.value)}
            onKeyDown={onKeyDown}
            placeholder="Describe the problem"
            autoComplete="off"
            enterKeyHint="send"
            maxLength={600}
            className={styles.textarea}
          />
          <div className={styles.actions}>
            {mic.state === "unsupported" ? null : (
              <button
                type="button"
                className={styles.micButton}
                aria-label={live ? "Stop voice" : "Speak instead"}
                aria-pressed={live}
                disabled={mic.state === "requesting"}
                onClick={() => (live ? mic.stop() : void mic.start())}
              >
                {live ? (
                  <Square aria-hidden className="size-4" />
                ) : (
                  <Mic aria-hidden className="size-5" />
                )}
              </button>
            )}
            <button
              type="submit"
              className={styles.sendButton}
              aria-label="Send"
              aria-disabled={empty || undefined}
            >
              <ArrowUp aria-hidden className="size-5" strokeWidth={2.25} />
            </button>
          </div>
        </div>
      </div>
      <p className={styles.voiceStatus} aria-live="polite">
        {voiceStatus[mic.state]}
      </p>
    </form>
  );
}
