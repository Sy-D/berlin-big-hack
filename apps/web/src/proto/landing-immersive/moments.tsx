import { Mic } from "lucide-react";
import styles from "./landing.module.css";

/** Guest A reports by voice. The assistant asks one question and names the owner. */
export function GuestReport() {
  return (
    <figure className={`${styles.card} ${styles.moment}`}>
      <figcaption className={`${styles.cardHead} ${styles.eyebrow}`}>
        <span>Guest · Unit 4</span>
        <span>09:12</span>
      </figcaption>
      <div className={styles.cardBody}>
        <p className={`${styles.bubble} ${styles.bubbleGuest} ${styles.bubbleVoice}`}>
          <Mic aria-hidden="true" />
          <span>
            <span className="sr-only">Voice message: </span>There’s no hot water.
          </span>
        </p>
        <p className={styles.bubble}>
          I have your booking for unit 4. Is it cold at every tap, or only in the shower?
        </p>
        <p className={`${styles.bubble} ${styles.bubbleGuest}`}>Every tap.</p>
      </div>
      <p className={styles.status}>Maintenance owns it. Next update by 10:00.</p>
    </figure>
  );
}

/** Guest B, one floor up. The answer comes from the ticket that already exists. */
export function SecondReport() {
  return (
    <figure className={`${styles.card} ${styles.moment}`}>
      <figcaption className={`${styles.cardHead} ${styles.eyebrow}`}>
        <span>Guest · Unit 7</span>
        <span>09:52</span>
      </figcaption>
      <div className={styles.cardBody}>
        <p className={`${styles.bubble} ${styles.bubbleGuest}`}>The shower is cold.</p>
        <p className={styles.bubble}>
          The team already knows about a hot-water fault in your building. A technician is on the
          way.
        </p>
      </div>
      <p className={styles.status}>Linked to the open ticket. Next update by 10:30.</p>
    </figure>
  );
}

/** The operator's card after the scope widened, with the reason on it. */
export function BoardCard() {
  return (
    <figure className={`${styles.card} ${styles.moment}`}>
      <figcaption className={`${styles.cardHead} ${styles.eyebrow}`}>
        <span>Ticket · Hot water</span>
        <span>09:52</span>
      </figcaption>
      <div className={styles.cardBody}>
        <p className={styles.ticketTitle}>No hot water</p>
        <p className={styles.scope}>
          <span className="sr-only">Scope changed from</span>
          <s>Unit</s>
          <span aria-hidden="true">→</span>
          <span className="sr-only">to</span>
          <b>Building</b>
        </p>
        <dl className={styles.facts}>
          <dt>Owner</dt>
          <dd>Maintenance, building team</dd>
          <dt>Affects</dt>
          <dd>Units 4 and 7, riser R1</dd>
          <dt>Guests</dt>
          <dd>Each has a next update time</dd>
        </dl>
      </div>
      <p className={styles.because}>
        <b>because</b> 2 cases, same building, 40 min
      </p>
    </figure>
  );
}

/** What is marked on the technician's view of the apartment. */
export function MarkedPlaces() {
  return (
    <ul className={`${styles.legend} ${styles.moment}`}>
      <li>
        <b>Riser R1</b>
        <span>Bathroom, north wall</span>
      </li>
      <li>
        <b>Stopcock</b>
        <span>Red lever below the riser</span>
      </li>
      <li>
        <b>Key box</b>
        <span>Beside the front door</span>
      </li>
    </ul>
  );
}

/** The technician's checklist, taken from the playbook. */
export function TechnicianSteps() {
  return (
    <figure className={`${styles.card} ${styles.moment}`}>
      <figcaption className={`${styles.cardHead} ${styles.eyebrow}`}>
        <span>Job · Riser R1</span>
        <span>Step 2 of 3</span>
      </figcaption>
      <ol className={styles.checklist}>
        <li data-state="done">
          <b>
            <span className="sr-only">Done: </span>Collect the key
          </b>
          <span>Key box beside the front door</span>
        </li>
        <li data-state="now" aria-current="step">
          <b>Close the stopcock</b>
          <span>Red lever on the bathroom’s north wall</span>
        </li>
        <li>
          <b>Check the riser pressure</b>
          <span>Plant room, basement</span>
        </li>
      </ol>
      <p className={styles.because}>
        <b>key-box code</b> shown for 60 s after a second factor
      </p>
    </figure>
  );
}
