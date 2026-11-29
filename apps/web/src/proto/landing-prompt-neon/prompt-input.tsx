import { ArrowRight, X } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import { Mic } from "./mic";
import styles from "./landing.module.css";

// Ported from deindeutschland src/components/SearchInput.tsx: a pill with a one-row textarea that grows with its text,
// a mic, a quiet clear button and a round send button.
const EXAMPLE = "The shower in unit 4 is cold";

interface PromptInputProps {
  readonly ref?: React.Ref<HTMLFormElement>;
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly onSubmit: (text: string) => void;
}

export function PromptInput({ ref, value, onChange, onSubmit }: PromptInputProps) {
  const field = useRef<HTMLTextAreaElement | null>(null);
  const [tall, setTall] = useState(false);
  const [listening, setListening] = useState(false);

  // The height is measured on every change: grow to fit the text, up to the max height in CSS, then scroll inside.
  useLayoutEffect(() => {
    const el = field.current;
    if (!el) {
      return;
    }
    el.style.height = "";
    // An empty field keeps one row: Chrome counts a wrapping placeholder in scrollHeight.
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
    if (value.trim()) {
      event.currentTarget.form?.requestSubmit();
    }
  }

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    // Sending the empty field sends the example on screen, as deindeutschland does.
    onSubmit(value.trim() || EXAMPLE);
  }

  function handleClear() {
    onChange("");
    field.current?.focus();
  }

  return (
    <div
      className={styles.beamFrame}
      data-tall={tall || undefined}
      data-voice-live={listening || undefined}
    >
      <form
        ref={ref}
        method="post"
        className={styles.search}
        data-tall={tall || undefined}
        onSubmit={handleSubmit}
      >
        <textarea
          ref={field}
          rows={1}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={handleKeyDown}
          enterKeyHint="send"
          maxLength={500}
          autoComplete="off"
          aria-label="Describe the apartment problem"
          placeholder={EXAMPLE}
          className={styles.textarea}
        />
        <Mic value={value} onText={onChange} onListeningChange={setListening} />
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
