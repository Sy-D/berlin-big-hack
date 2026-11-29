import { useEffect, useRef, useState } from "react";
import { ThinkingOrb } from "thinking-orbs";
import { PromptInput } from "./prompt-input";
import { matchResolutionPlan, type ResolutionPlan, SUGGESTION_PROMPTS } from "./scenarios";
import { SubmitWave, type SubmitWaveHandle } from "./submit-wave";
import styles from "./landing.module.css";

// A short, realistic pause so the guest sees Spare Key reading the report before the triage card lands.
const THINKING_MS = 1300;

interface SubmittedCase {
  readonly prompt: string;
  readonly plan: ResolutionPlan;
}

export function LandingPromptNeonPage() {
  const [draft, setDraft] = useState("");
  const [thinking, setThinking] = useState(false);
  const [submitted, setSubmitted] = useState<SubmittedCase | null>(null);

  const waveRef = useRef<SubmitWaveHandle | null>(null);
  const formRef = useRef<HTMLFormElement | null>(null);
  const thinkingTimer = useRef(0);

  useEffect(() => () => clearTimeout(thinkingTimer.current), []);

  function playWave() {
    const form = formRef.current;
    if (!form) {
      return;
    }
    const rect = form.getBoundingClientRect();
    waveRef.current?.play({ left: rect.left, bottom: rect.bottom, width: rect.width });
  }

  function submitProblem(text: string) {
    const prompt = text.trim();
    if (!prompt) {
      return;
    }
    playWave();
    clearTimeout(thinkingTimer.current);
    setSubmitted(null);
    setThinking(true);
    thinkingTimer.current = window.setTimeout(() => {
      setSubmitted({ prompt, plan: matchResolutionPlan(prompt) });
      setThinking(false);
    }, THINKING_MS);
  }

  function handleChipSelect(prompt: string) {
    setDraft(prompt);
    submitProblem(prompt);
  }

  function handleReset() {
    clearTimeout(thinkingTimer.current);
    setThinking(false);
    setSubmitted(null);
    setDraft("");
    formRef.current?.querySelector("textarea")?.focus();
  }

  return (
    <div className={styles.page}>
      <SubmitWave ref={waveRef} />

      <header className={styles.topBar}>
        <span className={styles.brandName}>Spare Key</span>
        <span className={styles.brandContext}>Berlin short-stay operations</span>
      </header>

      <main>
        <section className={styles.hero} aria-labelledby="hero-heading">
          <div className={styles.heroCopy}>
            <h1 id="hero-heading" className={styles.heading}>
              Hi, what needs fixing in your apartment?
            </h1>
            <p className={styles.subtitle}>
              Spare Key turns your message into a playbook ticket and stays on it until you confirm
              it&apos;s fixed.
            </p>
          </div>

          <div className={styles.heroSearch}>
            <PromptInput ref={formRef} value={draft} onChange={setDraft} onSubmit={submitProblem} />
          </div>

          <div className={styles.heroBelow}>
            {thinking ? (
              <p className={styles.thinking} role="status" data-testid="thinking">
                <ThinkingOrb state="working" size={20} theme="light" aria-hidden="true" />
                <span>Reading your report…</span>
              </p>
            ) : submitted ? (
              <TriageCard submitted={submitted} onReset={handleReset} />
            ) : (
              <div className={styles.chips} aria-label="Example guest reports" role="group">
                {SUGGESTION_PROMPTS.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    className={styles.chip}
                    onClick={() => handleChipSelect(prompt)}
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            )}
          </div>
        </section>
      </main>
    </div>
  );
}

interface TriageCardProps {
  readonly submitted: SubmittedCase;
  readonly onReset: () => void;
}

function TriageCard({ submitted, onReset }: TriageCardProps) {
  const { plan, prompt } = submitted;
  return (
    <section
      className={styles.results}
      aria-label="Spare Key resolution"
      data-testid="resolution-results"
    >
      <div className={styles.cardHeader}>
        <span className={styles.roleTag}>Guest report &amp; AI triage</span>
        <span className={styles.metaText}>{plan.unitLabel}</span>
      </div>

      <p className={styles.quoteBlock}>{prompt}</p>

      <h2 className={styles.cardTitle}>{plan.category}</h2>
      <p className={styles.cardBody}>{plan.summary}</p>

      <dl className={styles.detailList}>
        <div className={styles.detailItem}>
          <dt>Selected playbook step</dt>
          <dd>{plan.playbookStep}</dd>
        </div>
        <div className={styles.detailItem}>
          <dt>Urgency</dt>
          <dd>{plan.urgency}</dd>
        </div>
        <div className={styles.detailItem}>
          <dt>Technician</dt>
          <dd>
            {plan.technicianName}, {plan.technicianTrade.toLowerCase()}
          </dd>
        </div>
        <div className={styles.detailItem}>
          <dt>Arrival</dt>
          <dd>{plan.etaLabel}</dd>
        </div>
      </dl>

      <p className={styles.reasoning}>{plan.triageReasoning}</p>

      <div className={styles.stageControls}>
        <button type="button" className={styles.secondaryAction} onClick={onReset}>
          New report
        </button>
      </div>
    </section>
  );
}
