import type * as React from "react";
import { Button } from "@/components/ui/button";
import { HoverCard, HoverCardContent } from "@/components/ui/hover-card";
import type { UnitSummary } from "./engine";
import { ToneDot } from "./result-row";

const SHOWN = 3;

/**
 * A flat at a glance: its name, building and open tickets. `ticket` renders each open ticket; without it they are
 * plain text (the card that follows the pointer over the model).
 */
export function UnitCardBody({
  unit,
  ticket = (open) => open.title,
}: {
  readonly unit: UnitSummary;
  readonly ticket?: (open: UnitSummary["open"][number]) => React.ReactNode;
}) {
  const more = unit.open.length - SHOWN;
  return (
    <>
      <div className="flex flex-col gap-1">
        <p className="font-heading text-lg leading-tight">{unit.label}</p>
        <p className="text-xs text-muted-foreground">{unit.buildingName}</p>
      </div>
      <p className="inline-flex items-center gap-1.5 font-mono text-xs uppercase">
        {unit.tone ? <ToneDot tone={unit.tone} /> : null}
        {unit.open.length === 0
          ? "No open tickets"
          : `${unit.open.length} open ticket${unit.open.length === 1 ? "" : "s"}`}
      </p>
      {unit.open.length > 0 ? (
        <ul className="flex flex-col gap-1">
          {unit.open.slice(0, SHOWN).map((open) => (
            <li key={open.id} className="flex items-start gap-2 text-sm">
              <span className="mt-1.5">
                <ToneDot tone={open.tone} />
              </span>
              <span className="flex min-w-0 flex-1 flex-col">
                {ticket(open)}
                <span className="font-mono text-[11px] uppercase text-muted-foreground">
                  {open.detail}
                </span>
              </span>
            </li>
          ))}
          {more > 0 ? <li className="text-xs text-muted-foreground">and {more} more</li> : null}
        </ul>
      ) : null}
    </>
  );
}

interface UnitHoverCardProps {
  readonly unit: UnitSummary;
  readonly onOpenTicket: (ticketId: string) => void;
  /** The trigger: a focusable React Aria element such as a Button. */
  readonly children: React.ReactNode;
}

/** Opens on hover, on keyboard focus after a delay and on long press; each open ticket in it opens that ticket. */
export function UnitHoverCard({ unit, onOpenTicket, children }: UnitHoverCardProps) {
  return (
    <HoverCard>
      {children}
      <HoverCardContent aria-label={`${unit.label} in ${unit.buildingName}`}>
        <UnitCardBody
          unit={unit}
          ticket={(open) => (
            <Button
              slot="close"
              variant="link"
              className="h-auto justify-start p-0 text-left font-sans text-sm normal-case whitespace-normal text-foreground underline-offset-2"
              onPress={() => onOpenTicket(open.id)}
            >
              {open.title}
            </Button>
          )}
        />
      </HoverCardContent>
    </HoverCard>
  );
}
