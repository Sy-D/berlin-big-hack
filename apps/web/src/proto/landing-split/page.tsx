import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Chat, type Turn } from "./chat";
import { ModelPanel } from "./model-panel";
import { type Mark, type MarkStatus, type Part, partKey, toggleMark } from "./parts";
import { planReply, type Reply } from "./reply";
import styles from "./landing.module.css";

// A short pause so the guest sees Spare Key working before the tickets land.
const THINKING_MS = 1100;
const reducedMotionQuery = "(prefers-reduced-motion: reduce)";

function subscribeToMotion(onChange: () => void) {
  const query = matchMedia(reducedMotionQuery);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

const NO_REPLY: Pick<Reply, "litUnitIds" | "riserLit"> = { litUnitIds: [], riserLit: false };

/** Split view: the building on one side, the chat on the other. Parts marked in the model travel with the message. */
export function LandingSplitPage() {
  const reducedMotion = useSyncExternalStore(
    subscribeToMotion,
    () => matchMedia(reducedMotionQuery).matches,
  );
  const [marks, setMarks] = useState<readonly Mark[]>([]);
  const [status, setStatus] = useState<MarkStatus>("broken");
  const [selectedUnitId, setSelectedUnitId] = useState("4");
  const [focusUnitId, setFocusUnitId] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [turns, setTurns] = useState<readonly Turn[]>([]);
  const [lit, setLit] = useState(NO_REPLY);
  const nextId = useRef(1);
  const timer = useRef(0);

  useEffect(() => () => clearTimeout(timer.current), []);

  function focusUnit(unitId: string) {
    setSelectedUnitId(unitId);
    setFocusUnitId(unitId);
  }

  function toggle(part: Part) {
    setMarks((current) => toggleMark(current, part, status));
  }

  // The first tap on an apartment looks inside it; taps inside the apartment in focus mark its parts.
  function handlePick(part: Part) {
    if (part.unitId !== focusUnitId) {
      focusUnit(part.unitId);
      return;
    }
    toggle(part);
  }

  function send() {
    const request = { text: draft.trim(), marks };
    const id = nextId.current++;
    clearTimeout(timer.current);
    // A message sent while the last one is still being read answers that one at once.
    setTurns((current) => [
      ...current.map((turn) => (turn.reply ? turn : { ...turn, reply: planReply(turn.request) })),
      { id, request, reply: null },
    ]);
    setDraft("");
    setMarks([]);
    timer.current = window.setTimeout(() => {
      const reply = planReply(request);
      setTurns((current) => current.map((turn) => (turn.id === id ? { ...turn, reply } : turn)));
      if (reply.tickets.length > 0) {
        setLit({ litUnitIds: reply.litUnitIds, riserLit: reply.riserLit });
        setFocusUnitId(null);
      }
    }, THINKING_MS);
  }

  return (
    <main className={styles.page}>
      <ModelPanel
        view={{ marks, ...lit, focusUnitId, reducedMotion }}
        selectedUnitId={selectedUnitId}
        status={status}
        onStatusChange={setStatus}
        onSelectUnit={focusUnit}
        onToggle={toggle}
        onPick={handlePick}
        onShowBuilding={() => setFocusUnitId(null)}
      />
      <Chat
        turns={turns}
        draft={draft}
        onDraftChange={setDraft}
        marks={marks}
        onRemoveMark={(mark) =>
          setMarks((current) =>
            current.filter((other) => partKey(other.part) !== partKey(mark.part)),
          )
        }
        onSend={send}
        reducedMotion={reducedMotion}
      />
    </main>
  );
}
