import type * as React from "react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { HoverCard, HoverCardContent } from "@/components/ui/hover-card";
import { isGuestReady, isOpenTicket, type UnitEntry } from "./engine";
import { TONE_DOT } from "./result-row";

interface UnitHoverCardProps {
  readonly unit: UnitEntry;
  readonly onReport: (unitId: string) => void;
  /** The trigger: a focusable React Aria element such as a Button. */
  readonly children: React.ReactNode;
}

/** What a host needs about a unit at a glance, and a way to report a problem there. */
export function UnitHoverCard({ unit, onReport, children }: UnitHoverCardProps) {
  const ready = isGuestReady(unit);
  const open = unit.tickets.filter(isOpenTicket).length;
  return (
    <HoverCard>
      {children}
      <HoverCardContent aria-label={`${unit.label} in ${unit.building.name}`}>
        <div className="flex flex-col gap-0.5">
          <p className="font-heading text-base leading-tight font-semibold">{unit.label}</p>
          <p className="text-xs text-muted-foreground">
            {unit.building.name} · {unit.city.name}
          </p>
        </div>
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
          <dt className="text-muted-foreground">Next guest</dt>
          <dd className="inline-flex items-center gap-1.5 justify-self-end font-medium">
            <span
              aria-hidden="true"
              className={cn("size-1.5 rounded-full", TONE_DOT[ready ? "done" : "attention"])}
            />
            {ready ? "Guest-ready" : "Not guest-ready"}
          </dd>
          <dt className="text-muted-foreground">Open issues</dt>
          <dd className="justify-self-end font-medium tabular-nums">{open}</dd>
        </dl>
        <Button slot="close" variant="outline" className="w-full" onPress={() => onReport(unit.id)}>
          Report a problem
        </Button>
      </HoverCardContent>
    </HoverCard>
  );
}
