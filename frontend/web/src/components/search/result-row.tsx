import { cn } from "cn";
import { Building, DoorOpen, Ticket } from "lucide-react";
import { highlight, type ResultGroup, type ResultKind, type SearchHit, type Tone } from "./engine";

const KIND_ICON = {
  building: Building,
  unit: DoorOpen,
  ticket: Ticket,
} as const satisfies Record<ResultKind, typeof Building>;

/** The same colours as the glows in the 3D model and its legend. */
export const TONE_DOT = {
  broken: "bg-broken",
  attention: "bg-attention",
  waiting: "bg-ink-muted",
  done: "bg-transparent ring-1 ring-inset ring-ink-muted",
} as const satisfies Record<Tone, string>;

export function ToneDot({ tone }: { readonly tone: Tone }) {
  return <span aria-hidden="true" className={cn("size-2 shrink-0 rounded-full", TONE_DOT[tone])} />;
}

export function GroupHeading({ group }: { readonly group: ResultGroup }) {
  return (
    <>
      {group.label}
      <span className="tabular-nums">
        {group.total > group.hits.length ? `${group.hits.length} of ${group.total}` : group.total}
      </span>
    </>
  );
}

export function ResultRow({ hit, query }: { readonly hit: SearchHit; readonly query: string }) {
  const Icon = KIND_ICON[hit.kind];
  return (
    <>
      <span
        aria-hidden="true"
        className="grid size-8 shrink-0 place-items-center rounded-md bg-muted text-foreground"
      >
        <Icon className="size-4" />
      </span>
      {/* The option's name is its text, so the spaces between the parts are written out. */}
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate font-heading text-base leading-tight">
          {highlight(hit.title, query).map((segment, index) =>
            segment.match ? (
              <mark key={index} className="bg-lime text-foreground">
                {segment.text}
              </mark>
            ) : (
              segment.text
            ),
          )}
        </span>{" "}
        <span className="truncate text-xs text-muted-foreground">{hit.detail}</span>
      </span>{" "}
      {hit.badge ? (
        <span className="inline-flex shrink-0 items-center gap-1.5 font-mono text-xs uppercase text-muted-foreground">
          <ToneDot tone={hit.badge.tone} />
          {hit.badge.label}
        </span>
      ) : null}
    </>
  );
}
