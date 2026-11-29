import { ArrowRight, Check, Circle, KeyRound, MapPin, Mic } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

const surface =
  "rounded-2xl bg-(--card) text-(--ink) shadow-[0_0_0_1px_var(--line),0_1px_2px_oklch(0.2_0.02_60/0.06),0_12px_32px_-8px_oklch(0.2_0.02_60/0.14)]";

function CardHeader({ children }: { children: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3 border-b border-(--line) px-4 py-3 text-xs text-(--ink-2)">
      {children}
    </div>
  );
}

function Bubble({ from, children }: { from: "guest" | "assistant"; children: ReactNode }) {
  return (
    <p
      className={cn(
        "max-w-[30ch] rounded-2xl px-3.5 py-2.5 text-sm leading-snug",
        from === "guest"
          ? "self-end rounded-br-md bg-(--ink) text-(--paper)"
          : "self-start rounded-bl-md bg-(--wash) text-(--ink)",
      )}
    >
      {children}
    </p>
  );
}

export function GuestThread({ className }: { className?: string }) {
  return (
    <div className={cn(surface, "w-full max-w-sm", className)}>
      <CardHeader>
        <span className="font-medium text-(--ink)">Unit 4 · Berlin</span>
        <span className="flex items-center gap-1.5">
          <Mic aria-hidden className="size-3.5" />
          Voice, transcribed
        </span>
      </CardHeader>
      <div className="flex flex-col gap-2 p-4">
        <Bubble from="guest">The shower has been cold since about ten. Is it just us?</Bubble>
        <Bubble from="assistant">
          Sorry, not what you want at this hour. One question so we send the right person: does the
          kitchen tap run hot?
        </Bubble>
        <Bubble from="guest">No, that’s cold too.</Bubble>
        <Bubble from="assistant">
          Thanks. Jonas from facilities owns this now. A technician is booked for 08:00, and you’ll
          hear from us by 07:30.
        </Bubble>
      </div>
    </div>
  );
}

export function GuestBubble({ className }: { className?: string }) {
  return (
    <div className={cn(surface, "flex w-64 flex-col gap-2 p-3", className)}>
      <span className="flex items-center gap-1.5 text-xs text-(--ink-2)">
        <Mic aria-hidden className="size-3.5" />
        Unit 4 · 22:10
      </span>
      <p className="text-sm leading-snug">The shower has been cold since about ten.</p>
    </div>
  );
}

function ScopeChip({ widened }: { widened: boolean }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 font-mono text-xs",
        widened ? "bg-(--heat-wash) text-(--heat-ink)" : "bg-(--wash) text-(--ink-2)",
      )}
    >
      {widened ? "multi_unit · 4, 7" : "unit · 4"}
    </span>
  );
}

export function TicketCard({ className, compact }: { className?: string; compact?: boolean }) {
  return (
    <div className={cn(surface, compact ? "w-80" : "w-full max-w-md", className)}>
      <CardHeader>
        <span className="font-mono">HW-2291</span>
        <ScopeChip widened />
      </CardHeader>
      <div className="flex flex-col gap-3 p-4">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
          <p className="font-medium">No hot water</p>
          <p className="text-xs text-(--ink-2)">Owner: Jonas K., facilities</p>
        </div>
        <p className="rounded-lg bg-(--heat-wash) px-3 py-2 font-mono text-xs leading-relaxed text-(--heat-ink)">
          because: 2 reports on riser 1 within 40 min
        </p>
        {compact ? null : (
          <ol className="flex flex-col gap-2 text-sm">
            {[
              ["22:10", "Unit 4 reported by voice. Ticket opened for the unit."],
              ["22:38", "Unit 7 reported by chat. Same riser, so no second ticket."],
              ["22:38", "Scope widened from unit to multi_unit. Owner unchanged."],
              ["22:39", "Both guests told the next update comes by 07:30."],
            ].map(([time, event]) => (
              <li key={event} className="grid grid-cols-[3.25rem_1fr] gap-2">
                <span className="font-mono text-xs leading-5 text-(--ink-2) tabular-nums">
                  {time}
                </span>
                <span className="leading-5">{event}</span>
              </li>
            ))}
          </ol>
        )}
      </div>
    </div>
  );
}

export function ScopeFlip({ widened, className }: { widened: boolean; className?: string }) {
  return (
    <div className={cn(surface, "flex w-72 flex-col gap-2 p-3", className)}>
      <span className="flex items-center justify-between text-xs text-(--ink-2)">
        <span className="font-mono">HW-2291</span>
        <ScopeChip widened={widened} />
      </span>
      <p className="font-mono text-xs leading-relaxed text-(--heat-ink)">
        {widened
          ? "because: 2 reports on riser 1 within 40 min"
          : "because: playbook hw.no_hot_water, check failed"}
      </p>
    </div>
  );
}

const steps = [
  { label: "Collect the key from the box at the side entrance", state: "done" },
  {
    label: "Read the boiler pressure in the plant room. Expected 1.0\u2060–\u20602.0\u00a0bar",
    state: "now",
  },
  { label: "Bleed riser 1 at the top-floor valve", state: "next" },
  { label: "Ask both guests if the water runs hot again", state: "next" },
] as const;

export function TechnicianCard({ className, compact }: { className?: string; compact?: boolean }) {
  return (
    <div className={cn(surface, compact ? "w-72" : "w-full max-w-md", className)}>
      <CardHeader>
        <span className="font-medium text-(--ink)">Riser 1 · Berlin</span>
        <span className="tabular-nums">Step 2 of 4</span>
      </CardHeader>
      <div className="flex flex-col gap-3 p-4">
        <p className="flex flex-col gap-1 text-xs text-(--ink-2)">
          <span className="flex items-center gap-1.5">
            <MapPin aria-hidden className="size-3.5" />
            Plant room, basement
          </span>
          <span className="flex items-center gap-1.5">
            <KeyRound aria-hidden className="size-3.5" />
            Key box code shown after sign-in check
          </span>
        </p>
        <ol className="flex flex-col gap-2.5 text-sm">
          {(compact ? steps.slice(1, 2) : steps).map(({ label, state }) => (
            <li key={label} className="flex items-start gap-2.5">
              <span
                className={cn(
                  "mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full",
                  state === "done" && "bg-(--ink) text-(--paper)",
                  state === "now" && "bg-(--heat) text-(--ink)",
                  state === "next" && "text-(--ink-2)",
                )}
              >
                {state === "done" ? <Check aria-hidden className="size-3" /> : null}
                {state === "now" ? <ArrowRight aria-hidden className="size-3" /> : null}
                {state === "next" ? <Circle aria-hidden className="size-3.5" /> : null}
              </span>
              <span className={cn("leading-5", state === "next" && "text-(--ink-2)")}>{label}</span>
            </li>
          ))}
        </ol>
        {compact ? null : (
          <p className="border-t border-(--line) pt-3 font-mono text-xs text-(--ink-2)">
            from playbook hw.no_hot_water
          </p>
        )}
      </div>
    </div>
  );
}
