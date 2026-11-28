import * as stylex from "@stylexjs/stylex";
import { useEffect, useState } from "react";
import type { Tuning } from "./registry";
import { color, radius } from "./tokens.stylex";

// Ranges reach past the plausible answer on both sides, so a wrong value can be seen as wrong.
const dials = [
  { key: "light", label: "Light intensity", min: 0, max: 3, unit: "×" },
  { key: "exposure", label: "Exposure", min: 0.2, max: 2.5, unit: "" },
  { key: "highlight", label: "Highlight strength", min: 0, max: 2, unit: "×" },
] as const;

type ControlsProps = {
  /** Shown in the copied line, so a pasted value says which variant it belongs to. */
  look: string;
  tuning: Tuning;
  onChange: (tuning: Tuning) => void;
  onReset: () => void;
};

export function Controls({ look, tuning, onChange, onReset }: ControlsProps) {
  const [copied, setCopied] = useState<"copied" | "blocked" | null>(null);
  const summary = `${look} · ${dials
    .map(({ key, label, unit }) => `${label.toLowerCase()} ${tuning[key].toFixed(2)}${unit}`)
    .join(" · ")}`;

  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(null), 1500);
    return () => clearTimeout(timer);
  }, [copied]);

  return (
    <section aria-label="Look values" {...stylex.props(styles.panel)}>
      {dials.map(({ key, label, min, max, unit }) => (
        <div key={key} {...stylex.props(styles.dial)}>
          <label htmlFor={`dial-${key}`} {...stylex.props(styles.label)}>
            {label}
          </label>
          <output htmlFor={`dial-${key}`} {...stylex.props(styles.value)}>
            {tuning[key].toFixed(2)}
            {unit}
          </output>
          <input
            id={`dial-${key}`}
            type="range"
            min={min}
            max={max}
            step={0.05}
            value={tuning[key]}
            onChange={(event) => onChange({ ...tuning, [key]: event.currentTarget.valueAsNumber })}
            {...stylex.props(styles.range)}
          />
        </div>
      ))}
      <p {...stylex.props(styles.summary)}>{summary}</p>
      <div {...stylex.props(styles.actions)}>
        <button
          type="button"
          {...stylex.props(styles.button)}
          onClick={() => {
            navigator.clipboard.writeText(summary).then(
              () => setCopied("copied"),
              () => setCopied("blocked"),
            );
          }}
        >
          Copy values
        </button>
        <button type="button" {...stylex.props(styles.button)} onClick={onReset}>
          Reset
        </button>
        <span role="status" {...stylex.props(styles.feedback)}>
          {copied === "copied" && "Copied"}
          {copied === "blocked" && "Copy was blocked. Select the line above."}
        </span>
      </div>
    </section>
  );
}

const styles = stylex.create({
  panel: {
    display: "grid",
    gap: "0.5rem",
    padding: "1rem",
    borderRadius: radius.panel,
    borderWidth: "1px",
    borderStyle: "solid",
    borderColor: color.border,
    backgroundColor: color.raised,
  },
  dial: {
    display: "grid",
    gridTemplateColumns: "1fr auto",
    alignItems: "baseline",
    columnGap: "0.75rem",
  },
  label: {
    fontSize: "0.875rem",
    fontWeight: 500,
  },
  value: {
    fontSize: "0.875rem",
    fontVariantNumeric: "tabular-nums",
    color: color.muted,
  },
  range: {
    gridColumn: "1 / -1",
    width: "100%",
    margin: 0,
    accentColor: color.accent,
    touchAction: "manipulation",
  },
  summary: {
    margin: 0,
    fontSize: "0.8125rem",
    fontVariantNumeric: "tabular-nums",
    color: color.muted,
    userSelect: "all",
  },
  actions: {
    display: "flex",
    flexWrap: "wrap",
    alignItems: "center",
    gap: "0.5rem",
  },
  button: {
    paddingInline: "0.875rem",
    borderRadius: radius.control,
    borderWidth: "1px",
    borderStyle: "solid",
    borderColor: color.border,
    backgroundColor: color.raised,
    color: color.text,
    fontSize: "0.875rem",
    fontWeight: 500,
    cursor: "pointer",
    touchAction: "manipulation",
    transform: { default: "none", ":active": "scale(0.96)" },
    transitionProperty: "transform",
    transitionDuration: "100ms",
    transitionTimingFunction: "ease-out",
  },
  feedback: {
    fontSize: "0.8125rem",
    color: color.muted,
  },
});
