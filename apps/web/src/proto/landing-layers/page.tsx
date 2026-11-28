import { Link } from "@tanstack/react-router";
import { ArrowDown } from "lucide-react";
import { useEffect, useRef } from "react";
import type { ReactNode, RefObject } from "react";
import { cn } from "@/lib/utils";
import { GuestBubble, GuestThread, ScopeFlip, TechnicianCard, TicketCard } from "./cards";
import type { Lighting, ViewName } from "./demo";
import { EuropeMap } from "./europe-map";
import styles from "./landing.module.css";
import { heroStill } from "./hero-still";
import {
  useFinePointer,
  useReducedMotion,
  useSceneCanvas,
  useStage,
  type SceneCanvas,
  type SceneState,
} from "./scene";
import type { Stage } from "./stage";
import buildingBothStill from "./stills/building-both.webp";
import buildingFirstStill from "./stills/building-first.webp";
import faultStill from "./stills/fault.webp";

const clamp = (value: number) => Math.min(1, Math.max(0, value));
const ramp = (value: number, from: number, to: number) => clamp((value - from) / (to - from));

const allLit: Lighting = { first: 1, second: 1, riser: 1 };

const primaryButton = cn(
  styles.press,
  "inline-flex h-12 items-center justify-center rounded-full bg-(--ink) px-6 text-[0.9375rem] font-medium text-(--paper) outline-offset-4 transition-[background-color] duration-150 hover:bg-[color-mix(in_oklch,var(--ink)_86%,white)] focus-visible:outline-2 focus-visible:outline-(--ink)",
);
const quietLink =
  "inline-flex h-12 items-center gap-2 rounded-full px-4 text-[0.9375rem] font-medium text-(--ink) outline-offset-4 transition-[background-color] duration-150 hover:bg-(--wash) focus-visible:outline-2 focus-visible:outline-(--ink)";

function SceneView({
  canvas,
  view,
  still,
  className,
  priority,
}: {
  canvas: SceneCanvas;
  view: ViewName;
  still: string;
  className?: string;
  priority?: boolean;
}) {
  return (
    <div className={cn("relative", className)} data-view={view} data-painted={canvas.painted}>
      <img
        className={cn(styles.sceneStill, "absolute inset-0 size-full object-contain")}
        src={still}
        width={960}
        height={720}
        alt=""
        draggable={false}
        fetchPriority={priority ? "high" : "auto"}
        loading={priority ? "eager" : "lazy"}
      />
      {canvas.active ? (
        <canvas ref={canvas.ref} className={cn(styles.sceneCanvas, "absolute inset-0 size-full")} />
      ) : null}
    </div>
  );
}

function Header() {
  return (
    <header className="mx-auto flex h-16 max-w-[75rem] items-center justify-between px-4 sm:px-6">
      <span className="text-[0.9375rem] font-semibold tracking-[-0.01em]">Spare Key</span>
      <nav aria-label="Page" className="flex items-center gap-1">
        <a href="#story" className={cn(quietLink, "hidden h-10 sm:inline-flex")}>
          How it works
        </a>
        <Link to="/units" className={cn(quietLink, "h-10 ring-1 ring-(--line)")}>
          Operator board
        </Link>
      </nav>
    </header>
  );
}

