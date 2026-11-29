import { useEffect, useState, type RefObject } from "react";

export type MicrophoneState = "idle" | "requesting" | "live" | "denied" | "unsupported" | "error";

/** Starts and stops the microphone from a click. Insecure origins have no `mediaDevices`. */
export function useMicrophone() {
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [state, setState] = useState<MicrophoneState>(() =>
    "mediaDevices" in navigator ? "idle" : "unsupported",
  );

  useEffect(() => () => stream?.getTracks().forEach((track) => track.stop()), [stream]);

  async function start() {
    setState("requesting");
    try {
      const next = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true },
      });
      setStream(next);
      setState("live");
    } catch (error) {
      setState(
        error instanceof DOMException && error.name === "NotAllowedError" ? "denied" : "error",
      );
    }
  }

  function stop() {
    setStream(null);
    setState("idle");
  }

  return { stream, state, start, stop };
}

/**
 * Writes the microphone level (0 to 1) to `--level` on the target, once a frame. The stylesheet
 * turns it into the glow under the composer. CSSOM writes are outside `style-src-attr`.
 */
export function useVoiceLevel(stream: MediaStream | null, target: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const element = target.current;
    if (!stream || !element) return;
    const context = new AudioContext();
    void context.resume();
    const analyser = context.createAnalyser();
    analyser.fftSize = 512;
    context.createMediaStreamSource(stream).connect(analyser);
    const samples = new Float32Array(analyser.fftSize);
    let level = 0;
    let frame = requestAnimationFrame(function tick() {
      analyser.getFloatTimeDomainData(samples);
      let sum = 0;
      for (const sample of samples) sum += sample * sample;
      const next = Math.min(1, Math.sqrt(sum / samples.length) * 6);
      // Fast attack, slow release, so speech reads as a swell.
      level = next > level ? next : level * 0.92 + next * 0.08;
      element.style.setProperty("--level", level.toFixed(3));
      frame = requestAnimationFrame(tick);
    });
    return () => {
      cancelAnimationFrame(frame);
      void context.close();
      element.style.removeProperty("--level");
    };
  }, [stream, target]);
}
