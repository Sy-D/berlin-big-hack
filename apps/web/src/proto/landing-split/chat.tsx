import { ArrowUp, X } from "lucide-react";
import { useLayoutEffect, useRef } from "react";
import { ThinkingOrb } from "thinking-orbs";
import { type Mark, partKey, partLabel, STATUS_LABEL } from "./parts";
import type { ChatRequest, Reply, Ticket } from "./reply";
import styles from "./landing.module.css";

export interface Turn {
  readonly id: number;
  readonly request: ChatRequest;
  /** Null while Spare Key is still reading the message. */
  readonly reply: Reply | null;
}

interface ChatProps {
  readonly turns: readonly Turn[];
  readonly draft: string;
  readonly onDraftChange: (draft: string) => void;
  /** The parts marked in the model, sent with the next message. */
  readonly marks: readonly Mark[];
  readonly onRemoveMark: (mark: Mark) => void;
  readonly onSend: () => void;
  readonly reducedMotion: boolean;
}

/** Enter sends, Shift+Enter starts a new line. */
function handleKeyDown(event: React.KeyboardEvent<HTMLTextAreaElement>) {
  if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
  event.preventDefault();
  event.currentTarget.form?.requestSubmit();
}

/** A plain chat for the split view. The owner's ported chat components replace it once they land. */
export function Chat({
  turns,
  draft,
  onDraftChange,
  marks,
  onRemoveMark,
  onSend,
  reducedMotion,
}: ChatProps) {
  const logRef = useRef<HTMLDivElement | null>(null);
  const canSend = draft.trim() !== "" || marks.length > 0;

  useLayoutEffect(() => {
    const log = logRef.current;
    if (!log) return;
    log.scrollTo({ top: log.scrollHeight, behavior: reducedMotion ? "auto" : "smooth" });
  }, [turns, reducedMotion]);

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (canSend) onSend();
  }

  return (
    <section className={styles.chat} aria-labelledby="chat-heading">
      <header className={styles.chatHeader}>
        <h1 id="chat-heading" className={styles.brand}>
          Spare Key
        </h1>
        <span className={styles.demoTag}>Demo building, Torstrasse 112</span>
      </header>

      <div ref={logRef} className={styles.log} aria-live="polite">
        <div className={styles.botTurn}>
          <p className={styles.botText}>
            Hi, I am Spare Key. Tap whatever is not working in the building, or pick it from the
            list, then tell me what happened.
          </p>
        </div>
        {turns.map((turn) => (
          <div key={turn.id} className={styles.turn}>
            <div className={styles.userTurn} data-testid="sent-message">
              {turn.request.text ? <p className={styles.userText}>{turn.request.text}</p> : null}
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
              <ReplyCard reply={turn.reply} />
            ) : (
              <p className={styles.thinking} role="status" data-testid="thinking">
                <ThinkingOrb state="working" size={20} theme="light" aria-hidden="true" />
                <span>Checking the building…</span>
              </p>
            )}
          </div>
        ))}
      </div>

      <form method="post" className={styles.composer} onSubmit={handleSubmit}>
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
        <div className={styles.inputRow}>
          <textarea
            className={styles.textarea}
            rows={1}
            value={draft}
            maxLength={500}
            enterKeyHint="send"
            aria-label="Message to Spare Key"
            placeholder={marks.length > 0 ? "What happened?" : "Describe the problem"}
            onChange={(event) => onDraftChange(event.target.value)}
            onKeyDown={handleKeyDown}
          />
          <button type="submit" className={styles.send} aria-label="Send" disabled={!canSend}>
            <ArrowUp size={18} strokeWidth={2} aria-hidden="true" />
          </button>
        </div>
      </form>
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

function ReplyCard({ reply }: { readonly reply: Reply }) {
  return (
    <div className={styles.botTurn} data-testid="reply">
      <p className={styles.botText}>{reply.intro}</p>
      {reply.tickets.map((ticket) => (
        <TicketCard key={ticket.id} ticket={ticket} />
      ))}
    </div>
  );
}

function TicketCard({ ticket }: { readonly ticket: Ticket }) {
  return (
    <article className={styles.ticket} aria-label={ticket.title}>
      <div className={styles.ticketHead}>
        <h2 className={styles.ticketTitle}>{ticket.title}</h2>
        <span className={styles.urgency} data-urgency={ticket.urgency}>
          {ticket.urgency}
        </span>
      </div>
      <p className={styles.ticketBody}>{ticket.summary}</p>
      <ul className={styles.chipRow} aria-label="Parts on this ticket">
        {ticket.marks.map((mark) => (
          <li key={partKey(mark.part)} className={styles.chip} data-status={mark.status}>
            <MarkLabel mark={mark} />
          </li>
        ))}
      </ul>
      <dl className={styles.details}>
        <div>
          <dt>Next step</dt>
          <dd>{ticket.step}</dd>
        </div>
        <div>
          <dt>Technician</dt>
          <dd>{ticket.technician}</dd>
        </div>
        <div>
          <dt>Arrival</dt>
          <dd>{ticket.arrival}</dd>
        </div>
      </dl>
    </article>
  );
}
