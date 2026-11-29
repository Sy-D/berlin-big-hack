import { cn } from "cn";
import { useId } from "react";
import type { Ticket } from "./board-api";

// The case API stores unit labels and riser membership but no floor plan, so the demo building uses
// the confirmed illustrative layout from packages/building/README.md: three units per floor in floor
// order (1–3, 4–6, 7–9) and one hot-water riser serving units 1, 4 and 7 in position 0. Other
// buildings get no cutaway.
//
// The dimensions match `@spare-key/building` (metres, Y up), but the package is not imported: its
// input validation uses the full Zod build, and Rolldown would place that in a chunk every route
// loads (about 8 kB Brotli of cold JS, enough to break the React DOM budget). The 3D view should use
// the package; this 2D elevation needs only the numbers below.
const unitWidth = 7.9;
const exteriorThickness = 0.2;
const storeyPitch = 2.75;
const roomHeight = 2.5;
const slabThickness = storeyPitch - roomHeight;
const riserX = 5.6;
const floors = 3;
const unitsPerFloor = 3;
const riserUnits = ["1", "4", "7"];
const units = Array.from({ length: floors * unitsPerFloor }, (_, index) => {
  const floor = Math.floor(index / unitsPerFloor);
  const x = (index % unitsPerFloor) * unitWidth - exteriorThickness;
  const y = floor * storeyPitch;
  return { label: String(index + 1), x, bottom: y - slabThickness, top: y + roomHeight };
});

// Front elevation in SVG coordinates (Y down). Units are inset so that neighbours read apart.
// Stroke and font settings are CSS classes, not SVG props: the Redact renderer writes props as
// attributes verbatim, so camelCase presentation props such as strokeWidth would be ignored.
const inset = 0.18;
const pad = 0.6;
const left = -exteriorThickness;
const width = unitsPerFloor * unitWidth;
const height = (floors - 1) * storeyPitch + roomHeight + slabThickness;
const top = (floors - 1) * storeyPitch + roomHeight + pad;
const ground = top + slabThickness;
const viewBox = `${left - pad} 0 ${width + 2 * pad} ${height + 2 * pad}`;
const nonScaling = "[vector-effect:non-scaling-stroke]";

function listLabels(values: readonly string[]) {
  if (values.length <= 1) return values.join("");
  return `${values.slice(0, -1).join(", ")} and ${values.at(-1)}`;
}

export function BuildingCutaway({ ticket }: { ticket: Ticket }) {
  const id = useId();
  const affected = ticket.cases.map(({ unitLabel }) => unitLabel).toSorted();
  const riserInScope = ticket.scope === "multi_unit";
  const affectedText =
    affected.length === 0
      ? "No units are linked yet."
      : `${affected.length === 1 ? "Unit" : "Units"} ${listLabels(affected)} reported the problem.`;
  const riserText = `The shared riser serving units ${listLabels(riserUnits)} is ${
    riserInScope ? "in scope" : "not in scope"
  }.`;

  return (
    <figure className="grid gap-3">
      <svg
        viewBox={viewBox}
        role="img"
        aria-labelledby={`${id}-title`}
        aria-describedby={`${id}-caption`}
        className="h-auto w-full"
      >
        <title id={`${id}-title`}>Illustrative cutaway of the demo building</title>
        {units.map((unit) => {
          const isLit = affected.includes(unit.label);
          return (
            <g key={unit.label}>
              <rect
                x={unit.x + inset}
                y={top - unit.top + inset}
                width={unitWidth - 2 * inset}
                height={unit.top - unit.bottom - 2 * inset}
                rx={0.2}
                className={cn(
                  nonScaling,
                  isLit
                    ? "fill-primary/15 stroke-primary stroke-2"
                    : "fill-muted stroke-foreground/15 stroke-1",
                )}
              />
              <text
                x={unit.x + 0.6}
                y={top - unit.top + 1.15}
                className={cn(
                  "text-[0.8px]",
                  isLit ? "fill-primary font-semibold" : "fill-muted-foreground font-medium",
                )}
              >
                {unit.label}
              </text>
            </g>
          );
        })}
        <line
          x1={riserX}
          x2={riserX}
          y1={ground}
          y2={pad}
          className={cn(
            nonScaling,
            "[stroke-linecap:round]",
            riserInScope
              ? "stroke-primary stroke-4"
              : "stroke-muted-foreground stroke-2 [stroke-dasharray:4_3]",
          )}
        />
        <line
          x1={left - pad}
          x2={left + width + pad}
          y1={ground}
          y2={ground}
          className={cn(nonScaling, "stroke-foreground/40 stroke-1")}
        />
      </svg>
      <figcaption id={`${id}-caption`} className="grid gap-1 text-sm">
        <span>{affectedText}</span>
        <span>{riserText}</span>
        <span className="text-xs text-muted-foreground">
          Illustrative layout of the demo building, not to scale.
        </span>
      </figcaption>
    </figure>
  );
}
