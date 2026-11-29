import { Link } from "@tanstack/react-router";
import { RollingNumber } from "@/components/motion/rolling-number";
import { reveal } from "@/components/motion/reveal";
import { ScrollWords } from "@/components/motion/scroll-words";
import styles from "./sections.module.css";

interface Stat {
  readonly value: number;
  readonly suffix?: string;
  readonly label: string;
}

// Example data for the demo building, labelled as such on the page.
const STATS: readonly Stat[] = [
  { value: 9, label: "Apartments in the demo building" },
  { value: 14, label: "Guest reports" },
  { value: 6, label: "Tickets opened" },
  { value: 8, label: "Reports joined to an open ticket" },
  { value: 41, suffix: "min", label: "Average time from report to technician" },
  { value: 0, label: "Key-box codes shown without 2FA" },
];

/** Below the split view: what Spare Key does for each person on a ticket, example numbers and the two ways in. */
export function LandingSections() {
  return (
    <div className={styles.sections}>
      <section className={styles.manifesto} aria-label="What Spare Key does">
        <ScrollWords
          className={styles.manifestoText}
          lines={[
            "Guests know what is broken.",
            "Spare Key finds where it starts and who can fix it.",
          ]}
        />
      </section>

      <section className={styles.container} aria-labelledby="roles-heading">
        <h2 id="roles-heading" className={styles.srOnly}>
          Who uses Spare Key
        </h2>
        <div className={styles.features}>
          <article ref={reveal} className={styles.feature} aria-labelledby="feature-guest">
            <div className={styles.featureText}>
              <span className={styles.tag}>Guest</span>
              <h3 id="feature-guest" className={styles.featureTitle}>
                Say what broke. Show where.
              </h3>
              <p className={styles.featureBody}>
                Write it in your own words or use the microphone.
                <br />
                Open the apartment in the 3D building and tap the part that is not working.
              </p>
            </div>
            <div className={styles.media} aria-hidden="true">
              <div className={styles.mock}>
                <p className={styles.mockBubble}>The shower has been cold since this morning</p>
                <p className={styles.mockChip}>
                  <span className={styles.mockDot} />
                  Riser in Unit 4<span className={styles.mockMuted}>Not working</span>
                </p>
              </div>
            </div>
          </article>

          <article ref={reveal} className={styles.feature} aria-labelledby="feature-operator">
            <div className={styles.featureText}>
              <span className={styles.tag}>Operator</span>
              <h3 id="feature-operator" className={styles.featureTitle}>
                One fault. One ticket.
              </h3>
              <p className={styles.featureBody}>
                When a shared riser fails, every apartment on it reports a cold shower.
                <br />
                Spare Key puts those reports on one ticket and shows its units on a live board.
              </p>
            </div>
            <div className={styles.media} aria-hidden="true">
              <div className={styles.mock}>
                <span className={styles.tag}>Building ticket</span>
                <p className={styles.mockTitle}>One ticket for Units 4 and 7</p>
                <dl className={styles.mockList}>
                  <div>
                    <dt>Reports</dt>
                    <dd>2</dd>
                  </div>
                  <div>
                    <dt>Technician</dt>
                    <dd>Lukas Brenner</dd>
                  </div>
                </dl>
              </div>
            </div>
          </article>

          <article ref={reveal} className={styles.feature} aria-labelledby="feature-technician">
            <div className={styles.featureText}>
              <span className={styles.tag}>Technician</span>
              <h3 id="feature-technician" className={styles.featureTitle}>
                The job first. Then the key.
              </h3>
              <p className={styles.featureBody}>
                The job card names the part and the units on the ticket.
                <br />
                The key-box code appears once you confirm the second sign-in step.
              </p>
            </div>
            <div className={styles.media} aria-hidden="true">
              <div className={styles.mock}>
                <p className={styles.mockTitle}>Hot-water riser, Units 4 and 7</p>
                <dl className={styles.mockList}>
                  <div>
                    <dt>Key box, Unit 4</dt>
                    <dd className={styles.mockCode}>&bull;&bull;&bull;&bull;</dd>
                  </div>
                  <div>
                    <dt>To show the code</dt>
                    <dd>Enter your authenticator code</dd>
                  </div>
                </dl>
              </div>
            </div>
          </article>
        </div>
      </section>

      <section className={styles.container} aria-labelledby="stats-heading">
        <div ref={reveal} className={styles.sectionHead}>
          <span className={styles.tag}>Example data</span>
          <h2 id="stats-heading" className={styles.sectionTitle}>
            A demo week at Torstrasse 112
          </h2>
        </div>
        <ul className={styles.stats}>
          {STATS.map((stat) => (
            <li key={stat.label} className={styles.stat}>
              <span className={styles.statValue}>
                <RollingNumber value={stat.value} suffix={stat.suffix} />
              </span>
              <span className={styles.statLabel}>{stat.label}</span>
            </li>
          ))}
        </ul>
      </section>

      <section
        ref={reveal}
        className={`${styles.container} ${styles.ctas}`}
        aria-label="Try Spare Key"
      >
        <article className={styles.cta} aria-labelledby="cta-guest">
          <h2 id="cta-guest" className={styles.ctaTitle}>
            Staying in the demo building?
          </h2>
          <p className={styles.ctaBody}>
            Tell SpareKey what broke, then follow a cold shower from the report to the fix.
          </p>
          <Link className={styles.button} to="/guest">
            Try the guest flow
          </Link>
        </article>
        <article className={styles.cta} aria-labelledby="cta-operator">
          <h2 id="cta-operator" className={styles.ctaTitle}>
            Running the building?
          </h2>
          <p className={styles.ctaBody}>
            The Hausmeister view lights every flat with an open ticket, in 3D.
          </p>
          <Link className={styles.button} to="/hausmeister">
            Open the Hausmeister view
          </Link>
        </article>
      </section>
    </div>
  );
}
