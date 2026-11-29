import { useImperativeHandle, useRef } from "react";
import { cn } from "cn";
import styles from "./landing.module.css";

export interface WaveOrigin {
  readonly left: number;
  readonly bottom: number;
  readonly width: number;
}

export interface SubmitWaveHandle {
  play(origin: WaveOrigin): void;
}

interface SubmitWaveProps {
  readonly ref?: React.Ref<SubmitWaveHandle>;
  readonly variant: "calm" | "product";
}

function easeOutExpo(t: number): number {
  return t >= 1 ? 1 : 1 - Math.pow(2, -10 * t);
}

export function SubmitWave({ ref, variant }: SubmitWaveProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rafRef = useRef<number | null>(null);

  useImperativeHandle(ref, () => ({
    play(origin: WaveOrigin) {
      if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
        return;
      }
      const canvas = canvasRef.current;
      if (!canvas) {
        return;
      }
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        return;
      }

      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
      }

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      canvas.width = Math.round(vw * dpr);
      canvas.height = Math.round(vh * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const startTime = performance.now();
      const durationMs = 760;
      const startLeft = origin.left;
      const startRight = origin.left + origin.width;
      const startY = origin.bottom;

      const primaryRgb = variant === "calm" ? "37, 99, 235" : "56, 189, 248";
      const secondaryRgb = variant === "calm" ? "147, 197, 253" : "99, 102, 241";

      const tick = (now: number) => {
        const raw = Math.min(1, (now - startTime) / durationMs);
        const progress = easeOutExpo(raw);

        ctx.clearRect(0, 0, vw, vh);

        // Travel from bottom edge of input (startY) to top edge of viewport (0)
        const currentY = startY * (1 - progress);
        // Widen from input width to full viewport width (0..vw)
        const currentLeft = startLeft * (1 - progress);
        const currentRight = startRight + (vw - startRight) * progress;
        const currentWidth = Math.max(1, currentRight - currentLeft);

        const fade = raw < 0.72 ? 1 : Math.max(0, 1 - (raw - 0.72) / 0.28);
        const bandHeight = 44 + 76 * progress;

        // Soft luminous trailing wash
        const grad = ctx.createLinearGradient(0, currentY, 0, currentY + bandHeight);
        grad.addColorStop(0, `rgba(${primaryRgb}, ${(0.34 * fade).toFixed(3)})`);
        grad.addColorStop(0.35, `rgba(${secondaryRgb}, ${(0.18 * fade).toFixed(3)})`);
        grad.addColorStop(1, `rgba(${secondaryRgb}, 0)`);

        ctx.save();
        ctx.beginPath();
        const curveDip = 14 * (1 - progress * 0.65);
        ctx.moveTo(currentLeft, currentY + curveDip);
        ctx.quadraticCurveTo(
          currentLeft + currentWidth * 0.5,
          currentY - curveDip,
          currentRight,
          currentY + curveDip,
        );
        ctx.lineTo(currentRight, currentY + bandHeight);
        ctx.lineTo(currentLeft, currentY + bandHeight);
        ctx.closePath();
        ctx.fillStyle = grad;
        ctx.fill();

        // Crisp refractive leading edge
        ctx.beginPath();
        ctx.moveTo(currentLeft, currentY + curveDip);
        ctx.quadraticCurveTo(
          currentLeft + currentWidth * 0.5,
          currentY - curveDip,
          currentRight,
          currentY + curveDip,
        );
        ctx.lineWidth = 2.5;
        ctx.strokeStyle = `rgba(${primaryRgb}, ${(0.68 * fade).toFixed(3)})`;
        ctx.stroke();
        ctx.restore();

        if (raw < 1) {
          rafRef.current = requestAnimationFrame(tick);
        } else {
          ctx.clearRect(0, 0, vw, vh);
          rafRef.current = null;
        }
      };

      rafRef.current = requestAnimationFrame(tick);
    },
  }));

  return <canvas ref={canvasRef} aria-hidden="true" className={cn(styles.waveCanvas)} />;
}
