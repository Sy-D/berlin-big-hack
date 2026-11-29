import { useCallback, useEffect, useRef, useState } from "react";

export type VoiceMicState = "idle" | "requesting" | "live" | "denied" | "unsupported";

export interface VoiceMicHandle {
  readonly state: VoiceMicState;
  readonly start: () => Promise<void>;
  readonly stop: () => void;
}

export function useVoiceMic(): VoiceMicHandle {
  const [state, setState] = useState<VoiceMicState>("idle");
  const streamRef = useRef<MediaStream | null>(null);

  const stop = useCallback(() => {
    const active = streamRef.current;
    if (active) {
      for (const track of active.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    setState("idle");
  }, []);

  const start = useCallback(async () => {
    if (!navigator.mediaDevices?.getUserMedia) {
      setState("unsupported");
      return;
    }
    setState("requesting");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      setState("live");
    } catch {
      setState("denied");
    }
  }, []);

  useEffect(() => {
    return () => {
      const active = streamRef.current;
      if (active) {
        for (const track of active.getTracks()) {
          track.stop();
        }
      }
    };
  }, []);

  return { state, start, stop };
}
