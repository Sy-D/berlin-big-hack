import { cn } from "cn";
import { Building, DoorOpen, MapPin, Ticket } from "lucide-react";
import { highlight, type ResultGroup, type ResultKind, type SearchHit, type Tone } from "./engine";

const KIND_ICON = {
  city: MapPin,
  building: Building,
  unit: DoorOpen,
  ticket: Ticket,
} as const satisfies Record<ResultKind, typeof MapPin>;

export const TONE_DOT = {
  attention: "bg-destructive",
  progress: "bg-primary",
  waiting: "bg-muted-foreground",
  done: "bg-transparent ring-1 ring-inset ring-muted-foreground",
} as const satisfies Record<Tone, string>;

export function GroupHeading({ group }: { group: ResultGroup }) {
  return (
    <>
      {group.label}
      <span className="tabular-nums">
        {group.total > group.hits.length ? `${group.hits.length} of ${group.total}` : group.total}
      </span>
    </>
  );
}

export function ResultRow({ hit, query }: { hit: SearchHit; query: string }) {
  const Icon = KIND_ICON[hit.kind];
  return (
    <>
      <span
        aria-hidden="true"
        className="grid size-8 shrink-0 place-items-center rounded-lg bg-muted text-muted-foreground"
      >
        <Icon className="size-4" />
      </span>
      {/* The option's name is its text, so the spaces between the parts are written out. */}
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate font-medium">
          {highlight(hit.title, query).map((segment, index) =>
            segment.match ? (
              <mark key={index} className="bg-transparent font-semibold text-foreground">
                {segment.text}
              </mark>
            ) : (
              segment.text
            ),
          )}
        </span>{" "}
        <span className="truncate text-xs text-muted-foreground">{hit.detail}</span>
      </span>{" "}
      {hit.badge && (
        <span className="inline-flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground">
          <span
            aria-hidden="true"
            className={cn("size-1.5 rounded-full", TONE_DOT[hit.badge.tone])}
          />
          {hit.badge.label}
        </span>
      )}
    </>
  );
}
