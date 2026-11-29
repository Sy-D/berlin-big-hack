import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useEffectEvent, useState } from "react";
import { boardKey, boardSchema } from "./board-api";
import { serverEvents } from "./sse";

export type StreamState = "connecting" | "live" | "reconnecting";

const firstRetryMs = 1000;
const maxRetryMs = 30_000;

function wait(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, ms);
    signal.addEventListener("abort", () => {
      clearTimeout(timer);
      resolve();
    });
  });
}

/**
 * Keeps the board query current from `GET /api/ops/stream`. The first frame is a full snapshot and
 * replaces the cached board; every later frame names a case event and triggers a refetch. The server
 * ends each stream after 60 s, so the hook reconnects, backing off while requests fail.
 */
export function useBoardStream(onSignedOut: () => void) {
  const queryClient = useQueryClient();
  const [state, setState] = useState<StreamState>("connecting");
  // An effect event, so a new callback identity does not drop and reopen the stream.
  const signedOut = useEffectEvent(onSignedOut);

  useEffect(() => {
    const abort = new AbortController();
    const { signal } = abort;
    let retryMs = firstRetryMs;

    async function connect() {
      const response = await fetch("/api/ops/stream", {
        headers: { Accept: "text/event-stream" },
        signal,
      });
      if (response.status === 401 || response.status === 403) return "signed-out";
      if (!response.ok || !response.body) throw new Error(`Stream status ${response.status}`);
      let snapshot = false;
      for await (const { event, data } of serverEvents(response.body)) {
        if (event === "board") {
          queryClient.setQueryData(boardKey, boardSchema.parse(JSON.parse(data)));
          setState("live");
          snapshot = true;
          retryMs = firstRetryMs;
        } else {
          void queryClient.invalidateQueries({ queryKey: boardKey });
        }
      }
      // A stream that closes before its snapshot counts as a failure, so it backs off.
      return snapshot ? "ended" : "failed";
    }

    void (async () => {
      while (!signal.aborted) {
        const outcome = await connect().catch(() => "failed" as const);
        if (signal.aborted) return;
        if (outcome === "signed-out") return signedOut();
        if (outcome === "ended") {
          // A regular 60 s rotation: the snapshot on reconnect covers anything missed in between.
          await wait(250, signal);
          continue;
        }
        setState("reconnecting");
        await wait(retryMs, signal);
        retryMs = Math.min(retryMs * 2, maxRetryMs);
      }
    })();
    return () => abort.abort();
  }, [queryClient]);

  return state;
}
