import { Check, KeyRound } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import styles from "./landing.module.css";
import { stages, type Stage, type Story } from "./story";

function reached(stage: Stage, target: Stage) {
  return stages.indexOf(stage) >= stages.indexOf(target);
}

/** A result card. New cards scroll into view and take focus, unless they came with the first send. */
function Card({
  role,
  who,
  time,
  focus,
  children,
}: {
  role: string;
  who?: string;
  time: string;
  focus: boolean;
  children: ReactNode;
}) {
  const card = useRef<HTMLElement>(null);
  useEffect(() => {
    const element = card.current;
    if (!element || !focus) return;
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    element.scrollIntoView({ block: "nearest", behavior: still ? "auto" : "smooth" });
    const action = element.querySelector<HTMLButtonElement>("button");
    (action ?? element).focus({ preventScroll: true });
  }, [focus]);
  return (
    <article ref={card} className={styles.card} tabIndex={-1} aria-label={role}>
      <header className={styles.cardHead}>
        <span className={styles.role}>{role}</span>
        {who ? <span className={styles.who}>{who}</span> : null}
        <time className={styles.time}>{time}</time>
      </header>
      {children}
    </article>
  );
}

function Said({ children, time }: { children: ReactNode; time: string }) {
  return (
    <div className={styles.said}>
      <p className={styles.bubble}>{children}</p>
      <span className={styles.time}>{time}</span>
    </div>
  );
}

function Choice({
  label,
  onPress,
  quiet,
}: {
  label: string;
  onPress: () => void;
  quiet?: boolean;
}) {
  return (
    <button type="button" className={quiet ? styles.choiceQuiet : styles.choice} onClick={onPress}>
      {label}
    </button>
  );
}

function Units({ widened }: { widened: boolean }) {
  return <span className={styles.units}>{widened ? "Units 4 and 7" : "Unit 4"}</span>;
}

function HotWater({ onRestart }: { onRestart: () => void }) {
  const [stage, setStage] = useState<Stage>("asked");
  const [codeShown, setCodeShown] = useState(false);
  const approved = reached(stage, "assigned");

  return (
    <>
      <Card role="Spare Key" who="to you" time="22:10" focus={false}>
        <p className={styles.reply}>We received your report. Is the water cold at the sink too?</p>
        <p className={styles.because}>
          Playbook <span className={styles.term}>No hot water</span>. One question first, so we send
          the right person.
        </p>
        {stage === "asked" ? (
          <div className={styles.choices}>
            <Choice label="Yes, cold there too" onPress={() => setStage("approval")} />
          </div>
        ) : null}
      </Card>

      {reached(stage, "approval") ? (
        <>
          <Said time="22:11">Yes, cold there too.</Said>
          <Card role="Operator" who="Mara, on shift" time="22:11" focus>
            <div className={styles.ticketHead}>
              <h3 className={styles.ticketTitle}>No hot water</h3>
              <Units widened={approved} />
            </div>
            <p className={styles.body}>
              Unit 7 reported the same at 21:42. Both units share riser 1, so Spare Key proposes one
              ticket for the two of them. A person approves before the scope changes.
            </p>
            {stage === "approval" ? (
              <div className={styles.choices}>
                <Choice label="Approve Units 4 and 7" onPress={() => setStage("assigned")} />
              </div>
            ) : (
              <p className={styles.done}>
                <Check aria-hidden className="size-4" />
                Approved at 22:11. Jonas from maintenance owns it.
              </p>
            )}
          </Card>
        </>
      ) : null}

      {approved ? (
        <Card role="Technician" who="Jonas K., maintenance" time="22:14" focus>
          <div className={styles.ticketHead}>
            <h3 className={styles.ticketTitle}>No hot water</h3>
            <Units widened />
          </div>
          <p className={styles.body}>Booked for 08:00. Both guests hear from us by 07:30.</p>
          <div className={styles.keyBox}>
            <KeyRound aria-hidden className="size-5 shrink-0" />
            {codeShown ? (
              <p>
                Key box at the side entrance: <span className={styles.code}>4819</span>
              </p>
            ) : (
              <p>The key-box code stays hidden until Jonas confirms his sign-in code.</p>
            )}
          </div>
          {stage === "assigned" ? (
            <div className={styles.choices}>
              {codeShown ? (
                <Choice label="Mark the work complete" onPress={() => setStage("confirm")} />
              ) : (
                <Choice label="Confirm and show code" onPress={() => setCodeShown(true)} />
              )}
            </div>
          ) : (
            <p className={styles.done}>
              <Check aria-hidden className="size-4" />
              Marked complete at 08:40.
            </p>
          )}
        </Card>
      ) : null}

      {reached(stage, "confirm") ? (
        <Card role="Spare Key" who="to you" time="08:41" focus>
          <p className={styles.reply}>Jonas marked the work complete. Is the hot water back?</p>
          {stage === "confirm" ? (
            <div className={styles.choices}>
              <Choice label="Yes, it's hot" onPress={() => setStage("closed")} />
              <Choice label="Still cold" quiet onPress={() => setStage("reopened")} />
            </div>
          ) : null}
        </Card>
      ) : null}

      {stage === "closed" || stage === "reopened" ? (
        <>
          <Said time="08:43">{stage === "closed" ? "Yes, it's hot." : "Still cold."}</Said>
          <Card role="Spare Key" who="to you" time="08:43" focus>
            <p className={styles.reply}>
              {stage === "closed"
                ? "Thanks for confirming it is working again."
                : "Sorry, that's not fixed yet. The ticket is open again and Jonas has it back."}
            </p>
            <p className={styles.because}>
              {stage === "closed"
                ? "The case closes only after you say so."
                : "A reply of “still cold” reopens the ticket. Nobody has to notice it by hand."}
            </p>
            <div className={styles.choices}>
              <Choice label="Start over" quiet onPress={onRestart} />
            </div>
          </Card>
        </>
      ) : null}
    </>
  );
}

function Handover({ lockout, onTry }: { lockout: boolean; onTry: () => void }) {
  return (
    <>
      <Card role="Spare Key" who="to you" time="22:10" focus={false}>
        <p className={styles.reply}>
          We received your report. A person from operations takes it from here.
        </p>
        <p className={styles.because}>
          {lockout
            ? "Opening the key box needs a verified identity, so Spare Key never sends a code on its own."
            : "No playbook covers this yet. Spare Key hands it over with your message attached and doesn't guess."}
        </p>
      </Card>
      <Card role="Operator" who="Mara, on shift" time="22:11" focus={false}>
        <p className={styles.body}>
          Your message is on the operator board. Mara replies here, and you get the same updates as
          a playbook case.
        </p>
        <div className={styles.choices}>
          <Choice label="See the hot-water example" quiet onPress={onTry} />
        </div>
      </Card>
    </>
  );
}

export function Thread({
  message,
  story,
  onRestart,
  onTry,
}: {
  message: string;
  story: Story;
  onRestart: () => void;
  onTry: () => void;
}) {
  return (
    <section className={styles.thread} role="log" aria-live="polite" aria-label="Your report">
      <Said time="22:10">{message}</Said>
      {story === "hot_water" ? (
        <HotWater onRestart={onRestart} />
      ) : (
        <Handover lockout={story === "lockout"} onTry={onTry} />
      )}
    </section>
  );
}
