import styles from "./sections.module.css";

interface LandingSectionsProps {
  /** Scrolls back to the chat and focuses its field. */
  readonly onTryGuestFlow: () => void;
}

// Example data for the demo building, labelled as such on the page.
const STATS = [
  { value: "9", label: "Apartments in the demo building" },
  { value: "14", label: "Guest reports" },
  { value: "6", label: "Tickets opened" },
  { value: "8", label: "Reports joined to an open ticket" },
  { value: "41\u00a0min", label: "Average time from report to technician" },
  { value: "0", label: "Key-box codes shown without 2FA" },
] as const;

/** Below the split view: what Spare Key does for each person on a ticket, example numbers and the two ways in. */
export function LandingSections({ onTryGuestFlow }: LandingSectionsProps) {
  return (
    <div className={styles.sections}>
      <section className={styles.manifesto} aria-label="What Spare Key does">
        <p>
          Guests know what is broken.{" "}
          <span>Spare Key finds where it starts and who can fix it.</span>
        </p>
      </section>

      <section className={styles.container} aria-labelledby="roles-heading">
        <h2 id="roles-heading" className={styles.srOnly}>
          Who uses Spare Key
        </h2>
        <div className={styles.features}>
          <article className={styles.feature} aria-labelledby="feature-guest">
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

          <article className={styles.feature} aria-labelledby="feature-operator">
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

          <article className={styles.feature} aria-labelledby="feature-technician">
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
        <span className={styles.tag}>Example data</span>
        <h2 id="stats-heading" className={styles.sectionTitle}>
          A demo week at Torstrasse 112
        </h2>
        <ul className={styles.stats}>
          {STATS.map((stat) => (
            <li key={stat.label} className={styles.stat}>
              <span className={styles.statValue}>{stat.value}</span>
              <span className={styles.statLabel}>{stat.label}</span>
            </li>
          ))}
        </ul>
      </section>

      <section className={`${styles.container} ${styles.ctas}`} aria-label="Try Spare Key">
        <article className={styles.cta} aria-labelledby="cta-guest">
          <h2 id="cta-guest" className={styles.ctaTitle}>
            Staying in the demo building?
          </h2>
          <p className={styles.ctaBody}>
            Mark what is broken and send it. The reply shows the ticket your report joined.
          </p>
          <button type="button" className={styles.button} onClick={onTryGuestFlow}>
            Try the guest flow
          </button>
        </article>
        <article className={styles.cta} aria-labelledby="cta-operator">
          <h2 id="cta-operator" className={styles.ctaTitle}>
            Running the building?
          </h2>
          <p className={styles.ctaBody}>
            The operator board lists every open ticket with the units it covers.
          </p>
          {/* A plain link until the /ops route (PR #54) is on main; then a typed router Link. */}
          <a className={styles.button} href="/ops">
            Open the operator board
          </a>
        </article>
      </section>
    </div>
  );
}
