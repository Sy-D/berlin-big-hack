import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ThinkingOrb } from "thinking-orbs";
import { BuildingStage } from "./building/building-stage";
import { PromptInput } from "./prompt-input";
import {
  FIELD_EXAMPLES,
  matchResolutionPlan,
  type ResolutionPlan,
  SUGGESTION_PROMPTS,
} from "./scenarios";
import { SubmitWave, type SubmitWaveHandle } from "./submit-wave";
import styles from "./landing.module.css";

// A short, realistic pause so the guest sees Spare Key reading the report before the triage card lands.
const THINKING_MS = 1300;

interface Turn {
  readonly id: number;
  readonly prompt: string;
  /** Null while Spare Key is still reading the report. */
  readonly plan: ResolutionPlan | null;
}

const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * The search turns into a chat, as deindeutschland's HeroChat does: on the first report the bar moves to the bottom of
 * the hero and the answers stack above it, older ones fading out under the subtitle.
 */
export function LandingPromptNeonPage() {
  const [draft, setDraft] = useState("");
  const [turns, setTurns] = useState<readonly Turn[]>([]);
  const chatting = turns.length > 0;

  const waveRef = useRef<SubmitWaveHandle | null>(null);
  const heroRef = useRef<HTMLElement | null>(null);
  const copyRef = useRef<HTMLDivElement | null>(null);
  const barRef = useRef<HTMLDivElement | null>(null);
  const logRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const thinkingTimer = useRef(0);
  const nextId = useRef(1);
  const barFrom = useRef<DOMRect | null>(null);

  useEffect(() => () => clearTimeout(thinkingTimer.current), []);

  // The log sits between the subtitle and the bar: measured, so it fits every screen. CSSOM only (the CSP forbids
  // style attributes).
  useLayoutEffect(() => {
    const hero = heroRef.current;
    const copy = copyRef.current;
    const bar = barRef.current;
    if (!chatting || !hero || !copy || !bar) {
      return;
    }
    const measure = () => {
      hero.style.setProperty("--log-top", `${copy.offsetTop + copy.offsetHeight - 24}px`);
      hero.style.setProperty("--log-bottom", `${hero.clientHeight - bar.offsetTop + 12}px`);
    };
    measure();
    const observer = new ResizeObserver(measure);
    for (const node of [hero, copy, bar]) {
      observer.observe(node);
    }
    return () => observer.disconnect();
  }, [chatting]);

  // The bar travels between the centre and the bottom: measure, switch layout, play the difference (FLIP).
  useLayoutEffect(() => {
    const bar = barRef.current;
    const start = barFrom.current;
    barFrom.current = null;
    if (!bar || !start || reduced()) {
      return;
    }
    const end = bar.getBoundingClientRect();
    bar.animate(
      [
        { transform: `translate(${start.left - end.left}px, ${start.top - end.top}px)` },
        { transform: "none" },
      ],
      { duration: 560, easing: "cubic-bezier(.32,.72,0,1)" },
    );
  }, [chatting]);

  // A new report scrolls the log to its end; an answer is read from its question, never from the end of the card.
  useLayoutEffect(() => {
    const box = logRef.current;
    const last = turns.at(-1);
    if (!box || !last) {
      return;
    }
    const behavior = reduced() ? "auto" : "smooth";
    const question = box.querySelector<HTMLElement>(`[data-turn="${last.id}"]`);
    const top = last.plan && question ? Math.max(0, question.offsetTop - 72) : box.scrollHeight;
    box.scrollTo({ top, behavior });
  }, [turns]);

  function playWave() {
    const bar = barRef.current;
    if (!bar) {
      return;
    }
    const rect = bar.getBoundingClientRect();
    waveRef.current?.play({ left: rect.left, bottom: rect.bottom, width: rect.width });
  }

  function submitProblem(text: string) {
    const prompt = text.trim();
    if (!prompt) {
      return;
    }
    playWave();
    if (!chatting) {
      barFrom.current = barRef.current?.getBoundingClientRect() ?? null;
    }
    clearTimeout(thinkingTimer.current);
    const id = nextId.current++;
    // A report sent while the last one is still being read answers that one at once.
    setTurns((current) => [
      ...current.map((turn) =>
        turn.plan ? turn : { ...turn, plan: matchResolutionPlan(turn.prompt) },
      ),
      { id, prompt, plan: null },
    ]);
    setDraft("");
    thinkingTimer.current = window.setTimeout(() => {
      setTurns((current) =>
        current.map((turn) =>
          turn.id === id ? { ...turn, plan: matchResolutionPlan(turn.prompt) } : turn,
        ),
      );
    }, THINKING_MS);
  }

  function handleReset() {
    clearTimeout(thinkingTimer.current);
    barFrom.current = barRef.current?.getBoundingClientRect() ?? null;
    setTurns([]);
    setDraft("");
    inputRef.current?.focus({ preventScroll: true });
  }

  const lastId = turns.at(-1)?.id;
  return (
    <div className={styles.page}>
      <SubmitWave ref={waveRef} />

      <header className={styles.topBar}>
        <span className={styles.brandName}>Spare Key</span>
        <span className={styles.brandContext}>Berlin short-stay operations</span>
      </header>

      <main>
        <BuildingStage
          reported={turns.some((turn) => turn.plan?.inBuilding === true)}
          chatting={chatting}
        >
          <section
            ref={heroRef}
            className={styles.hero}
            aria-labelledby="hero-heading"
            data-chatting={chatting || undefined}
          >
            <div ref={copyRef} className={styles.heroCopy}>
              <h1 id="hero-heading" className={styles.heading}>
                Hi, what needs fixing in your apartment?
              </h1>
              <p className={styles.subtitle}>
                Spare Key turns your message into a playbook ticket and stays on it until you
                confirm it&apos;s fixed.
              </p>
            </div>

            {chatting ? (
              <div ref={logRef} className={styles.chatLog} aria-live="polite">
                <div className={styles.chatLogInner}>
                  {turns.map((turn) => (
                    <div key={turn.id} className={styles.chatTurn}>
                      <p className={styles.chatUser} data-turn={turn.id}>
                        {turn.prompt}
                      </p>
                      {turn.plan ? (
                        <TriageCard
                          plan={turn.plan}
                          latest={turn.id === lastId}
                          onReset={handleReset}
                        />
                      ) : (
                        <p className={styles.thinking} role="status" data-testid="thinking">
                          <ThinkingOrb state="working" size={20} theme="light" aria-hidden="true" />
                          <span>Reading your report…</span>
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            ) : null}

            <div ref={barRef} className={styles.heroSearch}>
              <PromptInput
                inputRef={inputRef}
                value={draft}
                onChange={setDraft}
                onSubmit={submitProblem}
                examples={FIELD_EXAMPLES}
                placeholder={chatting ? "Add a detail or a new problem" : undefined}
              />
            </div>

            {chatting ? null : (
              <div className={styles.heroBelow}>
                <div className={styles.suggest} role="group" aria-label="Example guest reports">
                  {SUGGESTION_PROMPTS.map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      className={styles.chip}
                      onClick={() => submitProblem(prompt)}
                    >
                      {prompt}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </section>
        </BuildingStage>
      </main>
    </div>
  );
}

function followInBuilding(event: React.MouseEvent<HTMLAnchorElement>) {
  const target = document.getElementById("building");
  if (!target) {
    return;
  }
  event.preventDefault();
  target.scrollIntoView({ behavior: reduced() ? "auto" : "smooth", block: "start" });
}

interface TriageCardProps {
  readonly plan: ResolutionPlan;
  readonly latest: boolean;
  readonly onReset: () => void;
}

function TriageCard({ plan, latest, onReset }: TriageCardProps) {
  return (
    <section
      className={styles.chatBot}
      aria-label={`Spare Key triage: ${plan.category}`}
      data-testid={latest ? "resolution-results" : undefined}
    >
      <div className={styles.cardHeader}>
        <span className={styles.roleTag}>Guest report &amp; AI triage</span>
        <span className={styles.metaText}>{plan.unitLabel}</span>
      </div>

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

      {latest ? (
        <div className={styles.stageControls}>
          {plan.inBuilding ? (
            <a className={styles.followLink} href="#building" onClick={followInBuilding}>
              Follow in the building
            </a>
          ) : null}
          <button type="button" className={styles.secondaryAction} onClick={onReset}>
            New report
          </button>
        </div>
      ) : null}
    </section>
  );
}
