import { useEffect, useRef, useState } from "react";
import { prefersReducedMotion } from "./reveal";
import styles from "./motion.module.css";

const REEL = ["0", "1", "2", "3", "4", "5", "6", "7", "8", "9"] as const;

interface RollingNumberProps {
  /** A whole number of zero or more. */
  readonly value: number;
  /** A unit after the number, such as "min". */
  readonly suffix?: string | undefined;
}

/**
 * A number that rolls up from 0, one reel per digit, the first time it is on screen. Each reel moves with a CSS
 * transform picked by its `data-digit` attribute, so nothing writes styles at run time (NumberFlow injects a <style>
 * the production CSP blocks). Screen readers read the final value; reduced motion shows it from the first render.
 */
export function RollingNumber({ value, suffix }: RollingNumberProps) {
  const ref = useRef<HTMLSpanElement | null>(null);
  const [rolled, setRolled] = useState(prefersReducedMotion);
  const digits = String(value);

  useEffect(() => {
    const element = ref.current;
    if (rolled || !element) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        setRolled(true);
        observer.disconnect();
      },
      { threshold: 0.6 },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [rolled]);

  return (
    <span ref={ref} className={styles.number} data-rolled={rolled || undefined}>
      <span className={styles.srOnly}>{suffix ? `${digits} ${suffix}` : digits}</span>
      <span className={styles.digits} aria-hidden="true">
        {Array.from(digits, (digit, position) => (
          // Keyed by position: the third reel is always the third digit.
          <span key={position} className={styles.reel} data-digit={rolled ? digit : "0"}>
            <span className={styles.strip}>
              {REEL.map((face) => (
                <span key={face}>{face}</span>
              ))}
            </span>
          </span>
        ))}
        {suffix ? <span className={styles.suffix}>{suffix}</span> : null}
      </span>
    </span>
  );
}
