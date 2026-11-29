import { X } from "lucide-react";
import styles from "./chat.module.css";

// Chat pieces with plain props, ported from deindeutschland's hero chat. Layout belongs to the page: pass it through
// `className`.

/** An ended chat, listed under the field so it can be opened again. */
export interface ChatThread {
  readonly id: number;
  readonly title: string;
  readonly prompts: readonly string[];
  readonly at: number;
}

interface ChatHistoryProps {
  readonly threads: readonly ChatThread[];
  readonly onOpen: (thread: ChatThread) => void;
  readonly onRemove: (id: number) => void;
}

const clock = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit" });

/** Earlier chats of this tab, newest first: open one again or remove it. */
export function ChatHistory({ threads, onOpen, onRemove }: ChatHistoryProps) {
  if (threads.length === 0) {
    return null;
  }
  return (
    <div className={styles.history}>
      <span>Earlier reports</span>
      <ul className={styles.historyList}>
        {threads.slice(0, 3).map((thread) => (
          <li key={thread.id} className={styles.historyItem}>
            <button
              type="button"
              className={styles.historyOpen}
              title={thread.title}
              onClick={() => onOpen(thread)}
            >
              <b>{thread.title}</b>
              <small>{clock.format(thread.at)}</small>
            </button>
            <button
              type="button"
              className={styles.historyRemove}
              aria-label={`Remove: ${thread.title}`}
              onClick={() => onRemove(thread.id)}
            >
              <X size={15} aria-hidden="true" />
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

interface ChatToolsProps {
  readonly full: boolean;
  readonly onClose: () => void;
  readonly onToggleFull: () => void;
  readonly className?: string | undefined;
}

/** Close ends the chat and returns to the hero; the other button lifts the chat to full screen and back. */
export function ChatTools({ full, onClose, onToggleFull, className }: ChatToolsProps) {
  return (
    <div className={`${styles.tools} ${className ?? ""}`}>
      <button type="button" className={styles.tool} aria-label="Close the chat" onClick={onClose}>
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M6 6l12 12M18 6 6 18" />
        </svg>
      </button>
      <button
        type="button"
        className={styles.tool}
        aria-label={full ? "Leave full screen" : "Full screen"}
        aria-pressed={full}
        onClick={onToggleFull}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          {full ? (
            <path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5" />
          ) : (
            <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />
          )}
        </svg>
      </button>
    </div>
  );
}
