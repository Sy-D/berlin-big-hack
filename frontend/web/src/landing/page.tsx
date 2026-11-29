import { useCallback, useEffect, useReducer, useRef, useState, useSyncExternalStore } from "react";
import { flushSync } from "react-dom";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { staffAuth } from "@/auth/api";
import { CaretakerRightPanel, type RightPanelTab } from "@/caretaker/tickets-panel";
import type { ChatThread } from "@/components/chat/chat-panel";
import { buttonVariants } from "@/components/ui/button-variants";
import { depth, explore, type ExploreEvent, initialState } from "@/explore/levels";
import { buildingOf } from "@/explore/places";
import { Chat, type Turn } from "./chat";
import { ModelPanel } from "./model-panel";
import type { SceneMark } from "./scene";
import { LandingSections } from "./sections";
import { type Mark, type MarkStatus, type Part, partKey, partLabel, toggleMark } from "./parts";
import {
  type ChatRequest,
  chatRequestSchema,
  examplesFor,
  MAX_TEXT,
  planReply,
  type Reply,
} from "./reply";
import styles from "./landing.module.css";

// A short pause so the guest sees SpareKey working before the tickets land.
const THINKING_MS = 1100;
const KEPT_THREADS = 6;
const reducedMotionQuery = "(prefers-reduced-motion: reduce)";

