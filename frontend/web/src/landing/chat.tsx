import { X } from "lucide-react";
import { useLayoutEffect, useRef } from "react";
import { ThinkingOrb } from "thinking-orbs";
import { ChatHistory, type ChatThread, ChatTools } from "@/components/chat/chat-panel";
import { PromptInput, useExampleIndex } from "@/components/chat/prompt-input";
import { type Mark, partKey, partLabel, STATUS_LABEL } from "./parts";
import type { ChatRequest, Reply, Ticket } from "./reply";
import chatStyles from "@/components/chat/chat.module.css";
import styles from "./landing.module.css";

export interface Turn {
  readonly id: number;
  readonly request: ChatRequest;
  /** Null while SpareKey is still reading the message. */
  readonly reply: Reply | null;
}

interface ChatProps {
  /** The building currently in view. */
  readonly buildingName: string;
  /** The chat field, so the page can focus it. */
  readonly inputRef: React.RefObject<HTMLTextAreaElement | null>;
  readonly turns: readonly Turn[];
  readonly draft: string;
  readonly onDraftChange: (draft: string) => void;
  /** The parts marked in the model, sent with the next message. */
  readonly marks: readonly Mark[];
  readonly onRemoveMark: (mark: Mark) => void;
  readonly onSend: (text: string) => void;
  /** Example reports for what the guest is looking at (examplesFor in reply.ts). */
  readonly examples: readonly string[];
  readonly threads: readonly ChatThread[];
  readonly onOpenThread: (thread: ChatThread) => void;
  readonly onRemoveThread: (id: number) => void;
  readonly full: boolean;
  readonly onToggleFull: () => void;
  readonly onClose: () => void;
  readonly reducedMotion: boolean;
}

/**
 * The chat side, built from the owner's chat pieces in components/chat: the prompt input with speech, swapping
 * examples and pills, the thinking orb, close, full screen and earlier chats. Marked parts ride along as chips.
 */
