import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import type { BuildingScene, HeroFrame, SceneExtras } from "./scene";
import { settle, timelinePosition } from "./timeline";
import styles from "./building.module.css";

const wideViewport = "(min-width: 56.25rem)";
const KEY_BOX_SECONDS = 60;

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

const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

type GuestAnswer = "pending" | "yes" | "no";

interface BuildingStageProps {
  /** The hero, drawn over the building. */
  readonly children: ReactNode;
  /** A hero report on the shared riser lights unit 4. */
  readonly reported: boolean;
  /** The hero is a chat: the building steps back. */
  readonly chatting: boolean;
}

/**
 * The 3D building from the landing-immersive prototype: behind the hero first, then pinned on the right while the story
 * panels scroll past on the left. Phones and browsers without WebGL 2 get PNG stills instead.
 */
export function BuildingStage({ children, reported, chatting }: BuildingStageProps) {
  const wide = useSyncExternalStore(subscribeToWidth, () => matchMedia(wideViewport).matches);
  const [sceneFailed, setSceneFailed] = useState(false);
  const [sceneReady, setSceneReady] = useState(false);
  const [answer, setAnswer] = useState<GuestAnswer>("pending");
  const immersive = wide && !sceneFailed && supportsWebGL();

  const journey = useRef<HTMLDivElement | null>(null);
  const stage = useRef<HTMLDivElement | null>(null);
  const canvas = useRef<HTMLCanvasElement | null>(null);
  const unit4Label = useRef<HTMLParagraphElement | null>(null);
  const unit7Label = useRef<HTMLParagraphElement | null>(null);
  const faultLabel = useRef<HTMLParagraphElement | null>(null);
  // Read by the draw loop, which lives outside React's render.
  const targets = useRef<SceneExtras>({ reported: 0, daylight: 0 });
  const redrawRef = useRef(() => {});

  useEffect(() => {
    targets.current = { reported: reported ? 1 : 0, daylight: answer === "yes" ? 1 : 0 };
    redrawRef.current();
  }, [reported, answer]);

  useEffect(() => {
    const journeyElement = journey.current;
    const stageElement = stage.current;
    if (!journeyElement || !stageElement || !immersive) {
      return;
    }
    let scene: BuildingScene | undefined;
    let cancelled = false;
    let stepCentres: number[] = [];
    let shown = Number.NaN;
    const extras = { reported: 0, daylight: 0 };
    let lastFrame = 0;
    let frameRequest = 0;
    let drawn = "";

    const requestFrame = () => {
      frameRequest ||= requestAnimationFrame(drawFrame);
    };

    const drawFrame = (now: number) => {
      frameRequest = 0;
      const target = timelinePosition(stepCentres, window.scrollY + window.innerHeight / 2);
      const goal = targets.current;
      if (reducedMotion()) {
        // Static frames with instant cuts.
        shown = Math.round(target);
        extras.reported = goal.reported;
        extras.daylight = goal.daylight;
        lastFrame = 0;
      } else {
        // A short lag smooths wheel steps; the glows ease towards their goal.
        const elapsed = lastFrame ? Math.min(250, now - lastFrame) : 16;
        if (Number.isNaN(shown)) shown = target;
        const ease = (value: number, to: number, ms: number) => {
          const next = value + (to - value) * (1 - Math.exp(-elapsed / ms));
          return Math.abs(to - next) < 0.0005 ? to : next;
        };
        shown = ease(shown, target, 90);
        extras.reported = ease(extras.reported, goal.reported, 160);
        extras.daylight = ease(extras.daylight, goal.daylight, 260);
        const settled =
          shown === target &&
          extras.reported === goal.reported &&
          extras.daylight === goal.daylight;
        lastFrame = settled ? 0 : now;
        if (!settled) requestFrame();
      }
      const position = reducedMotion() ? shown : settle(shown);
      stageElement.style.setProperty("--hero", String(Math.max(0, 1 - position * 1.6)));
      const key = `${position}:${extras.reported}:${extras.daylight}`;
      if (key === drawn) return;
      drawn = key;
      scene?.render(position, extras);
    };

    const redraw = () => {
      drawn = "";
      requestFrame();
    };
    redrawRef.current = redraw;

    let heroFrame: HeroFrame | undefined;
    const measure = () => {
      // The hero's slot for the building, read where it rests at the top of the page. A hidden slot (the chat) keeps
      // the last frame.
      const slotElement = journeyElement.querySelector<HTMLElement>("[data-building-slot]");
      if (slotElement && slotElement.offsetHeight > 0) {
        const rect = slotElement.getBoundingClientRect();
        const top = rect.top + window.scrollY;
        heroFrame = {
          centre: {
            x: (rect.left + rect.width / 2) / window.innerWidth - 0.5,
            y: (top + rect.height / 2) / window.innerHeight - 0.5,
          },
          width: rect.width / window.innerWidth,
          height: rect.height / window.innerHeight,
        };
        scene?.setHeroFrame(heroFrame);
      }
      stepCentres = Array.from(journeyElement.querySelectorAll("[data-step]"), (step) => {
        const { top, height } = step.getBoundingClientRect();
        return top + window.scrollY + height / 2;
      });
      scene?.resize();
      redraw();
    };

    const resizeObserver = new ResizeObserver(measure);
    resizeObserver.observe(journeyElement);
    const slot = journeyElement.querySelector<HTMLElement>("[data-building-slot]");
    if (slot) {
      resizeObserver.observe(slot);
    }
    measure();
    window.addEventListener("scroll", requestFrame, { passive: true });

    const canvasElement = canvas.current;
    const unit4 = unit4Label.current;
    const unit7 = unit7Label.current;
    const fault = faultLabel.current;
    if (canvasElement && unit4 && unit7 && fault) {
      void import("./scene")
        .then(({ createBuildingScene }) =>
          createBuildingScene(canvasElement, { unit4, unit7, fault }),
        )
        .then(
          (created) => {
            if (cancelled) {
              created.dispose();
              return;
            }
            scene = created;
            if (heroFrame) {
              created.setHeroFrame(heroFrame);
            }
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
      cancelAnimationFrame(frameRequest);
      resizeObserver.disconnect();
      window.removeEventListener("scroll", requestFrame);
      redrawRef.current = () => {};
      scene?.dispose();
    };
  }, [immersive]);

  return (
    <div
      ref={journey}
      className={styles.journey}
      data-immersive={immersive || undefined}
      data-ready={sceneReady || undefined}
      data-chatting={chatting || undefined}
    >
      <div ref={stage} className={styles.stage} aria-hidden="true">
        {immersive ? (
          <>
            <canvas ref={canvas} className={styles.canvas} />
            <p ref={unit4Label} className={styles.label}>
              Unit 4
            </p>
            <p ref={unit7Label} className={styles.label}>
              Unit 7
            </p>
            <p ref={faultLabel} className={styles.label}>
              Stopcock
            </p>
          </>
        ) : null}
      </div>

      <div className={styles.heroSlot} data-step="hero">
        {children}
      </div>

      <div id="building" className={styles.story}>
        <Panel
          step="two-reports"
          title="Two cold showers, one building ticket"
          still={{
            src: "/proto/landing-prompt-neon/building-riser.png",
            alt: "Units 4 and 7 lit along the shared hot-water riser",
          }}
          immersive={immersive}
        >
          <p className={styles.body}>
            Forty minutes after Unit 4 reports cold water, Unit 7 reports the same fault on the
            shared hot-water riser. Spare Key links both under one owner and prints the reason.
          </p>
          <div className={styles.note}>
            <p className={styles.noteTitle}>One ticket for Units 4 and 7</p>
            <p className={styles.noteBody}>
              Owner: Lukas Brenner, plumber. Reason: both bathrooms sit on riser-1, and both reports
              say the hot water stopped.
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
          <p className={styles.body}>
            The technician opens Unit 4 at the north-wall riser and the red stopcock lever. A TOTP
            code from the authenticator app reveals the key-box code for 60 seconds, and Spare Key
            logs the access.
          </p>
          <KeyBoxDemo />
        </Panel>

        <Panel step="confirm" title="Is the hot water back?" immersive={immersive}>
          <p className={styles.body}>
            Spare Key asks the guests in Units 4 and 7 to confirm before it closes the ticket.
            &ldquo;Still cold&rdquo; reopens the job.
          </p>
          <div className={styles.note} aria-live="polite">
            {answer === "pending" ? (
              <>
                <p className={styles.noteTitle}>Guest in Unit 4</p>
                <div className={styles.actions}>
                  <button type="button" className={styles.primary} onClick={() => setAnswer("yes")}>
                    Yes
                  </button>
                  <button
                    type="button"
                    className={styles.secondary}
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
                    ? "Both guests confirmed hot water. The ticket is closed and the key-box code is rotated."
                    : "Lukas Brenner is on his way back to check the mixing valve."}
                </p>
                <button
                  type="button"
                  className={styles.textButton}
                  onClick={() => setAnswer("pending")}
                >
                  Ask again
                </button>
              </>
            )}
          </div>
          <a className={styles.appLink} href="/">
            Open the app
          </a>
        </Panel>
      </div>
    </div>
  );
}

/**
 * The room the hero leaves for the building, between the copy and the field. Wide screens draw the 3D scene into it
 * from the pinned stage; phones and browsers without WebGL 2 show the still.
 */
export function BuildingSlot() {
  return (
    <div className={styles.slot} data-building-slot>
      <img
        className={styles.slotStill}
        src="/proto/landing-prompt-neon/building-report.png"
        alt="The demo building: three floors of three apartments"
        width={980}
        height={952}
        decoding="async"
      />
    </div>
  );
}

interface PanelProps {
  readonly step: string;
  readonly title: string;
  readonly still?: { readonly src: string; readonly alt: string };
  readonly immersive: boolean;
  readonly children: ReactNode;
}

function Panel({ step, title, still, immersive, children }: PanelProps) {
  return (
    <section className={styles.step} data-step={step} aria-labelledby={`${step}-title`}>
      <div className={styles.panel}>
        {still && !immersive ? (
          <img
            className={styles.still}
            src={still.src}
            alt={still.alt}
            loading="lazy"
            decoding="async"
          />
        ) : null}
        <h2 className={styles.title} id={`${step}-title`}>
          {title}
        </h2>
        {children}
      </div>
    </section>
  );
}

/** Demo only: "Verify" stands in for a TOTP check and shows the fake key-box code for 60 seconds. */
function KeyBoxDemo() {
  const [left, setLeft] = useState(0);

  useEffect(() => {
    if (left <= 0) {
      return;
    }
    const timer = window.setTimeout(() => setLeft((value) => value - 1), 1000);
    return () => clearTimeout(timer);
  }, [left]);

  return (
    <div className={styles.note}>
      <div className={styles.noteHead}>
        <p className={styles.noteTitle}>Key box, Torstrasse 112</p>
        <span className={styles.demoTag}>Demo data</span>
      </div>
      {left > 0 ? (
        <>
          <p className={styles.code} data-testid="key-box-code">
            4819#
          </p>
          <p className={styles.noteBody}>
            Hidden again in <span className={styles.countdown}>{left}</span> s. Access logged for
            Lukas Brenner.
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
              className={styles.primary}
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
