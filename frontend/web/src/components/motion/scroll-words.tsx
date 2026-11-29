import { Fragment, useEffect, useRef } from "react";
import { prefersReducedMotion } from "./reveal";
import styles from "./motion.module.css";

interface ScrollWordsProps {
  /** Each line starts on its own row. */
  readonly lines: readonly string[];
  readonly className?: string | undefined;
}

/** Where the paragraph's top is when the first word inks, and when the last one does, as a share of the screen. */
const START = 0.9;
const END = 0.35;

/**
 * A statement whose words turn from grey to ink as it scrolls up the screen, as arbio.com's manifesto does. The scroll
 * position only picks how many words are ink; nothing is pinned or slowed down. Reduced motion shows it all in ink.
 */
export function ScrollWords({ lines, className }: ScrollWordsProps) {
  const ref = useRef<HTMLParagraphElement | null>(null);

  useEffect(() => {
    const paragraph = ref.current;
    if (!paragraph || prefersReducedMotion()) return;
    const words = Array.from(paragraph.querySelectorAll<HTMLElement>("[data-word]"));
    let frame = 0;
    const paint = () => {
      frame = 0;
      const screen = window.innerHeight;
      const top = paragraph.getBoundingClientRect().top;
      const progress = Math.min(1, Math.max(0, (START * screen - top) / ((START - END) * screen)));
      const inked = Math.round(progress * words.length);
      words.forEach((word, index) => word.toggleAttribute("data-inked", index < inked));
    };
    const schedule = () => {
      frame ||= requestAnimationFrame(paint);
    };
    paragraph.dataset.scrollWords = "";
    paint();
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      delete paragraph.dataset.scrollWords;
    };
  }, []);

  return (
    <p ref={ref} className={`${styles.words} ${className ?? ""}`}>
      {lines.map((line) => (
        <span key={line} className={styles.line}>
          {line.split(" ").map((word, index) => (
            // Keyed by position: the same word can occur twice in a line.
            <Fragment key={index}>
              {index > 0 ? " " : null}
              <span className={styles.word} data-word>
                {word}
              </span>
            </Fragment>
          ))}
        </span>
      ))}
    </p>
  );
}
