import { useRef, useState } from "react";
import { Composer } from "./composer";
import styles from "./landing.module.css";
import { hotWaterExample, storyFor, suggestions, type Story } from "./story";
import { Thread } from "./thread";
import { WaveLayer, type WaveHandle } from "./wave";

type Report = { id: number; message: string; story: Story };

export function LandingPrompt() {
  const [draft, setDraft] = useState("");
  const [report, setReport] = useState<Report | null>(null);
  const field = useRef<HTMLDivElement>(null);
  const wave = useRef<WaveHandle>(null);

  function send(message: string) {
    const text = message.trim();
    if (!text) return;
    const box = field.current?.getBoundingClientRect();
    // The wave leaves from the composer's bottom edge and rises to the top of the window.
    if (box && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
      wave.current?.play(box);
    }
    setReport((previous) => ({
      id: (previous?.id ?? 0) + 1,
      message: text,
      story: storyFor(text),
    }));
    setDraft("");
  }

  return (
    <div className={styles.page}>
      <header className={styles.bar}>
        <span className={styles.mark}>Spare Key</span>
      </header>
      <main className={styles.main}>
        <section className={styles.hero} aria-labelledby="hero-title">
          <h1 id="hero-title" className={styles.title}>
            Hi, what needs fixing?
          </h1>
          <p className={styles.lede}>
            Tell us in a sentence. We stay on it until you say it's fixed.
          </p>
          <Composer value={draft} onChange={setDraft} onSend={() => send(draft)} fieldRef={field} />
          {report ? null : (
            <ul className={styles.suggestions} aria-label="Examples">
              {suggestions.map((suggestion) => (
                <li key={suggestion}>
                  <button type="button" className={styles.chip} onClick={() => send(suggestion)}>
                    {suggestion}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
        {report ? (
          <Thread
            key={report.id}
            message={report.message}
            story={report.story}
            onRestart={() => {
              setReport(null);
              // The thread unmounts with the focused button, so focus goes back to the composer.
              field.current?.querySelector("textarea")?.focus();
            }}
            onTry={() => send(hotWaterExample)}
          />
        ) : null}
      </main>
      <footer className={styles.foot}>
        A prototype for the Arbio track at Berlin Big Hack. Times and names are a demo.
      </footer>
      <WaveLayer ref={wave} />
    </div>
  );
}