export function Chat({
  buildingName,
  inputRef,
  turns,
  draft,
  onDraftChange,
  marks,
  onRemoveMark,
  onSend,
  examples,
  threads,
  onOpenThread,
  onRemoveThread,
  full,
  onToggleFull,
  onClose,
  reducedMotion,
}: ChatProps) {
  const logRef = useRef<HTMLDivElement | null>(null);
  const chatting = turns.length > 0;
  // Examples swap in the empty field only before the chat starts and while nothing is marked.
  const rotating = !chatting && marks.length === 0;
  const exampleIndex = useExampleIndex(examples.length, rotating && draft === "");

  useLayoutEffect(() => {
    const log = logRef.current;
    if (!log) return;
    log.scrollTo({ top: log.scrollHeight, behavior: reducedMotion ? "auto" : "smooth" });
  }, [turns, reducedMotion]);

  return (
    <section className={styles.chat} aria-label="Chat with SpareKey">
      {chatting ? (
        <ChatTools
          full={full}
          onClose={onClose}
          onToggleFull={onToggleFull}
          className={styles.tools}
        />
      ) : null}

      {/* Focusable, so keyboard users can scroll the conversation. */}
      <div
        ref={logRef}
        className={styles.log}
        role="log"
        aria-label="Conversation"
        aria-live="polite"
        tabIndex={0}
      >
        <p className={styles.welcome}>
          Hi, I am SpareKey. Tap whatever is not working in {buildingName}, or pick it from the
          list, then tell me what happened.
        </p>
        {chatting ? null : (
          <>
            <div className={styles.pills} role="group" aria-label="Example guest reports">
              {examples.map((example, index) => (
                <button
                  key={example}
                  type="button"
                  className={styles.pill}
                  data-active={(draft === "" && index === exampleIndex) || undefined}
                  onClick={() => onSend(example)}
                >
                  {example}
                </button>
              ))}
            </div>
            <ChatHistory threads={threads} onOpen={onOpenThread} onRemove={onRemoveThread} />
          </>
        )}
        {turns.map((turn) => (
          <div key={turn.id} className={chatStyles.turn}>
            <div className={styles.userTurn} data-testid="sent-message">
              {turn.request.text ? <p className={chatStyles.user}>{turn.request.text}</p> : null}
              {turn.request.marks.length > 0 ? (
                <ul className={styles.chipRow} aria-label="Marked parts">
                  {turn.request.marks.map((mark) => (
                    <li key={partKey(mark.part)} className={styles.chip} data-status={mark.status}>
                      <MarkLabel mark={mark} />
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
            {turn.reply ? (
              <ReplyCards reply={turn.reply} />
            ) : (
              <p className={chatStyles.thinking} role="status" data-testid="thinking">
                <ThinkingOrb state="working" size={20} theme="light" aria-hidden="true" />
                <span>Checking {buildingName}…</span>
              </p>
            )}
          </div>
        ))}
      </div>

      <div className={styles.composer}>
        {marks.length > 0 ? (
          <ul className={styles.chipRow} aria-label="Parts sent with your message">
            {marks.map((mark) => (
              <li key={partKey(mark.part)} className={styles.chip} data-status={mark.status}>
                <MarkLabel mark={mark} />
                <button
                  type="button"
                  className={styles.chipRemove}
                  aria-label={`Remove ${partLabel(mark.part)}`}
                  onClick={() => onRemoveMark(mark)}
                >
                  <X size={14} strokeWidth={2} aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        ) : null}
        <PromptInput
          inputRef={inputRef}
          value={draft}
          onChange={onDraftChange}
          onSubmit={onSend}
          examples={examples}
          exampleIndex={exampleIndex}
          placeholder={
            rotating ? undefined : marks.length > 0 ? "Add a detail (optional)" : "Add a detail"
          }
          allowEmptySubmit={marks.length > 0}
          answering={turns.at(-1)?.reply === null}
        />
      </div>
    </section>
  );
}

function MarkLabel({ mark }: { readonly mark: Mark }) {
  return (
    <>
      <span className={styles.dot} aria-hidden="true" />
      <span>{partLabel(mark.part)}</span>
      <span className={styles.chipStatus}>{STATUS_LABEL[mark.status]}</span>
    </>
  );
}

function ReplyCards({ reply }: { readonly reply: Reply }) {
  return (
    <div className={styles.reply} data-testid="reply">
      <p className={styles.replyIntro}>{reply.intro}</p>
      {reply.tickets.map((ticket) => (
        <TicketCard key={ticket.id} ticket={ticket} />
      ))}
      {reply.invite ? <p className={styles.invite}>{reply.invite}</p> : null}
    </div>
  );
}

function TicketCard({ ticket }: { readonly ticket: Ticket }) {
  return (
    <article className={chatStyles.bot} aria-label={ticket.title}>
      <div className={chatStyles.cardHeader}>
        <span className={chatStyles.roleTag}>Building ticket</span>
        <span className={styles.urgency} data-urgency={ticket.urgency}>
          {ticket.urgency}
        </span>
      </div>
      <h2 className={chatStyles.cardTitle}>{ticket.title}</h2>
      <p className={chatStyles.cardBody}>{ticket.summary}</p>
      {ticket.marks.length > 0 ? (
        <ul className={`${styles.chipRow} ${styles.ticketParts}`} aria-label="Parts on this ticket">
          {ticket.marks.map((mark) => (
            <li key={partKey(mark.part)} className={styles.chip} data-status={mark.status}>
              <MarkLabel mark={mark} />
            </li>
          ))}
        </ul>
      ) : null}
      <dl className={chatStyles.detailList}>
        <div className={chatStyles.detailItem}>
          <dt>Next step</dt>
          <dd>{ticket.step}</dd>
        </div>
        <div className={chatStyles.detailItem}>
          <dt>Technician</dt>
          <dd>{ticket.technician}</dd>
        </div>
        <div className={chatStyles.detailItem}>
          <dt>Arrival</dt>
          <dd>{ticket.arrival}</dd>
        </div>
      </dl>
    </article>
  );
}
