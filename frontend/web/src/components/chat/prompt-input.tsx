import { ArrowRight, X } from "lucide-react";
import { useEffect, useLayoutEffect, useState } from "react";
import { Mic } from "./mic";
import styles from "./prompt-input.module.css";

// Ported from deindeutschland src/components/SearchInput.tsx: a pill with a one-row textarea that grows with its text,
// a mic, a quiet clear button and a round send button. While the field is empty, example reports swap inside it.

const SWAP_MS = 3400;

/** The clock for the swapping examples: runs while `active`, with the tab in front, and not for reduced motion. */
export function useExampleIndex(count: number, active: boolean) {
  const [index, setIndex] = useState(0);
  useEffect(() => {
    if (!active || matchMedia("(prefers-reduced-motion: reduce)").matches) {
      return;
    }
    const timer = setInterval(() => {
      if (!document.hidden) {
        setIndex((current) => (current + 1) % count);
      }
    }, SWAP_MS);
    return () => clearInterval(timer);
  }, [active, count]);
  return index;
}
interface PromptInputProps {
  /** The textarea, so the page can focus it. */
  readonly inputRef: React.RefObject<HTMLTextAreaElement | null>;
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly onSubmit: (text: string) => void;
  /** Examples that swap in the empty field; the one on screen is sent when the empty field is submitted. */
  readonly examples: readonly string[];
  /** The example on screen (the page runs the clock, so the pills can follow it). */
  readonly exampleIndex: number;
  /** A static placeholder instead of the examples (in the chat). */
  readonly placeholder?: string | undefined;
  /** Enter and Send submit an empty field as "", for pages that send more than text (marked parts). */
  readonly allowEmptySubmit?: boolean | undefined;
  /** SpareKey is answering the last message; after a spoken message the voice ring shows it working. */
  readonly answering?: boolean | undefined;
}

export function PromptInput({
  inputRef,
  value,
  onChange,
  onSubmit,
  examples,
  exampleIndex: index,
  placeholder,
  allowEmptySubmit = false,
  answering = false,
}: PromptInputProps) {
  const field = inputRef;
  const [tall, setTall] = useState(false);
  const [listening, setListening] = useState(false);
  // Whether the text in the field came from the microphone, and whether the last message sent did.
  const [dictated, setDictated] = useState(false);
  const [spokenTurn, setSpokenTurn] = useState(false);
  const rotating = placeholder === undefined;

  // The height is measured on every change: grow to fit the text, up to the max height in CSS, then scroll inside.
  useLayoutEffect(() => {
    const el = field.current;
    if (!el) {
      return;
    }
    el.style.height = "";
    const grow = value !== "" && el.scrollHeight > el.clientHeight;
    setTall(grow);
    if (grow) {
      el.style.height = `${el.scrollHeight}px`;
    }
  }, [value]);

  function handleKeyDown(event: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) {
      return;
    }
    event.preventDefault();
    if (value.trim() || allowEmptySubmit) {
      event.currentTarget.form?.requestSubmit();
    }
  }

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    // Sending the empty field sends the example on screen, as deindeutschland does.
    const text = value.trim() || (rotating ? (examples[index] ?? "") : "");
    if (text || allowEmptySubmit) {
      setSpokenTurn(dictated);
      setDictated(false);
      onSubmit(text);
    }
  }

  function handleClear() {
    onChange("");
    field.current?.focus();
  }

  const previous = (index + examples.length - 1) % examples.length;
  return (
    <div
      className={styles.beamFrame}
      data-tall={tall || undefined}
      data-voice-live={listening || undefined}
    >
      <form
        method="post"
        className={styles.search}
        data-tall={tall || undefined}
        onSubmit={handleSubmit}
      >
        <span className={styles.field}>
          <textarea
            ref={field}
            rows={1}
            value={value}
            onChange={(event) => {
              setDictated(false);
              onChange(event.target.value);
            }}
            onKeyDown={handleKeyDown}
            enterKeyHint="send"
            maxLength={500}
            autoComplete="off"
            aria-label="Describe the apartment problem"
            aria-describedby={rotating ? "prompt-hint" : undefined}
            placeholder={placeholder ?? " "}
            className={styles.textarea}
          />
          {rotating ? (
            <>
              <span className={styles.srOnly} id="prompt-hint">
                For example: {examples[0]}
              </span>
              <span className={styles.examples} aria-hidden="true">
                {examples.map((example, i) => (
                  <span
                    key={example}
                    data-state={i === index ? "active" : i === previous ? "out" : "idle"}
                  >
                    {example}
                  </span>
                ))}
              </span>
            </>
          ) : null}
        </span>
        <Mic
          value={value}
          onText={(text) => {
            setDictated(true);
            onChange(text);
          }}
          onListeningChange={setListening}
          processing={answering && spokenTurn}
        />
        {value ? (
          <button
            type="button"
            className={styles.searchClear}
            aria-label="Clear"
            onClick={handleClear}
          >
            <X size={18} strokeWidth={2} aria-hidden="true" />
          </button>
        ) : null}
        <button type="submit" className={styles.send} aria-label="Send problem">
          <ArrowRight size={20} strokeWidth={1.7} aria-hidden="true" />
        </button>
      </form>
    </div>
  );
}
