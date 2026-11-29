import { Link } from "@tanstack/react-router";
import {
  type ReactNode,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { prefersReducedMotion, reveal } from "@/components/motion/reveal";
import type { SceneView, SplitScene } from "@/landing/scene";
import styles from "./guest.module.css";

const KEY_BOX_SECONDS = 60;
const wideQuery = "(min-width: 60rem)";
const STORY_UNITS = ["4", "7"] as const;

function subscribeToWidth(onChange: () => void) {
  const query = matchMedia(wideQuery);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

let webgl: boolean | undefined;
function supportsWebGL() {
  webgl ??= document.createElement("canvas").getContext("webgl2") !== null;
  return webgl;
}

type Step = "two-reports" | "stopcock" | "confirm";
type GuestAnswer = "pending" | "yes" | "no";

const BOTH_ON_RISER = {
  marks: [],
  litUnits: [
    { unitId: "4", role: "affected" },
    { unitId: "7", role: "affected" },
  ],
  riserLit: true,
  focusUnitId: null,
} as const satisfies Omit<SceneView, "reducedMotion">;

/** What the pinned building shows for each panel. The scene is the landing page's, driven through its public view. */
function viewFor(step: Step, answer: GuestAnswer): Omit<SceneView, "reducedMotion"> {
  if (step === "stopcock") {
    return {
      marks: [{ part: { kind: "stopcock", unitId: "4" }, status: "broken" }],
      litUnits: [{ unitId: "4", role: "affected" }],
      riserLit: true,
      focusUnitId: "4",
    };
  }
  if (step === "confirm" && answer === "yes") {
    return { marks: [], litUnits: [], riserLit: false, focusUnitId: null };
  }
  return BOTH_ON_RISER;
}

/**
 * The building story under the hero: Units 4 and 7 on one riser, the stopcock and the 60-second key box, and the
 * guest's confirmation. On wide screens with WebGL 2 the building stays pinned beside the panels and follows the panel
 * in the middle of the screen; elsewhere each panel shows a still.
 */
export function Story() {
  const wide = useSyncExternalStore(subscribeToWidth, () => matchMedia(wideQuery).matches);
  const [failed, setFailed] = useState(false);
  const [ready, setReady] = useState(false);
  const [step, setStep] = useState<Step>("two-reports");
  const [answer, setAnswer] = useState<GuestAnswer>("pending");
  const immersive = wide && !failed && supportsWebGL();

  const panelsRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const labelsRef = useRef<HTMLDivElement | null>(null);
  const sceneRef = useRef<SplitScene | null>(null);
  const showView = useEffectEvent((scene: SplitScene) =>
    scene.update({ ...viewFor(step, answer), reducedMotion: prefersReducedMotion() }),
  );

  // The panel across the middle of the screen is the one the building shows.
  useEffect(() => {
    const panels = panelsRef.current;
    if (!panels) return;
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries.find((candidate) => candidate.isIntersecting);
        const next = entry?.target instanceof HTMLElement ? entry.target.dataset.step : undefined;
        if (next === "two-reports" || next === "stopcock" || next === "confirm") setStep(next);
      },
      { rootMargin: "-45% 0px -45% 0px" },
    );
    for (const panel of panels.querySelectorAll("[data-step]")) observer.observe(panel);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    const labelBox = labelsRef.current;
    if (!immersive || !canvas || !labelBox) return;
    let cancelled = false;
    const labels = new Map(
      Array.from(labelBox.querySelectorAll<HTMLElement>("[data-unit]"), (label) => [
        label.dataset.unit ?? "",
        label,
      ]),
    );
    const observer = new ResizeObserver(() => sceneRef.current?.resize());
    observer.observe(canvas);
    void import("@/landing/scene")
      .then(({ createSplitScene }) => createSplitScene(canvas, labels))
      .then(
        (created) => {
          if (cancelled) {
            created.dispose();
            return;
          }
          sceneRef.current = created;
          showView(created);
          setReady(true);
        },
        () => {
          if (!cancelled) setFailed(true);
        },
      );
    return () => {
      cancelled = true;
      observer.disconnect();
      sceneRef.current?.dispose();
      sceneRef.current = null;
    };
  }, [immersive]);

  useEffect(() => {
    if (sceneRef.current) showView(sceneRef.current);
  }, [step, answer]);

  return (
    <div
      id="building"
      className={styles.story}
      data-immersive={immersive || undefined}
      data-ready={ready || undefined}
    >
      {immersive ? (
        <div className={styles.stage} aria-hidden="true">
          <canvas ref={canvasRef} className={styles.canvas} />
          <div ref={labelsRef} className={styles.labels}>
            {STORY_UNITS.map((unitId) => (
              <p key={unitId} className={styles.label} data-unit={unitId}>
                Unit {unitId}
              </p>
            ))}
          </div>
        </div>
      ) : null}

      <div ref={panelsRef} className={styles.panels}>
        <Panel
          step="two-reports"
          title="Two cold showers, one building ticket"
          still={{
            src: "/landing/building-riser.webp",
            alt: "Units 4 and 7 lit along the shared hot-water riser",
          }}
          immersive={immersive}
        >
          <p className={styles.panelBody}>
            Forty minutes after Unit 4 reports cold water, Unit 7 reports the same fault. Both
            bathrooms sit on the same hot-water riser, so SpareKey puts both reports on one ticket
            and says why.
          </p>
          <div className={styles.note}>
            <p className={styles.noteTitle}>One ticket for Units 4 and 7</p>
            <p className={styles.noteBody}>
              Owner: Lukas Brenner, plumber. Reason: the same riser, and both reports say the hot
              water stopped.
            </p>
          </div>
        </Panel>

        <Panel
          step="stopcock"
          title="Straight to the bathroom stopcock"
          still={{
            src: "/models/apartment_fault_bathroom.png",
            alt: "The bathroom of Unit 4 with the riser and the red stopcock lever",
          }}
          immersive={immersive}
        >
          <p className={styles.panelBody}>
            The job card points the technician to the riser on the north wall of Unit 4 and its red
            stopcock lever. The key-box code shows for 60 seconds after a code from the
            authenticator app, and SpareKey logs the access.
          </p>
          <KeyBoxDemo />
        </Panel>

        <Panel step="confirm" title="Is the hot water back?" immersive={immersive}>
          <p className={styles.panelBody}>
            SpareKey asks the guests in Units 4 and 7 before it closes the ticket. &ldquo;Still
            cold&rdquo; reopens the job.
          </p>
          <div className={styles.note} aria-live="polite">
            {answer === "pending" ? (
              <>
                <p className={styles.noteTitle}>Guest in Unit 4</p>
                <div className={styles.actions}>
                  <button type="button" className={styles.button} onClick={() => setAnswer("yes")}>
                    Yes, it&apos;s back
                  </button>
                  <button
                    type="button"
                    className={styles.buttonQuiet}
                    onClick={() => setAnswer("no")}
                  >
                    Still cold
                  </button>
                </div>
              </>
            ) : (
              <>
                <p className={styles.noteTitle}>
                  {answer === "yes" ? "Fixed and confirmed" : "Job reopened"}
                </p>
                <p className={styles.noteBody}>
                  {answer === "yes"
                    ? "Both guests confirmed hot water. The ticket is closed and the key-box code is changed."
                    : "Lukas Brenner is on his way back to check the mixing valve."}
                </p>
                <div className={styles.actions}>
                  <button
                    type="button"
                    className={styles.buttonQuiet}
                    onClick={() => setAnswer("pending")}
                  >
                    Ask again
                  </button>
                </div>
              </>
            )}
          </div>
          <Link className={styles.textLink} to="/hausmeister">
            See the building as the Hausmeister does
          </Link>
        </Panel>
      </div>
    </div>
  );
}

