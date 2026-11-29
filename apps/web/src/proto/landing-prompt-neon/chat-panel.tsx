import { X } from "lucide-react";
import { ThinkingOrb } from "thinking-orbs";
import type { ResolutionPlan } from "./scenarios";
import type { ChatThread, ChatTurn } from "./use-chat";
import styles from "./chat.module.css";

// Chat pieces with plain props, so other landing directions can reuse them. Layout (where the log sits) belongs to the
// page: pass it through `className`.

interface ChatLogProps {
  readonly turns: readonly ChatTurn[];
  readonly logRef?: React.Ref<HTMLDivElement>;
  readonly className?: string | undefined;
  /** Shown on cards whose plan continues in the building. */
  readonly onFollowBuilding?: ((event: React.MouseEvent<HTMLAnchorElement>) => void) | undefined;
}

/** The reports and Spare Key's answers: the thinking orb until the answer is there, then the triage card. */
export function ChatLog({ turns, logRef, className, onFollowBuilding }: ChatLogProps) {
  return (
    <div
      ref={logRef}
      className={`${styles.log} ${className ?? ""}`}
      aria-live="polite"
      aria-busy={turns.some((turn) => turn.plan === null)}
    >
      <div className={styles.logInner}>
        {turns.map((turn, index) => (
          <div key={turn.id} className={styles.turn}>
            <p className={styles.user} data-turn={turn.id}>
              {turn.prompt}
            </p>
            {turn.plan ? (
              <TriageCard
                plan={turn.plan}
                latest={index === turns.length - 1}
                onFollowBuilding={onFollowBuilding}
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
  );
}

interface TriageCardProps {
  readonly plan: ResolutionPlan;
  readonly latest: boolean;
  readonly onFollowBuilding?: ((event: React.MouseEvent<HTMLAnchorElement>) => void) | undefined;
}

export function TriageCard({ plan, latest, onFollowBuilding }: TriageCardProps) {
  return (
    <section
      className={styles.bot}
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

      {latest && plan.inBuilding && onFollowBuilding ? (
        <a className={styles.followLink} href="#building" onClick={onFollowBuilding}>
          Follow in the building
        </a>
      ) : null}
    </section>
  );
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
