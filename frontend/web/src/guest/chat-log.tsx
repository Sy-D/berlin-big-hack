import { ThinkingOrb } from "thinking-orbs";
import type { ResolutionPlan } from "./scenarios";
import type { ChatTurn } from "./use-chat";
import chatStyles from "@/components/chat/chat.module.css";
import styles from "./guest.module.css";

interface ChatLogProps {
  readonly turns: readonly ChatTurn[];
  readonly logRef: React.Ref<HTMLDivElement>;
  /** Shown on the latest card when its plan continues in the building story. */
  readonly onFollowBuilding: (event: React.MouseEvent<HTMLAnchorElement>) => void;
}

/** The reports and SpareKey's answers: the thinking orb until the answer is there, then the triage card. */
export function ChatLog({ turns, logRef, onFollowBuilding }: ChatLogProps) {
  return (
    <div
      ref={logRef}
      className={styles.log}
      role="log"
      aria-label="Conversation"
      aria-live="polite"
      aria-busy={turns.some((turn) => turn.plan === null)}
      // Focusable, so keyboard users can scroll the conversation.
      tabIndex={0}
    >
      <div className={styles.logInner}>
        {turns.map((turn, index) => (
          <div key={turn.id} className={chatStyles.turn}>
            <p className={chatStyles.user} data-turn={turn.id}>
              {turn.prompt}
            </p>
            {turn.plan ? (
              <TriageCard
                plan={turn.plan}
                latest={index === turns.length - 1}
                onFollowBuilding={onFollowBuilding}
              />
            ) : (
              <p className={chatStyles.thinking} role="status" data-testid="thinking">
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
  readonly onFollowBuilding: (event: React.MouseEvent<HTMLAnchorElement>) => void;
}

function TriageCard({ plan, latest, onFollowBuilding }: TriageCardProps) {
  return (
    <article
      className={chatStyles.bot}
      aria-label={`SpareKey triage: ${plan.category}`}
      data-testid={latest ? "triage-card" : undefined}
    >
      <div className={chatStyles.cardHeader}>
        <span className={chatStyles.roleTag}>Guest report</span>
        <span className={styles.urgency} data-urgency={plan.urgency}>
          {plan.urgency}
        </span>
      </div>
      <p className={styles.unitLabel}>{plan.unitLabel}</p>
      <h2 className={chatStyles.cardTitle}>{plan.category}</h2>
      <p className={chatStyles.cardBody}>{plan.summary}</p>
      <dl className={chatStyles.detailList}>
        <div className={chatStyles.detailItem}>
          <dt>Next step</dt>
          <dd>{plan.playbookStep}</dd>
        </div>
        <div className={chatStyles.detailItem}>
          <dt>Technician</dt>
          <dd>
            {plan.technicianName}, {plan.technicianTrade.toLowerCase()}
          </dd>
        </div>
        <div className={chatStyles.detailItem}>
          <dt>Arrival</dt>
          <dd>{plan.etaLabel}</dd>
        </div>
      </dl>
      <p className={styles.reasoning}>{plan.triageReasoning}</p>
      {latest && plan.inBuilding ? (
        <a className={styles.follow} href="#building" onClick={onFollowBuilding}>
          Follow it in the building
        </a>
      ) : null}
    </article>
  );
}
