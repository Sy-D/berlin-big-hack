import { useEffect, useRef, useState } from "react";
import { z } from "zod";
import { matchResolutionPlan, type ResolutionPlan } from "./scenarios";

// A short, realistic pause so the guest sees Spare Key reading the report before the triage card lands.
const THINKING_MS = 1300;
// Earlier chats of this tab only (sessionStorage): gone when the tab closes, never sent anywhere.
const STORE = "spare-key-proto-threads";
const KEPT_THREADS = 6;

export interface ChatTurn {
  readonly id: number;
  readonly prompt: string;
  /** Null while Spare Key is still reading the report. */
  readonly plan: ResolutionPlan | null;
}

export interface ChatThread {
  readonly id: number;
  readonly title: string;
  readonly prompts: readonly string[];
  readonly at: number;
}

export interface Chat {
  readonly turns: readonly ChatTurn[];
  readonly threads: readonly ChatThread[];
  readonly chatting: boolean;
  send(prompt: string): void;
  /** Ends the chat and keeps it in the list of earlier chats. */
  close(): void;
  reopen(thread: ChatThread): void;
  remove(id: number): void;
}

// Zod's object parser probes `new Function` once; the production CSP (no 'unsafe-eval') reports that probe as a
// violation even though zod catches it. Jitless parsing skips the probe.
z.config({ jitless: true });

// The stored list is parsed at the boundary: anything that is not a thread list counts as no history.
const storedThreads = z.array(
  z.object({
    id: z.number().int(),
    title: z.string(),
    prompts: z.array(z.string()).readonly(),
    at: z.number(),
  }),
);

function readThreads(): ChatThread[] {
  try {
    const parsed = storedThreads.safeParse(JSON.parse(sessionStorage.getItem(STORE) ?? "[]"));
    return parsed.success ? parsed.data : [];
  } catch {
    return [];
  }
}

function writeThreads(threads: readonly ChatThread[]) {
  try {
    sessionStorage.setItem(STORE, JSON.stringify(threads));
  } catch {
    // Private mode: the list lives as long as the page.
  }
}

/** The demo chat: every report gets the thinking pause, then the matching triage plan. */
export function useChat(): Chat {
  const [turns, setTurns] = useState<readonly ChatTurn[]>([]);
  const [threads, setThreads] = useState<readonly ChatThread[]>(readThreads);
  const timer = useRef(0);
  const nextId = useRef(Date.now());

  useEffect(() => () => clearTimeout(timer.current), []);

  function send(text: string) {
    const prompt = text.trim();
    if (!prompt) {
      return;
    }
    clearTimeout(timer.current);
    const id = nextId.current++;
    // A report sent while the last one is still being read answers that one at once.
    setTurns((current) => [
      ...current.map((turn) =>
        turn.plan ? turn : { ...turn, plan: matchResolutionPlan(turn.prompt) },
      ),
      { id, prompt, plan: null },
    ]);
    timer.current = window.setTimeout(() => {
      setTurns((current) =>
        current.map((turn) =>
          turn.id === id ? { ...turn, plan: matchResolutionPlan(turn.prompt) } : turn,
        ),
      );
    }, THINKING_MS);
  }

  function store(next: readonly ChatThread[]) {
    setThreads(next);
    writeThreads(next);
  }

  function close() {
    clearTimeout(timer.current);
    const first = turns[0];
    if (first) {
      const prompts = turns.map((turn) => turn.prompt);
      const asked = prompts.join("\n").toLowerCase();
      // The same reports again replace the older chat instead of stacking up.
      store(
        [
          { id: first.id, title: first.prompt, prompts, at: Date.now() },
          ...threads.filter(
            (thread) => thread.id !== first.id && thread.prompts.join("\n").toLowerCase() !== asked,
          ),
        ].slice(0, KEPT_THREADS),
      );
    }
    setTurns([]);
  }

  function reopen(thread: ChatThread) {
    clearTimeout(timer.current);
    setTurns(
      thread.prompts.map((prompt, index) => ({
        id: thread.id + index,
        prompt,
        plan: matchResolutionPlan(prompt),
      })),
    );
  }

  function remove(id: number) {
    store(threads.filter((thread) => thread.id !== id));
  }

  return { turns, threads, chatting: turns.length > 0, send, close, reopen, remove };
}