function subscribeToMotion(onChange: () => void) {
  const query = matchMedia(reducedMotionQuery);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

type Lit = Pick<Reply, "litUnits" | "riserLit">;
const NOTHING_LIT: Lit = { litUnits: [], riserLit: false };

/** An ended chat, kept for this page view so it can be opened again. */
interface Earlier {
  readonly thread: ChatThread;
  readonly requests: readonly ChatRequest[];
}

function litBy(turns: readonly Turn[]): Lit {
  const reply = turns.findLast((turn) => turn.reply && turn.reply.tickets.length > 0)?.reply;
  return reply ? { litUnits: reply.litUnits, riserLit: reply.riserLit } : NOTHING_LIT;
}

/** Split view: the building on one side, the chat or caretaker tickets on the other. */
export function LandingSplitPage() {
  const search = useSearch({ from: "/ops" });
  const navigate = useNavigate({ from: "/ops" });
  const [loggingOut, setLoggingOut] = useState(false);
  const poppyOrigin = (import.meta.env.VITE_PUBLIC_POPPY_URL || "http://localhost:3100").replace(
    /\/+$/,
    "",
  );
  const poppyStaffUrl = `${poppyOrigin}/sparekey-staff.html`;
  const dashboardUrl = import.meta.env.VITE_PUBLIC_BRAIN_DASHBOARD_URL || "http://localhost:8000/";
  const panel: RightPanelTab = search.panel ?? "chat";
  const setPanel = useCallback(
    (next: RightPanelTab) => {
      void navigate({ search: (prev) => ({ ...prev, panel: next }), replace: true });
    },
    [navigate],
  );
  const [ticketMarks, setTicketMarks] = useState<readonly SceneMark[]>([]);
  const reducedMotion = useSyncExternalStore(
    subscribeToMotion,
    () => matchMedia(reducedMotionQuery).matches,
  );
  const [exploreState, dispatchExplore] = useReducer(explore, initialState);
  const [marks, setMarks] = useState<readonly Mark[]>([]);
  const [status, setStatus] = useState<MarkStatus>("broken");
  const [draft, setDraft] = useState("");
  const [turns, setTurns] = useState<readonly Turn[]>([]);
  const [earlier, setEarlier] = useState<readonly Earlier[]>([]);
  const [full, setFull] = useState(false);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const nextId = useRef(1);
  const timer = useRef(0);
  const lit = litBy(turns);
  const selectedUnitId = exploreState.unitId;
  const focusUnitId = depth(exploreState.level) >= depth("apartment") ? exploreState.unitId : null;
  const building = buildingOf(exploreState.buildingId);

  useEffect(() => () => clearTimeout(timer.current), []);

  // Escape leaves full screen first, then ends the chat.
  useEffect(() => {
    if (turns.length === 0) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      if (full) setFullScreen(false);
      else closeChat();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  function handleExplore(event: ExploreEvent) {
    const next = explore(exploreState, event);
    dispatchExplore(event);
    if (next.buildingId !== exploreState.buildingId) {
      clearTimeout(timer.current);
      setMarks([]);
      setTurns([]);
    }
  }

  function focusUnit(unitId: string) {
    dispatchExplore({ type: "selectUnit", unitId });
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

  function send(text: string) {
    // Dictated text skips the field's maxLength, so it is cut here. A request that still fails the schema keeps the
    // draft and the chips, so nothing the guest wrote or marked is lost.
    const parsed = chatRequestSchema.safeParse({ text: text.trim().slice(0, MAX_TEXT), marks });
    if (!parsed.success) return;
    const request = parsed.data;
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
      // Step back to the whole building, so every lit unit is in view.
      if (reply.tickets.length > 0) dispatchExplore({ type: "goTo", level: "building" });
    }, THINKING_MS);
  }

  function setFullScreen(next: boolean) {
    const flip = () => flushSync(() => setFull(next));
    if (reducedMotion || !document.startViewTransition) {
      flip();
      return;
    }
    // A second toggle (Escape right after Full screen) skips the running transition, and its `ready` promise rejects.
    // The state has already flipped, so the skipped animation needs no handling.
    document.startViewTransition(flip).ready.catch(() => undefined);
  }

  function closeChat() {
    clearTimeout(timer.current);
    const first = turns[0];
    if (first) {
      const requests = turns.map((turn) => turn.request);
      const title =
        first.request.text || first.request.marks.map((mark) => partLabel(mark.part)).join(", ");
      const thread = {
        id: first.id,
        title,
        prompts: requests.map((request) => request.text),
        at: Date.now(),
      };
      setEarlier((current) =>
        [{ thread, requests }, ...current.filter((entry) => entry.thread.id !== first.id)].slice(
          0,
          KEPT_THREADS,
        ),
      );
    }
    if (full) setFullScreen(false);
    setTurns([]);
  }

  function reopen(thread: ChatThread) {
    const entry = earlier.find((candidate) => candidate.thread.id === thread.id);
    if (!entry) return;
    clearTimeout(timer.current);
    setTurns(
      // The first turn keeps the thread's id, so closing the reopened chat replaces its entry in the list.
      entry.requests.map((request, index) => ({
        id: index === 0 ? entry.thread.id : nextId.current++,
        request,
        reply: planReply(request),
      })),
    );
  }

  return (
    <div className={styles.page} data-full={full || undefined}>
      <header className={styles.topBar}>
        <h1 className={styles.brand}>SpareKey</h1>
        <Link className={styles.barLink} to="/proto/explore">
          Explore
        </Link>
        <a className={styles.barLink} href={poppyStaffUrl}>
          Poppy
        </a>
        <a className={styles.barLink} href={dashboardUrl}>
          Dashboard
        </a>
        <div className={styles.account} data-slot="account">
          <button
            type="button"
            disabled={loggingOut}
            className={buttonVariants({ variant: "outline", size: "lg" })}
            onClick={async () => {
              setLoggingOut(true);
              await staffAuth.logout();
              void navigate({ to: "/", replace: true });
            }}
          >
            {loggingOut ? "Logging out…" : "Log out"}
          </button>
        </div>
      </header>
      <main>
        <div className={styles.split}>
          <ModelPanel
            exploreState={exploreState}
            onExplore={handleExplore}
            view={{ marks: [...ticketMarks, ...marks], ...lit, focusUnitId, reducedMotion }}
            selectedUnitId={selectedUnitId}
            status={status}
            onStatusChange={setStatus}
            onSelectUnit={focusUnit}
            onToggle={toggle}
            onPick={handlePick}
            onShowBuilding={() => dispatchExplore({ type: "goTo", level: "building" })}
          />
          <CaretakerRightPanel
            panel={panel}
            onPanelChange={setPanel}
            focusUnitId={focusUnitId}
            onFocusUnit={(unitId) => {
              if (unitId) focusUnit(unitId);
              else dispatchExplore({ type: "goTo", level: "building" });
            }}
            onTicketMarksChange={setTicketMarks}
          >
            <Chat
              buildingName={building.name}
              inputRef={inputRef}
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
              examples={examplesFor({ focusUnitId, marks })}
              threads={earlier.map((entry) => entry.thread)}
              onOpenThread={reopen}
              onRemoveThread={(id) =>
                setEarlier((current) => current.filter((entry) => entry.thread.id !== id))
              }
              full={full}
              onToggleFull={() => setFullScreen(!full)}
              onClose={closeChat}
              reducedMotion={reducedMotion}
            />
          </CaretakerRightPanel>
        </div>
        {full ? null : <LandingSections />}
      </main>
    </div>
  );
}