interface PanelProps {
  readonly step: Step;
  readonly title: string;
  readonly still?: { readonly src: string; readonly alt: string };
  readonly immersive: boolean;
  readonly children: ReactNode;
}

function Panel({ step, title, still, immersive, children }: PanelProps) {
  return (
    <section className={styles.panel} data-step={step} aria-labelledby={`${step}-title`}>
      <div ref={reveal} className={styles.panelInner}>
        {still && !immersive ? (
          <img
            className={styles.still}
            src={still.src}
            alt={still.alt}
            loading="lazy"
            decoding="async"
          />
        ) : null}
        <h2 className={styles.panelTitle} id={`${step}-title`}>
          {title}
        </h2>
        {children}
      </div>
    </section>
  );
}

/** Demo only: "Verify" stands in for the TOTP check and shows a fake key-box code for 60 seconds. */
function KeyBoxDemo() {
  const [left, setLeft] = useState(0);

  useEffect(() => {
    if (left <= 0) return;
    const timer = window.setTimeout(() => setLeft((value) => value - 1), 1000);
    return () => clearTimeout(timer);
  }, [left]);

  return (
    <div className={styles.note}>
      <div className={styles.noteHead}>
        <p className={styles.noteTitle}>Key box, Torstrasse 112</p>
        <span className={styles.tag}>Demo data</span>
      </div>
      {left > 0 ? (
        <>
          <p className={styles.code} data-testid="key-box-code">
            4819#
          </p>
          <p className={styles.noteBody}>
            Hidden again in <span className={styles.countdown}>{left}</span>&nbsp;s. Access logged
            for Lukas Brenner.
          </p>
        </>
      ) : (
        <>
          <p className={styles.noteBody}>
            In the app the technician enters the six-digit code first. Here one press stands in for
            it.
          </p>
          <div className={styles.actions}>
            <button
              type="button"
              className={styles.button}
              onClick={() => setLeft(KEY_BOX_SECONDS)}
            >
              Verify
            </button>
          </div>
        </>
      )}
    </div>
  );
}
