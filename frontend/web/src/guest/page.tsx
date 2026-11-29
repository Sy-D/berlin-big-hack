import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { staffAuth } from "@/auth/api";
import { safeRedirect } from "@/auth/redirect";
import { SignInDialog } from "@/auth/sign-in-dialog";
import { ChatHistory, ChatTools } from "@/components/chat/chat-panel";
import { PromptInput, useExampleIndex } from "@/components/chat/prompt-input";
import { RollingNumber } from "@/components/motion/rolling-number";
import { prefersReducedMotion, reveal } from "@/components/motion/reveal";
import { ScrollWords } from "@/components/motion/scroll-words";
import { ChatLog } from "./chat-log";
import { FIELD_EXAMPLES } from "./scenarios";
import { Story } from "./story";
import { useChat } from "./use-chat";
import styles from "./guest.module.css";

interface Fact {
  readonly value: number;
  readonly suffix?: string;
  readonly label: string;
}

// Example data for the demo ticket, labelled as such on the page.
const FACTS: readonly Fact[] = [
  { value: 2, label: "Guest reports, Units 4 and 7" },
  { value: 1, label: "Ticket and one plumber" },
  { value: 22, suffix: "min", label: "From the second report to the plumber at the door" },
  { value: 60, suffix: "s", label: "Key-box code on screen after the authenticator code" },
];

/**
 * The guest flow: the question, one apartment, the example reports and the field docked at the bottom of the first
 * screen. A report turns the hero into a chat, as deindeutschland's hero chat does: the title steps aside and the
 * answers stack above the field. Scrolling on fades the apartment out and continues into the building story.
 */
export function GuestPage() {
  const search = useSearch({ from: "/" });
  const navigate = useNavigate({ from: "/" });
  const chat = useChat();
  const [draft, setDraft] = useState("");
  const [full, setFull] = useState(false);
  const exampleIndex = useExampleIndex(FIELD_EXAMPLES.length, !chat.chatting && draft === "");

  const heroRef = useRef<HTMLElement | null>(null);
  const barRef = useRef<HTMLDivElement | null>(null);
  const logRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);

  // The log ends above the docked field: measured, so it fits every screen. CSSOM only (the CSP forbids style
  // attributes).
  useLayoutEffect(() => {
    const hero = heroRef.current;
    const bar = barRef.current;
    if (!chat.chatting || !hero || !bar) return;
    const measure = () => {
      hero.style.setProperty("--log-bottom", `${hero.clientHeight - bar.offsetTop + 12}px`);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(hero);
    observer.observe(bar);
    return () => observer.disconnect();
  }, [chat.chatting, full]);

  // A new report scrolls the log to its end; an answer is read from its question, not from the end of the card.
  useLayoutEffect(() => {
    const box = logRef.current;
    const last = chat.turns.at(-1);
    if (!box || !last) return;
    const question = box.querySelector<HTMLElement>(`[data-turn="${last.id}"]`);
    const top = last.plan && question ? Math.max(0, question.offsetTop - 72) : box.scrollHeight;
    box.scrollTo({ top, behavior: prefersReducedMotion() ? "auto" : "smooth" });
  }, [chat.turns]);

  // Escape leaves full screen first, then ends the chat.
  useEffect(() => {
    if (!chat.chatting) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      if (full) setFullScreen(false);
      else closeChat();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  function send(text: string) {
    if (!text.trim()) return;
    chat.send(text);
    setDraft("");
  }

  function setFullScreen(next: boolean) {
    const flip = () => flushSync(() => setFull(next));
    if (prefersReducedMotion() || !document.startViewTransition) flip();
    else document.startViewTransition(flip);
  }

  function closeChat() {
    if (full) setFullScreen(false);
    chat.close();
    setDraft("");
    requestAnimationFrame(() => inputRef.current?.focus({ preventScroll: true }));
  }

  function followInBuilding(event: React.MouseEvent<HTMLAnchorElement>) {
    event.preventDefault();
    if (full) flushSync(() => setFull(false));
    document
      .getElementById("building")
      ?.scrollIntoView({ behavior: prefersReducedMotion() ? "auto" : "smooth", block: "start" });
  }

  return (
    <div className={styles.page} data-full={full || undefined}>
      <header className={styles.topBar}>
        <Link to="/" className={styles.brand}>
          SpareKey
        </Link>
        <div className={styles.account}>
          <SignInDialog
            auth={staffAuth}
            defaultOpen={Boolean(search.login)}
            onOpenChange={(open) => {
              if (!open && search.login) {
                void navigate({ to: "/", search: {}, replace: true });
              }
            }}
            onDone={() => {
              const target = safeRedirect(search.redirect, window.location.origin);
              void navigate({ href: target, replace: true });
            }}
          />
        </div>
      </header>

      <main>
        <section
          ref={heroRef}
          className={styles.hero}
          aria-labelledby="guest-heading"
          data-chatting={chat.chatting || undefined}
          data-full={full || undefined}
        >
          <div className={styles.heroCopy}>
            <h1 id="guest-heading" className={styles.heading}>
              Hi, what needs fixing in your apartment?
            </h1>
            <p className={styles.subtitle}>
              SpareKey turns your message into a ticket and stays on it until you confirm it&apos;s
              fixed.
            </p>
          </div>

          <div className={styles.unit}>
            <img
              src="/models/apartment_unit.png"
              alt="Unit 4, a one-bedroom apartment"
              width={960}
              height={720}
              decoding="async"
            />
          </div>

          {chat.chatting ? (
            <>
              <ChatTools
                full={full}
                onClose={closeChat}
                onToggleFull={() => setFullScreen(!full)}
                className={styles.chatTools}
              />
              <ChatLog turns={chat.turns} logRef={logRef} onFollowBuilding={followInBuilding} />
            </>
          ) : (
            <div className={styles.heroBelow}>
              <div className={styles.pills} role="group" aria-label="Example guest reports">
                {FIELD_EXAMPLES.map((prompt, index) => (
                  <button
                    key={prompt}
                    type="button"
                    className={styles.pill}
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

          <div ref={barRef} className={styles.dock}>
            <PromptInput
              inputRef={inputRef}
              value={draft}
              onChange={setDraft}
              onSubmit={send}
              examples={FIELD_EXAMPLES}
              exampleIndex={exampleIndex}
              placeholder={chat.chatting ? "Add a detail or a new problem" : undefined}
              answering={chat.turns.at(-1)?.plan === null}
            />
          </div>
        </section>

        {full ? null : (
          <>
            <section className={styles.manifesto} aria-label="How SpareKey handles it">
              <ScrollWords
                className={styles.manifestoText}
                lines={[
                  "Two guests report a cold shower.",
                  "SpareKey finds the one riser behind both and sends one plumber.",
                ]}
              />
            </section>

            <Story />

            <section className={styles.factsSection} aria-labelledby="facts-heading">
              <div ref={reveal} className={styles.factsHead}>
                <span className={styles.tag}>Example data</span>
                <h2 id="facts-heading" className={styles.sectionTitle}>
                  The demo ticket in numbers
                </h2>
              </div>
              <ul className={styles.stats}>
                {FACTS.map((fact) => (
                  <li key={fact.label} className={styles.stat}>
                    <span className={styles.statValue}>
                      <RollingNumber value={fact.value} suffix={fact.suffix} />
                    </span>
                    <span className={styles.statLabel}>{fact.label}</span>
                  </li>
                ))}
              </ul>
            </section>
          </>
        )}
      </main>
    </div>
  );
}
