import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { BuildingSlot, BuildingStage } from "./building/building-stage";
import { ChatHistory, ChatLog, ChatTools } from "./chat-panel";
import { PromptInput, useExampleIndex } from "./prompt-input";
import { FIELD_EXAMPLES } from "./scenarios";
import { SubmitWave, type SubmitWaveHandle } from "./submit-wave";
import { useChat, type ChatThread } from "./use-chat";
import styles from "./landing.module.css";

/** Where the field sits on the first screen: under the building, or docked at the bottom from the start. */
type FieldLayout = "under" | "docked";

const FULL_PAGE_CLASS = "spare-key-chat-full";
const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

function initialLayout(): FieldLayout {
  return new URLSearchParams(window.location.search).get("field") === "docked" ? "docked" : "under";
}

/**
 * The hero: the question, the building, the field. A report turns the search into a chat, as deindeutschland's
 * HeroChat does: the title steps aside, the bar sits at the bottom and the answers stack above it.
 */
export function LandingPromptNeonPage() {
  const chat = useChat();
  const [draft, setDraft] = useState("");
  const [layout, setLayout] = useState<FieldLayout>(initialLayout);
  const [full, setFull] = useState(false);
  const exampleIndex = useExampleIndex(FIELD_EXAMPLES.length, !chat.chatting && draft === "");

  const waveRef = useRef<SubmitWaveHandle | null>(null);
  const heroRef = useRef<HTMLElement | null>(null);
  const barRef = useRef<HTMLDivElement | null>(null);
  const logRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const barFrom = useRef<DOMRect | null>(null);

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

  // The bar travels between its places: measure, switch layout, play the difference (FLIP).
  useLayoutEffect(() => {
    const bar = barRef.current;
    const start = barFrom.current;
    barFrom.current = null;
    if (!bar || !start || reduced()) {
      return;
    }
    const end = bar.getBoundingClientRect();
    if (Math.abs(start.top - end.top) < 2 && Math.abs(start.left - end.left) < 2) {
      return;
    }
    bar.animate(
      [
        { transform: `translate(${start.left - end.left}px, ${start.top - end.top}px)` },
        { transform: "none" },
      ],
      { duration: 560, easing: "cubic-bezier(.32,.72,0,1)" },
    );
  }, [chat.chatting, layout]);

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

  function rememberBar() {
    barFrom.current = barRef.current?.getBoundingClientRect() ?? null;
  }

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
    if (!chat.chatting) {
      rememberBar();
    }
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
    rememberBar();
    chat.close();
    setDraft("");
    requestAnimationFrame(() => inputRef.current?.focus({ preventScroll: true }));
  }

  function reopen(thread: ChatThread) {
    rememberBar();
    chat.reopen(thread);
  }

  function chooseLayout(next: FieldLayout) {
    if (next === layout) {
      return;
    }
    rememberBar();
    setLayout(next);
    const url = new URL(window.location.href);
    if (next === "docked") {
      url.searchParams.set("field", "docked");
    } else {
      url.searchParams.delete("field");
    }
    window.history.replaceState(window.history.state, "", url);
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
        <div className={styles.brand}>
          <span className={styles.brandName}>Spare Key</span>
          <span className={styles.brandContext}>Berlin short-stay operations</span>
        </div>
        <div className={styles.layoutSwitch} role="group" aria-label="Field position">
          <button
            type="button"
            aria-pressed={layout === "under"}
            onClick={() => chooseLayout("under")}
          >
            Under the building
          </button>
          <button
            type="button"
            aria-pressed={layout === "docked"}
            onClick={() => chooseLayout("docked")}
          >
            Docked
          </button>
        </div>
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
            data-layout={layout}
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

            <BuildingSlot />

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
                <ChatHistory threads={chat.threads} onOpen={reopen} onRemove={chat.remove} />
              </div>
            )}
          </section>
        </BuildingStage>
      </main>
    </div>
  );
}
