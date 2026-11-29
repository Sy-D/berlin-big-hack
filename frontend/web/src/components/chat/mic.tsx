import { Mic as MicIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useMicrophone, VoiceRing } from "voice-ring";
import styles from "./prompt-input.module.css";

/** The field's maxLength (prompt-input.tsx). */
const MAX_FIELD_LENGTH = 500;

// Ported from deindeutschland src/components/Mic.tsx, with the plain Web Speech API instead of Chrome's on-device
// gating, and a disabled button with a reason where the browser cannot transcribe.
interface SpeechRecognitionEvents {
  result: SpeechRecognitionEvent;
  end: Event;
  error: SpeechRecognitionErrorEvent;
}

interface SpeechRecognitionSession extends EventTarget {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  start(): void;
  stop(): void;
  abort(): void;
  addEventListener<K extends keyof SpeechRecognitionEvents>(
    type: K,
    listener: (event: SpeechRecognitionEvents[K]) => void,
  ): void;
}

type SpeechRecognitionConstructor = new () => SpeechRecognitionSession;

declare global {
  interface Window {
    SpeechRecognition?: SpeechRecognitionConstructor;
    webkitSpeechRecognition?: SpeechRecognitionConstructor;
  }
}

type MicState = "ready" | "listening" | "unsupported" | "blocked";

const LIMIT_MS = 20_000; // a forgotten microphone turns itself off
const LABELS = {
  ready: "Speak instead of typing",
  listening: "Stop recording",
  unsupported: "Voice input is not available in this browser",
  blocked: "Microphone access is blocked for this page",
} as const satisfies Record<MicState, string>;

interface MicProps {
  readonly value: string;
  readonly onText: (text: string) => void;
  readonly onListeningChange: (listening: boolean) => void;
  /** A spoken message is being answered: the ring stays up and shows that SpareKey is working. */
  readonly processing?: boolean | undefined;
}

export function Mic({ value, onText, onListeningChange, processing = false }: MicProps) {
  const Recognition = window.SpeechRecognition ?? window.webkitSpeechRecognition;
  const [state, setState] = useState<MicState>(Recognition ? "ready" : "unsupported");
  const session = useRef<SpeechRecognitionSession | null>(null);
  const timer = useRef(0);
  // A second capture of the same microphone, only to draw the ring. Dictation never waits for it: without it (denied,
  // no Web Audio) the ring still shows, at rest.
  const mic = useMicrophone();
  const listening = state === "listening";

  // The capture can arrive after dictation already ended (a slow permission prompt): stop it then, so the browser's
  // microphone indicator never stays on.
  const { stream, stop: stopCapture } = mic;
  useEffect(() => {
    if (!listening && stream) stopCapture();
  }, [listening, stream, stopCapture]);

  useEffect(() => {
    return () => {
      clearTimeout(timer.current);
      session.current?.abort();
    };
  }, []);

  function finish(next: MicState) {
    clearTimeout(timer.current);
    session.current = null;
    mic.stop();
    setState(next);
    onListeningChange(false);
  }

  function stop() {
    const active = session.current;
    if (!active) {
      finish("ready");
      return;
    }
    active.stop();
    // Some engines never send "end" after stop: cut it off so the button always comes back.
    timer.current = window.setTimeout(() => {
      active.abort();
      finish("ready");
    }, 1200);
  }

  function start() {
    if (!Recognition) {
      return;
    }
    const base = value.trim();
    const recognition = new Recognition();
    recognition.lang = navigator.language.toLowerCase().startsWith("de") ? "de-DE" : "en-US";
    recognition.interimResults = true;
    recognition.continuous = true;
    recognition.addEventListener("result", (event) => {
      const heard = Array.from(event.results, (result) => result[0]?.transcript ?? "")
        .join("")
        .trim();
      // Dictation skips the field's maxLength, so the text is cut to it here.
      onText((base && heard ? `${base} ${heard}` : base || heard).slice(0, MAX_FIELD_LENGTH));
    });
    recognition.addEventListener("end", () => finish("ready"));
    recognition.addEventListener("error", (event) => {
      finish(
        event.error === "not-allowed" || event.error === "service-not-allowed"
          ? "blocked"
          : "ready",
      );
    });
    session.current = recognition;
    try {
      recognition.start();
    } catch {
      finish("ready");
      return;
    }
    setState("listening");
    onListeningChange(true);
    // Started inside the click, so Safari lets the audio context run.
    void mic.start();
    timer.current = window.setTimeout(stop, LIMIT_MS);
  }

  const unavailable = state === "unsupported" || state === "blocked";
  const ring = listening ? "listening" : processing ? "processing" : null;
  return (
    <>
      {ring ? (
        <span className={styles.voiceRing} data-testid="voice-ring" data-state={ring}>
          <VoiceRing
            size={240}
            state={ring}
            stream={listening ? mic.stream : null}
            theme="light"
            aria-hidden="true"
          />
        </span>
      ) : null}
      <button
        type="button"
        className={styles.mic}
        data-state={state}
        aria-label={LABELS[state]}
        title={unavailable ? LABELS[state] : undefined}
        aria-pressed={unavailable ? undefined : listening}
        aria-disabled={unavailable || undefined}
        onClick={() => {
          if (unavailable) {
            return;
          }
          if (listening) {
            stop();
          } else {
            start();
          }
        }}
      >
        <MicIcon size={20} strokeWidth={1.8} aria-hidden="true" />
      </button>
    </>
  );
}