function useHeroMotion(hero: RefObject<HTMLElement | null>, reduced: boolean, fine: boolean) {
  useEffect(() => {
    const element = hero.current;
    if (!element || reduced) return;
    let frame = 0;
    const pointer = { x: 0, y: 0, targetX: 0, targetY: 0 };

    const apply = () => {
      frame = 0;
      const rect = element.getBoundingClientRect();
      element.style.setProperty("--hero", clamp(-rect.top / rect.height).toFixed(4));
      // Pointer depth eases towards the cursor; scroll depth stays exactly on the scroll position.
      pointer.x += (pointer.targetX - pointer.x) * 0.14;
      pointer.y += (pointer.targetY - pointer.y) * 0.14;
      element.style.setProperty("--mx", pointer.x.toFixed(4));
      element.style.setProperty("--my", pointer.y.toFixed(4));
      const settling =
        Math.abs(pointer.targetX - pointer.x) > 0.001 ||
        Math.abs(pointer.targetY - pointer.y) > 0.001;
      if (settling) frame = requestAnimationFrame(apply);
    };
    const schedule = () => {
      frame ||= requestAnimationFrame(apply);
    };
    const onPointerMove = (event: PointerEvent) => {
      const rect = element.getBoundingClientRect();
      pointer.targetX = ((event.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.targetY = ((event.clientY - rect.top) / rect.height) * 2 - 1;
      schedule();
    };
    const onPointerLeave = () => {
      pointer.targetX = 0;
      pointer.targetY = 0;
      schedule();
    };

    apply();
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    if (fine) {
      element.addEventListener("pointermove", onPointerMove);
      element.addEventListener("pointerleave", onPointerLeave);
    }
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      element.removeEventListener("pointermove", onPointerMove);
      element.removeEventListener("pointerleave", onPointerLeave);
      for (const name of ["--hero", "--mx", "--my"]) element.style.removeProperty(name);
    };
  }, [hero, reduced, fine]);
}

function Hero({ stage }: { stage: Stage | null }) {
  const hero = useRef<HTMLElement>(null);
  const lit = useRef(allLit);
  const building = useSceneCanvas(stage, "building", lit);
  const apartment = useSceneCanvas(stage, "apartment", lit);
  useHeroMotion(hero, useReducedMotion(), useFinePointer());

  return (
    <section
      ref={hero}
      aria-labelledby="hero-title"
      className={cn(styles.hero, "px-4 pt-10 sm:px-6 md:pt-16")}
    >
      <div className="mx-auto flex max-w-[72rem] flex-col items-center text-center">
        <h1
          id="hero-title"
          className="text-[clamp(2.5rem,6.2vw,5.75rem)] leading-[0.98] font-[560] tracking-[-0.045em] text-balance"
        >
          The shower is cold.
          <br />
          Someone already owns it.
        </h1>
        <p className="mt-6 max-w-[34rem] text-lg leading-relaxed text-pretty text-(--ink-2) md:text-xl">
          Guests in Arbio apartments report a problem by voice or chat. Spare Key follows the
          playbook for that fault and gives the ticket one owner. When the flat upstairs reports the
          same thing, the ticket widens to the building.
        </p>
        <div className="mt-8 flex flex-wrap items-center justify-center gap-2">
          <Link to="/units" className={primaryButton}>
            Open the operator board
          </Link>
          <a href="#story" className={quietLink}>
            Follow one fault
            <ArrowDown aria-hidden className="size-4" />
          </a>
        </div>
      </div>

      <div
        role="img"
        aria-label="A Berlin building in cutaway with two apartments lit along a shared hot-water riser, in front of a dotted map of Europe, with a guest message and the ticket that owns the fault."
        className={cn(
          styles.sky,
          "relative isolate mx-auto mt-12 aspect-[4/5] w-full max-w-[75rem] overflow-hidden rounded-[2rem] select-none sm:aspect-[16/10] md:mt-16 lg:aspect-[16/9]",
        )}
      >
        <div
          data-depth="map"
          className={cn(
            styles.heroLayer,
            "pointer-events-none absolute top-[4%] right-[-18%] w-[110%] opacity-80 sm:top-[2%] sm:right-[2%] sm:w-[50%]",
          )}
        >
          <EuropeMap />
        </div>
        <div
          data-depth="building"
          className={cn(
            styles.heroLayer,
            "pointer-events-none absolute top-[14%] right-[2%] hidden aspect-[4/3] w-[42%] md:block",
          )}
        >
          <SceneView
            canvas={building}
            view="building"
            still={buildingBothStill}
            className="size-full"
          />
        </div>
        <div
          data-depth="apartment"
          className={cn(
            styles.heroLayer,
            "pointer-events-none absolute right-[-6%] bottom-[-4%] w-[112%] sm:right-auto sm:bottom-[-6%] sm:left-[0%] sm:w-[64%]",
          )}
        >
          <SceneView
            canvas={apartment}
            view="apartment"
            still={heroStill}
            className="aspect-[4/3]"
            priority
          />
        </div>
        <div
          data-depth="cards"
          className={cn(styles.heroLayer, "pointer-events-none absolute inset-0")}
        >
          <GuestBubble className="absolute top-[5%] left-[5%] sm:top-[8%] sm:left-[4%]" />
          <TicketCard
            compact
            className="absolute right-[4%] bottom-[7%] hidden md:block lg:right-[5%] lg:bottom-[9%]"
          />
        </div>
      </div>
    </section>
  );
}

const storySteps = [
  {
    kicker: "Across Europe",
    title: "Every apartment on one board.",
    body: "Arbio runs furnished apartments in cities across Europe. A guest’s report lands where the apartment is, with the booking attached, not in a shared inbox.",
  },
  {
    kicker: "22:10 · Unit 4",
    title: "A guest says the shower is cold.",
    body: "She talks to the assistant in her own words. It asks the one question that decides who gets sent, runs the playbook check, and opens a ticket for her unit with a named owner.",
  },
  {
    kicker: "22:38 · Unit 7",
    title: "Then the flat upstairs says the same.",
    body: "No second ticket. Both apartments hang off the same hot-water riser, so the ticket widens from unit to building and says why. The owner stays the same. Each guest gets a private update.",
  },
  {
    kicker: "08:00 · Plant room",
    title: "The technician starts at the fault.",
    body: "The job card opens on the riser, not the front door: where the key box is, what the playbook says to check first, and which guests to ask before the job is closed.",
  },
] as const;

const stepStills = [null, buildingFirstStill, buildingBothStill, faultStill] as const;
const stepAlts = [
  "",
  "Building cutaway with unit 4 lit.",
  "Building cutaway with units 4 and 7 lit and the riser between them glowing.",
  "Bathroom of unit 4 with the hot-water riser glowing.",
] as const;

function Story({ stage, scene }: { stage: Stage | null; scene: SceneState }) {
  const section = useRef<HTMLElement>(null);
  const reduced = useReducedMotion();
  const buildingLight = useRef<Lighting>({ first: 0, second: 0, riser: 0 });
  const faultLight = useRef(allLit);
  const building = useSceneCanvas(stage, "building", buildingLight);
  const fault = useSceneCanvas(stage, "fault", faultLight);
  const redrawBuilding = building.redraw;

  useEffect(() => {
    const element = section.current;
    if (!element) return;
    let frame = 0;
    let painted = "";

    const apply = () => {
      frame = 0;
      const rect = element.getBoundingClientRect();
      const exact = clamp(-rect.top / (rect.height - window.innerHeight));
      // Reduced motion: snap to the middle of the current step, so each step is one static frame.
      const p = reduced ? (Math.min(3, Math.floor(exact * 4)) + 0.5) / 4 : exact;
      element.style.setProperty("--p", p.toFixed(4));
      element.dataset.step = String(Math.min(3, Math.floor(p * 4)));
      const lighting = {
        first: ramp(p, 0.3, 0.38),
        second: ramp(p, 0.52, 0.58),
        riser: ramp(p, 0.54, 0.64),
      };
      const key = `${lighting.first.toFixed(2)} ${lighting.second.toFixed(2)} ${lighting.riser.toFixed(2)}`;
      if (key === painted) return;
      painted = key;
      buildingLight.current = lighting;
      redrawBuilding();
    };
    const schedule = () => {
      frame ||= requestAnimationFrame(apply);
    };

    apply();
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
    };
  }, [reduced, redrawBuilding]);

  return (
    <section
      ref={section}
      id="story"
      aria-labelledby="story-title"
      className={cn(styles.story, "relative mx-auto max-w-[75rem] px-4 sm:px-6")}
      data-scene={scene}
    >
      <h2 id="story-title" className="sr-only">
        How one fault travels
      </h2>
      <div className="md:grid md:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] md:gap-12">
        <div className="relative">
          <span
            aria-hidden
            className="absolute top-0 bottom-0 left-0 hidden w-px bg-(--line) md:block"
          >
            <span className={cn(styles.storyRail, "block h-full w-px bg-(--ink)")} />
          </span>
          <ol className="flex flex-col gap-16 py-16 md:gap-0 md:py-0">
            {storySteps.map((step, index) => {
              const still = stepStills[index];
              return (
                <li
                  key={step.title}
                  className="flex flex-col justify-center gap-4 md:min-h-[100svh] md:pl-10"
                >
                  <p className="font-mono text-xs tracking-[0.06em] text-(--heat-ink) uppercase">
                    {step.kicker}
                  </p>
                  <h3 className="text-[clamp(1.75rem,3.2vw,2.5rem)] leading-[1.08] font-[560] tracking-[-0.03em] text-balance">
                    {step.title}
                  </h3>
                  <p className="max-w-[40ch] text-lg leading-relaxed text-pretty text-(--ink-2)">
                    {step.body}
                  </p>
                  <div className="mt-4 overflow-hidden rounded-3xl bg-(--wash) md:hidden">
                    {still ? (
                      <img
                        src={still}
                        width={960}
                        height={720}
                        alt={stepAlts[index]}
                        loading="lazy"
                        className="block h-auto w-full"
                      />
                    ) : (
                      <EuropeMap className="p-6" />
                    )}
                  </div>
                </li>
              );
            })}
          </ol>
        </div>

        <div className="hidden md:block">
          <div
            role="img"
            aria-label="Scroll-linked illustration: the map of Europe narrows to a Berlin building, units 4 and 7 light up along the shared riser, then the view moves into the bathroom of unit 4."
            className={cn(
              styles.sky,
              "sticky top-[10svh] isolate h-[80svh] overflow-hidden rounded-[2rem] select-none",
            )}
          >
            <div
              className={cn(
                styles.storyMap,
                "pointer-events-none absolute inset-0 flex items-center justify-center p-[8%]",
              )}
            >
              <EuropeMap className="max-h-full" />
            </div>
            <SceneView
              canvas={building}
              view="building"
              still={buildingBothStill}
              className={cn(styles.storyBuilding, "pointer-events-none absolute inset-[6%]")}
            />
            <SceneView
              canvas={fault}
              view="fault"
              still={faultStill}
              className={cn(styles.storyFault, "pointer-events-none absolute inset-0")}
            />
            <div className="pointer-events-none absolute inset-0">
              <GuestBubble className={cn(styles.storyFirst, "absolute top-[7%] left-[6%]")} />
              <ScopeFlip
                widened={false}
                className={cn(styles.storyScopeUnit, "absolute right-[6%] bottom-[7%]")}
              />
              <div
                className={cn(
                  styles.storySecond,
                  "absolute top-[7%] left-[6%] w-64 rounded-2xl bg-(--card) p-3 shadow-[0_0_0_1px_var(--line),0_12px_32px_-8px_oklch(0.2_0.02_60/0.14)]",
                )}
              >
                <p className="text-xs text-(--ink-2)">Unit 7 · 22:38 · chat</p>
                <p className="mt-2 text-sm leading-snug">
                  Hi, no hot water here either. Anyone else?
                </p>
              </div>
              <ScopeFlip
                widened
                className={cn(styles.storyScopeWide, "absolute right-[6%] bottom-[7%]")}
              />
              <TechnicianCard
                compact
                className={cn(styles.storyTechnician, "absolute right-[6%] bottom-[7%]")}
              />
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

function Moment({
  id,
  kicker,
  title,
  body,
  children,
  flip,
}: {
  id: string;
  kicker: string;
  title: string;
  body: string;
  children: ReactNode;
  flip?: boolean;
}) {
  return (
    <section
      aria-labelledby={id}
      className={cn(
        "mx-auto grid max-w-[75rem] items-center gap-10 px-4 py-16 sm:px-6 md:gap-12 md:py-24",
        flip
          ? "md:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]"
          : "md:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]",
      )}
    >
      <div className={cn("flex flex-col gap-4", flip && "md:order-last")}>
        <p className="font-mono text-xs tracking-[0.06em] text-(--heat-ink) uppercase">{kicker}</p>
        <h2
          id={id}
          className="text-[clamp(1.75rem,3.6vw,2.75rem)] leading-[1.06] font-[560] tracking-[-0.03em] text-balance"
        >
          {title}
        </h2>
        <p className="max-w-[40ch] text-lg leading-relaxed text-pretty text-(--ink-2)">{body}</p>
      </div>
      <div
        className={cn(
          styles.sky,
          "flex justify-center rounded-[2rem] px-4 py-10 sm:px-10 md:py-16",
        )}
      >
        <div className={cn(styles.momentCard, "flex w-full justify-center")}>{children}</div>
      </div>
    </section>
  );
}

const rules = [
  {
    title: "The model picks. The playbook decides.",
    body: "The assistant chooses from steps your team wrote and tested. Door codes, times and credits come from your data, never from the model.",
  },
  {
    title: "A ticket always has a name on it.",
    body: "Tickets widen, link and reopen. They never sit in a queue without an owner.",
  },
  {
    title: "Every automatic change says because.",
    body: "When Spare Key widens a ticket or moves an owner, it records the event that caused it, in one line anyone can read.",
  },
] as const;

export function LandingLayers() {
  const { stage, state } = useStage();

  return (
    <div className={cn(styles.landing, "min-h-svh")}>
      <Header />
      <main>
        <Hero stage={stage} />

        <section
          aria-labelledby="problem-title"
          className="mx-auto max-w-[48rem] px-4 py-24 text-center sm:px-6 md:py-36"
        >
          <h2
            id="problem-title"
            className="text-[clamp(2rem,4.6vw,3.75rem)] leading-[1.04] font-[560] tracking-[-0.04em] text-balance"
          >
            One cold riser.
            <br />
            Many messages. One ticket.
          </h2>
          <p className="mx-auto mt-6 max-w-[38rem] text-lg leading-relaxed text-pretty text-(--ink-2)">
            A shared fault does not break one apartment. It breaks every flat on the line, one guest
            at a time, usually at night. Spare Key sees that the messages share a cause, so your
            team fixes the fault once and every guest hears from the same person.
          </p>
        </section>

        <Story stage={stage} scene={state} />

        <Moment
          id="guest-title"
          kicker="For the guest"
          title="Say what’s wrong. Get one clear answer."
          body="Guests speak or type in their own words. The assistant knows the booking, asks one question at a time, and only promises what the data says: who owns it and when they will hear back."
        >
          <GuestThread />
        </Moment>
        <Moment
          id="operator-title"
          kicker="For the operator"
          title="See who owns what, and why it changed."
          body="Tickets arrive live with an owner and a scope. When a second unit reports the same fault, the ticket widens instead of splitting, and the board shows the reason in plain words."
          flip
        >
          <TicketCard />
        </Moment>
        <Moment
          id="technician-title"
          kicker="For the technician"
          title="A checklist from the playbook, not a phone call."
          body="The job card shows where to go, how to get in, and the steps the playbook expects, in order. When the job is done, both guests are asked if the water runs hot again. A no reopens their case, with the technician’s notes still attached."
        >
          <TechnicianCard />
        </Moment>

        <section
          aria-labelledby="rules-title"
          className="mx-auto max-w-[75rem] px-4 py-20 sm:px-6 md:py-28"
        >
          <h2
            id="rules-title"
            className="max-w-[20ch] text-[clamp(1.75rem,3.6vw,2.75rem)] leading-[1.06] font-[560] tracking-[-0.03em] text-balance"
          >
            Calm at 23:00 takes a few hard rules.
          </h2>
          <ul className="mt-12 grid gap-10 border-t border-(--line) pt-10 md:grid-cols-3 md:gap-12">
            {rules.map((rule) => (
              <li key={rule.title} className="flex flex-col gap-3">
                <h3 className="text-lg leading-snug font-[560] tracking-[-0.01em]">{rule.title}</h3>
                <p className="leading-relaxed text-pretty text-(--ink-2)">{rule.body}</p>
              </li>
            ))}
          </ul>
        </section>

        <section aria-labelledby="close-title" className="px-4 pb-16 sm:px-6">
          <div
            className={cn(
              styles.sky,
              "mx-auto flex max-w-[75rem] flex-col items-center gap-8 rounded-[2rem] px-6 py-20 text-center md:py-28",
            )}
          >
            <h2
              id="close-title"
              className="max-w-[18ch] text-[clamp(2rem,4.6vw,3.75rem)] leading-[1.04] font-[560] tracking-[-0.04em] text-balance"
            >
              Next time a shower runs cold, someone is already on it.
            </h2>
            <Link to="/units" className={primaryButton}>
              Open the operator board
            </Link>
          </div>
        </section>
      </main>
      <footer className="mx-auto flex max-w-[75rem] flex-col gap-2 px-4 pb-12 text-sm text-(--ink-2) sm:flex-row sm:justify-between sm:px-6">
        <span>Spare Key, built for Arbio at the Berlin Big Hack.</span>
        <span>Apartments, names and times on this page are illustrative.</span>
      </footer>
    </div>
  );
}
