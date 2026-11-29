import type { LiveCase } from './liveOverlay.ts';

/**
 * Talks to the SpareKey case brain. By default the twin is served by the case brain itself (`/twin/`), so the API
 * is on the same origin and needs no CORS. `VITE_CASE_BRAIN_URL` points a separately hosted twin elsewhere.
 * `?replay=1` forces the offline replay even when the case brain answers.
 */
function apiBase(): string {
  const configured = import.meta.env?.VITE_CASE_BRAIN_URL;
  return (configured ?? '').trim().replace(/\/$/, '');
}

function replayForced(): boolean {
  return new URLSearchParams(window.location.search).get('replay') === '1';
}

function parseCases(payload: unknown): LiveCase[] {
  if (!Array.isArray(payload)) return [];
  return payload.filter(
    (c): c is LiveCase =>
      c !== null && typeof c === 'object' && 'id' in c && 'status' in c && typeof c.id === 'string',
  );
}

export async function probeAndFetchLiveCases(): Promise<{ connected: boolean; cases: LiveCase[] }> {
  if (replayForced()) return { connected: false, cases: [] };
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 2500);
  try {
    const res = await fetch(`${apiBase()}/api/cases`, {
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
    const type = res.headers.get('content-type') ?? '';
    if (!res.ok || !type.includes('application/json')) return { connected: false, cases: [] };
    return { connected: true, cases: parseCases(await res.json()) };
  } catch {
    return { connected: false, cases: [] };
  } finally {
    window.clearTimeout(timer);
  }
}

/**
 * Follows the case brain's event stream (`/api/stream`, SSE events named `brain`) and calls `onChange` at most
 * once per `debounceMs` while events arrive. `after` skips the history the stream replays on connect.
 */
export function subscribeLiveCaseStream(onChange: () => void, after = 0, debounceMs = 400): () => void {
  let timer: number | undefined;
  const source = new EventSource(`${apiBase()}/api/stream?after=${after}`);
  source.addEventListener('brain', () => {
    window.clearTimeout(timer);
    timer = window.setTimeout(onChange, debounceMs);
  });
  return () => {
    window.clearTimeout(timer);
    source.close();
  };
}

/** The highest event number among the cases, so the stream starts after what the twin already shows. */
export function lastSeq(cases: LiveCase[]): number {
  return cases.reduce((max, c) => Math.max(max, c.last_seq ?? 0), 0);
}

/** Approve the blocked step of a live case (the case brain's guardrails held it for a person). */
export async function postCaseAction(
  caseId: string,
  action: 'approve' | 'resolve' | 'reopen',
  note: string,
  liveConnected: boolean,
): Promise<{ ok: boolean; syncedRemote: boolean }> {
  if (!liveConnected || !/^case-[\w-]{1,35}$/.test(caseId)) return { ok: true, syncedRemote: false };
  try {
    const res = await fetch(`${apiBase()}/api/cases/${encodeURIComponent(caseId)}/action`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, note: note.slice(0, 300), by: 'verwaltung' }),
    });
    return { ok: res.ok, syncedRemote: res.ok };
  } catch {
    return { ok: false, syncedRemote: false };
  }
}
