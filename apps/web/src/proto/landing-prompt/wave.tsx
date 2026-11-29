import { useImperativeHandle, useRef, type Ref } from "react";
import styles from "./landing.module.css";

export type WaveHandle = { play: (source: DOMRect) => void };

const duration = 1300;
const ease = "cubic-bezier(0.22, 1, 0.36, 1)";

/**
 * A wave of brass light that leaves the composer's bottom edge, widens to the full window and
 * runs off its top edge. The front is a stylesheet gradient; the travel is a Web Animation on
 * `transform` and `opacity`, which the CSP does not treat as inline style. Callers skip it under
 * reduced motion, where the cards crossfade instead.
 */
export function WaveLayer({ ref }: { ref: Ref<WaveHandle> }) {
  const front = useRef<HTMLDivElement>(null);

  useImperativeHandle(
    ref,
    () => ({
      play(source) {
        const element = front.current;
        if (!element) return;
        // The band is wider than the window, so its curved front still spans it at the top.
        // Its front sits at about 92% of the band's half-width, hence the 0.92.
        const height = element.offsetHeight;
        const narrow = source.width / (element.offsetWidth * 0.92);
        const centre = source.left + source.width / 2 - innerWidth / 2;
        // The band's bottom edge starts on the composer's bottom edge, as wide as the composer.
        const start = `translate(${centre}px, ${source.bottom - height}px) scale(${narrow}, 0.3)`;
        const middle = `translate(${centre * 0.4}px, ${source.top * 0.5 - height * 0.3}px) scale(${0.45 + narrow * 0.55}, 0.8)`;
        const end = `translate(0px, ${-height * 0.4}px) scale(1, 1.1)`;
        element.getAnimations().forEach((animation) => animation.cancel());
        element.animate(
          [
            { transform: start, opacity: 0 },
            { transform: start, opacity: 1, offset: 0.08, easing: "cubic-bezier(0.5, 0, 0.3, 1)" },
            { transform: middle, opacity: 1, offset: 0.5, easing: ease },
            { transform: end, opacity: 0 },
          ],
          { duration },
        );
      },
    }),
    [],
  );

  return (
    <div aria-hidden className={styles.waveLayer}>
      <div ref={front} className={styles.waveFront} />
    </div>
  );
}
