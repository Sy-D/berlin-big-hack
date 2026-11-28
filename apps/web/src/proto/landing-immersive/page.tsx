import { Link } from "@tanstack/react-router";
import { ArrowDown, KeyRound } from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { europe } from "./europe";
import { mapView, sceneState, settle, timelinePosition, type Step } from "./journey";
import { BoardCard, GuestReport, MarkedPlaces, SecondReport, TechnicianSteps } from "./moments";
import styles from "./landing.module.css";
import type { LandingScene } from "./scene";

const wideViewport = "(min-width: 56.25rem)";
/** Empty Atlantic added on the left of the map on wide screens, in map units. */
const MAP_INSET = 16;
const stageProperties = ["--map-x", "--map-y", "--map-zoom", "--map-opacity", "--scrim"] as const;

function subscribeToWidth(onChange: () => void) {
  const query = window.matchMedia(wideViewport);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

let webgl: boolean | undefined;
function supportsWebGL() {
  webgl ??= document.createElement("canvas").getContext("webgl2") !== null;
  return webgl;
}

function Still({
  src,
  alt,
  width = 960,
  height = 720,
}: {
  src: string;
  alt: string;
  width?: number;
  height?: number;
}) {
  return (
    <img
      className={styles.still}
      src={src}
      alt={alt}
      width={width}
      height={height}
      loading="lazy"
      decoding="async"
    />
  );
}

function Panel({
  step,
  eyebrow,
  title,
  still,
  children,
}: {
  step: Step;
  eyebrow: string;
  title: string;
  still?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className={styles.step} data-step={step} id={step} aria-labelledby={`${step}-title`}>
      <div className={styles.panel}>
        {still}
        <p className={styles.eyebrow}>{eyebrow}</p>
        <h2 className={styles.h2} id={`${step}-title`}>
          {title}
        </h2>
        {children}
      </div>
    </section>
  );
}

export default function LandingImmersive() {
  const wide = useSyncExternalStore(
    subscribeToWidth,
    () => window.matchMedia(wideViewport).matches,
  );
  const [sceneFailed, setSceneFailed] = useState(false);
  const [sceneReady, setSceneReady] = useState(false);
  // Phones and browsers without WebGL get the same story with PNG stills.
  const immersive = wide && !sceneFailed && supportsWebGL();

  const journey = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const unit4Label = useRef<HTMLParagraphElement>(null);
  const unit7Label = useRef<HTMLParagraphElement>(null);
  const faultLabel = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    const stageElement = stage.current;
    const journeyElement = journey.current;
    if (!stageElement || !journeyElement) return;

    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    let scene: LandingScene | undefined;
    let cancelled = false;
    let size = { width: 1, height: 1 };
    let berlin = { x: 0, y: 0 };
    let stepCentres: number[] = [];
    // Starts where the page is scrolled to, so a reload mid-journey does not replay the zoom.
    let shown = Number.NaN;
    let lastFrame = 0;
    let frameRequest = 0;
    let drawn: number | undefined;

    const requestFrame = () => {
      frameRequest ||= requestAnimationFrame(drawFrame);
    };

    const drawFrame = (now: number) => {
      frameRequest = 0;
      const target = timelinePosition(stepCentres, window.scrollY + window.innerHeight / 2);
      if (reducedMotion.matches) {
        // Static frames with instant cuts: the picture jumps from one step to the next.
        shown = Math.round(target);
        lastFrame = 0;
      } else {
        // A short lag smooths wheel steps. The camera still follows the scroll position 1:1.
        // It uses real elapsed time, so a slow renderer catches up in a few frames.
        const elapsed = lastFrame ? Math.min(250, now - lastFrame) : 16;
        if (Number.isNaN(shown)) shown = target;
        shown += (target - shown) * (1 - Math.exp(-elapsed / 90));
        if (Math.abs(target - shown) < 0.0005) shown = target;
        lastFrame = shown === target ? 0 : now;
        if (lastFrame) requestFrame();
      }
      const position = reducedMotion.matches ? shown : settle(shown);
      if (position === drawn) return;
      drawn = position;
      const view = mapView(position, berlin);
      const { style } = stageElement;
      style.setProperty("--map-x", `${view.shift.x * size.width}px`);
      style.setProperty("--map-y", `${view.shift.y * size.height}px`);
      style.setProperty("--map-zoom", String(view.zoom));
      style.setProperty("--map-opacity", String(view.opacity));
      style.setProperty("--scrim", String(sceneState(position).scrim));
      scene?.render(position, berlin);
    };

    /** Draws now, even when the position has not changed: after a resize or when the scene arrives. */
    const redraw = () => {
      drawn = undefined;
      drawFrame(performance.now());
    };

    const measure = () => {
      // Berlin's place depends on how the map is cropped, so read it from the dot at rest.
      for (const property of stageProperties) stageElement.style.removeProperty(property);
      const frame = stageElement.getBoundingClientRect();
      const dot = stageElement.querySelector("[data-berlin]")?.getBoundingClientRect();
      const x = dot ? dot.left + dot.width / 2 - frame.left : frame.width / 2;
      const y = dot ? dot.top + dot.height / 2 - frame.top : frame.height / 2;
      stageElement.style.setProperty("--berlin-x", `${x}px`);
      stageElement.style.setProperty("--berlin-y", `${y}px`);
      size = { width: frame.width, height: frame.height };
      berlin = { x: x / frame.width - 0.5, y: y / frame.height - 0.5 };
      stepCentres = Array.from(journeyElement.querySelectorAll("[data-step]"), (step) => {
        const { top, height } = step.getBoundingClientRect();
        return top + window.scrollY + height / 2;
      });
      scene?.resize();
      // Draw in the same frame, so a resize never shows the map at rest.
      if (immersive) redraw();
    };

    const resizeObserver = new ResizeObserver(measure);
    resizeObserver.observe(journeyElement);
    measure();
    if (!immersive) return () => resizeObserver.disconnect();

    window.addEventListener("scroll", requestFrame, { passive: true });
    reducedMotion.addEventListener("change", requestFrame);
    const canvasElement = canvas.current;
    const labels = {
      unit4: unit4Label.current,
      unit7: unit7Label.current,
      fault: faultLabel.current,
    };
    if (canvasElement && labels.unit4 && labels.unit7 && labels.fault) {
      const { unit4, unit7, fault } = labels;
      void import("./scene")
        .then(({ createLandingScene }) =>
          createLandingScene(canvasElement, { unit4, unit7, fault }),
        )
        .then(
          (created) => {
            if (cancelled) return created.dispose();
            scene = created;
            setSceneReady(true);
            redraw();
          },
          () => {
            if (!cancelled) setSceneFailed(true);
          },
        );
    }

    return () => {
      cancelled = true;
      resizeObserver.disconnect();
      window.removeEventListener("scroll", requestFrame);
      reducedMotion.removeEventListener("change", requestFrame);
      cancelAnimationFrame(frameRequest);
      scene?.dispose();
      setSceneReady(false);
      for (const property of stageProperties) stageElement.style.removeProperty(property);
    };
  }, [immersive]);

  return (
    <div className={styles.root} data-mode={immersive ? "immersive" : "stills"}>
      <header className={styles.nav}>
        <span className={styles.wordmark}>
          <KeyRound aria-hidden="true" />
          Spare Key
        </span>
        <Link to="/" className={`${styles.button} ${styles.buttonQuiet}`}>
          Open the app
        </Link>
      </header>

      <main>
        <div className={styles.journey} ref={journey}>
          <div className={styles.stage} ref={stage} data-scene={sceneReady ? "ready" : "loading"}>
            <svg
              className={styles.map}
              // Wide screens crop the map and push Europe right, clear of the headline.
              viewBox={`${immersive ? -MAP_INSET : 0} 0 ${europe.width} ${europe.height}`}
              preserveAspectRatio={immersive ? "xMidYMid slice" : "xMidYMin meet"}
              role="img"
              aria-label="Dot map of Europe with Berlin marked"
            >
              <path className={styles.mapDots} d={europe.dots} />
              <circle
                className={styles.mapRing}
                cx={europe.berlin.x}
                cy={europe.berlin.y}
                r="1.7"
              />
              <circle
                className={styles.mapDot}
                data-berlin
                cx={europe.berlin.x}
                cy={europe.berlin.y}
                r="0.45"
              />
            </svg>
            {immersive && <canvas className={styles.canvas} ref={canvas} aria-hidden="true" />}
            <div className={styles.scrim} />
            <p className={styles.marker} aria-hidden="true">
              <b>Berlin</b>
              One building, nine apartments
            </p>
            {immersive && (
              <div aria-hidden="true">
                <p className={styles.label} data-label="unit4" ref={unit4Label}>
                  <span>
                    Unit 4 <b>09:12</b>
                  </span>
                </p>
                <p className={styles.label} data-label="unit7" ref={unit7Label}>
                  <span>
                    Unit 7 <b>09:52</b>
                  </span>
                </p>
                <p className={styles.label} data-label="fault" ref={faultLabel}>
                  <span>Stopcock</span>
                </p>
                <p className={styles.loading}>Loading the building…</p>
              </div>
            )}
          </div>

          <div className={styles.steps}>
            <section
              className={`${styles.step} ${styles.hero}`}
              data-step="europe"
              aria-labelledby="hero-title"
            >
              <div className={styles.heroCopy}>
                <p className={styles.eyebrow}>For Arbio’s furnished apartments</p>
                <h1 className={styles.h1} id="hero-title">
                  <span>No hot water in unit 4.</span> <span>Someone already owns it.</span>
                </h1>
                <p className={styles.lede}>
                  A guest reports a problem by voice or chat. Spare Key runs your playbook, opens
                  one ticket and names one owner. When a neighbour reports the same fault, that
                  ticket grows to cover the building.
                </p>
                <div className={styles.actions}>
                  <a className={`${styles.button} ${styles.buttonPrimary}`} href="#report">
                    Follow one report
                    <ArrowDown aria-hidden="true" />
                  </a>
                </div>
              </div>
            </section>

            <Panel
              step="report"
              eyebrow="09:12 · Unit 4"
              title="The report takes one sentence."
              still={
                immersive ? null : (
                  <Still
                    src="/proto/landing-immersive/building-report.png"
                    width={980}
                    height={952}
                    alt="Cutaway of a three-storey building with nine apartments. Unit 4 on the middle floor is highlighted."
                  />
                )
              }
            >
              <p className={styles.lede}>
                The guest says it or types it. Spare Key knows the booking, so it asks one question
                and runs the first check your playbook allows. The check fails. Now there is a
                ticket, and the ticket has an owner.
              </p>
              <GuestReport />
            </Panel>

            <Panel
              step="riser"
              eyebrow="09:52 · Unit 7"
              title="The second report joins the first."
              still={
                immersive ? null : (
                  <Still
                    src="/proto/landing-immersive/building-riser.png"
                    width={980}
                    height={952}
                    alt="The same building with its floors pulled apart. A lit pipe runs through units 1, 4 and 7. Units 4 and 7 are highlighted."
                  />
                )
              }
            >
              <p className={styles.lede}>
                One floor up, the shower is cold as well. Units 4 and 7 share a hot-water riser, so
                Spare Key links the two cases. The second guest gets an answer at once, and the team
                does not get a duplicate.
              </p>
              <SecondReport />
            </Panel>

            <Panel step="ticket" eyebrow="Operator board" title="One ticket, now for the building.">
              <p className={styles.lede}>
                The scope changes from one apartment to the building. The owner stays the same. The
                reason is on the card in one line, so nobody has to guess why the system did it.
              </p>
              <BoardCard />
            </Panel>

            <Panel
              step="unit"
              eyebrow="Technician · Unit 4"
              title="The job opens on the place."
              still={
                immersive ? null : (
                  <Still
                    src="/models/apartment_unit.png"
                    alt="Cutaway of the furnished apartment: living room, kitchen, hall, bathroom and bedroom."
                  />
                )
              }
            >
              <p className={styles.lede}>
                The technician sees the apartment, not a ticket number. The parts that matter for
                this fault are marked.
              </p>
              <MarkedPlaces />
            </Panel>

            <Panel
              step="fault"
              eyebrow="Technician · Bathroom"
              title="Then the steps, in order."
              still={
                immersive ? null : (
                  <Still
                    src="/models/apartment_fault_bathroom.png"
                    alt="Close view of the bathroom. A copper riser runs up the north wall, with a red stopcock lever beside the basin."
                  />
                )
              }
            >
              <p className={styles.lede}>
                The checklist comes from the same playbook that answered the guest. The key-box code
                appears only after a second factor, and the event is logged.
              </p>
              <TechnicianSteps />
            </Panel>
          </div>
        </div>

        <section className={styles.section} aria-labelledby="roles-title">
          <div className={styles.sectionInner}>
            <h2 className={styles.h2Large} id="roles-title">
              Three people, one ticket.
            </h2>
            <ul className={styles.roles}>
              <li>
                <p className={styles.eyebrow}>Guest</p>
                <h3>Knows when the next update comes.</h3>
                <p>One line with a time. No ticket number, and no need to tell the story twice.</p>
              </li>
              <li>
                <p className={styles.eyebrow}>Operator</p>
                <h3>Knows who owns what.</h3>
                <p>Every ticket has an owner, a scope and the reason for each automatic change.</p>
              </li>
              <li>
                <p className={styles.eyebrow}>Technician</p>
                <h3>Knows where to go.</h3>
                <p>The fault on a picture of the apartment, the way in, and the steps in order.</p>
              </li>
            </ul>
          </div>
        </section>

        <section className={styles.section} aria-labelledby="rules-title">
          <div className={`${styles.sectionInner} ${styles.rules}`}>
            <div className={styles.rulesIntro}>
              <h2 className={styles.h2Large} id="rules-title">
                Four rules it keeps.
              </h2>
              <p className={styles.lede}>
                Automation in someone’s home needs limits. These four are part of the engine.
              </p>
            </div>
            <ol className={styles.rulesList}>
              <li>
                <h3>It never invents a step.</h3>
                <p>
                  The model chooses from the steps your playbook allows. Arrival times, door codes
                  and credits come from the database.
                </p>
              </li>
              <li>
                <h3>Every automatic change says why.</h3>
                <p>
                  Each change keeps the event that caused it and one line that starts with
                  “because”. A link between two cases can be undone.
                </p>
              </li>
              <li>
                <h3>A door code needs a second factor.</h3>
                <p>
                  Before a key-box code is shown, the person confirms on the phone number from the
                  booking. Staff confirm with an authenticator app.
                </p>
              </li>
              <li>
                <h3>The playbook is tested before it goes live.</h3>
                <p>
                  Every example case is a test. A new version cannot go live while one fails, and a
                  replay shows which outcomes would change.
                </p>
              </li>
            </ol>
          </div>
        </section>

        <section className={styles.section} aria-labelledby="closing-title">
          <div className={`${styles.sectionInner} ${styles.closing}`}>
            <div className={styles.closingCopy}>
              <h2 className={styles.h2Large} id="closing-title">
                From guest problem to fixed.
              </h2>
              <p className={styles.lede}>
                Spare Key is built for the Arbio track at Berlin Big Hack. The building, the guests
                and the times on this page are an example.
              </p>
              <Link to="/" className={`${styles.button} ${styles.buttonPrimary}`}>
                Open the app
              </Link>
            </div>
            <img
              src="/models/apartment_technician_entrance.png"
              alt="The apartment’s front door, with the key box on the wall beside it."
              width={960}
              height={720}
              loading="lazy"
              decoding="async"
            />
          </div>
        </section>
      </main>

      <footer className={styles.footer}>
        <span>Spare Key</span>
        <span>Example data. The building layout is illustrative.</span>
      </footer>
    </div>
  );
}
