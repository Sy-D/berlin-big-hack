import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { BuildingStage, HeroUnit } from "./building/building-stage";
import { ChatHistory, ChatLog, ChatTools } from "./chat-panel";
import { PromptInput, useExampleIndex } from "./prompt-input";
import { FIELD_EXAMPLES } from "./scenarios";
import { SubmitWave, type SubmitWaveHandle } from "./submit-wave";
import { useChat } from "./use-chat";
import styles from "./landing.module.css";

const FULL_PAGE_CLASS = "spare-key-chat-full";
const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * The hero: the question, one apartment, the examples, and the field docked at the bottom of the screen. A report turns
 * the search into a chat, as deindeutschland's HeroChat does: the title steps aside and the answers stack above the bar.
 */
export function LandingPromptNeonPage() {
  const chat = useChat();
  const [draft, setDraft] = useState("");
  const [full, setFull] = useState(false);
  const exampleIndex = useExampleIndex(FIELD_EXAMPLES.length, !chat.chatting && draft === "");

  const waveRef = useRef<SubmitWaveHandle | null>(null);
  const heroRef = useRef<HTMLElement | null>(null);
  const barRef = useRef<HTMLDivElement | null>(null);
  const logRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);

  // The log ends above the bar: measured, so it fits every screen. CSSOM only (the CSP forbids style attributes).
  useLayoutEffect(() => {
    const hero = heroRef.current;
    const bar = barRef.current;
    if (!chat.chatting || !hero || !bar) {
      return;
    }
    const measure = () => {
      hero.style.setProperty("--log-bottom", `${hero.clientHeight - bar.offsetTop + 12}px`);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(hero);
    observer.observe(bar);
    return () => observer.disconnect();
  }, [chat.chatting, full]);

  // A new report scrolls the log to its end; an answer is read from its question, never from the end of the card.
  useLayoutEffect(() => {
    const box = logRef.current;
    const last = chat.turns.at(-1);
    if (!box || !last) {
      return;
    }
    const question = box.querySelector<HTMLElement>(`[data-turn="${last.id}"]`);
    const top = last.plan && question ? Math.max(0, question.offsetTop - 72) : box.scrollHeight;
    box.scrollTo({ top, behavior: reduced() ? "auto" : "smooth" });
  }, [chat.turns]);

  // Escape leaves full screen first, then closes the chat.
  useEffect(() => {
    if (!chat.chatting) {
      return;
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) {
        return;
      }
      if (full) {
        toggleFull();
      } else {
        closeChat();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  useEffect(() => () => document.documentElement.classList.remove(FULL_PAGE_CLASS), []);

  function playWave() {
    const bar = barRef.current;
    if (!bar) {
      return;
    }
    const rect = bar.getBoundingClientRect();
    waveRef.current?.play({ left: rect.left, bottom: rect.bottom, width: rect.width });
  }

  function send(text: string) {
    if (!text.trim()) {
      return;
    }
    playWave();
    chat.send(text);
    setDraft("");
  }

  function setFullScreen(next: boolean) {
    const flip = () => {
      flushSync(() => setFull(next));
      document.documentElement.classList.toggle(FULL_PAGE_CLASS, next);
    };
    if (reduced() || !document.startViewTransition) {
      flip();
    } else {
      document.startViewTransition(flip);
    }
  }

  function toggleFull() {
    setFullScreen(!full);
  }

  function closeChat() {
    if (full) {
      setFullScreen(false);
    }
    chat.close();
    setDraft("");
    requestAnimationFrame(() => inputRef.current?.focus({ preventScroll: true }));
  }

  function followInBuilding(event: React.MouseEvent<HTMLAnchorElement>) {
    const target = document.getElementById("building");
    if (!target) {
      return;
    }
    event.preventDefault();
    if (full) {
      setFullScreen(false);
    }
    target.scrollIntoView({ behavior: reduced() ? "auto" : "smooth", block: "start" });
  }

  return (
    <div className={styles.page}>
      <SubmitWave ref={waveRef} />

      <header className={styles.topBar}>
        <span className={styles.brandName}>Spare Key</span>
        <span className={styles.brandContext}>Berlin short-stay operations</span>
      </header>

      <main>
        <BuildingStage
          reported={chat.turns.some((turn) => turn.plan?.inBuilding === true)}
          chatting={chat.chatting}
        >
          <section
            ref={heroRef}
            className={styles.hero}
            aria-labelledby="hero-heading"
            data-chatting={chat.chatting || undefined}
            data-full={full || undefined}
          >
            <div className={styles.heroCopy}>
              <h1 id="hero-heading" className={styles.heading}>
                Hi, what needs fixing in your apartment?
              </h1>
              <p className={styles.subtitle}>
                Spare Key turns your message into a playbook ticket and stays on it until you
                confirm it&apos;s fixed.
              </p>
            </div>

            <HeroUnit />

            {chat.chatting ? (
              <>
                <ChatTools
                  full={full}
                  onClose={closeChat}
                  onToggleFull={toggleFull}
                  className={styles.chatTools}
                />
                <ChatLog
                  turns={chat.turns}
                  logRef={logRef}
                  className={styles.chatLog}
                  onFollowBuilding={followInBuilding}
                />
              </>
            ) : null}

            <div ref={barRef} className={styles.heroSearch}>
              <PromptInput
                inputRef={inputRef}
                value={draft}
                onChange={setDraft}
                onSubmit={send}
                examples={FIELD_EXAMPLES}
                exampleIndex={exampleIndex}
                placeholder={chat.chatting ? "Add a detail or a new problem" : undefined}
              />
            </div>

            {chat.chatting ? null : (
              <div className={styles.heroBelow}>
                <div className={styles.suggest} role="group" aria-label="Example guest reports">
                  {FIELD_EXAMPLES.map((prompt, index) => (
                    <button
                      key={prompt}
                      type="button"
                      className={styles.chip}
                      data-active={(draft === "" && index === exampleIndex) || undefined}
                      onClick={() => send(prompt)}
                    >
                      {prompt}
                    </button>
                  ))}
                </div>
                <ChatHistory threads={chat.threads} onOpen={chat.reopen} onRemove={chat.remove} />
              </div>
            )}
          </section>
        </BuildingStage>
      </main>
    </div>
  );
}
