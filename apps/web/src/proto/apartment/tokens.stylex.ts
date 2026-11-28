import * as stylex from "@stylexjs/stylex";

// The colours of src/base.css as StyleX variables, plus the neutrals the harness chrome needs.
export const color = stylex.defineVars({
  text: "#172a24",
  muted: "#4a5c55",
  accent: "#164e3b",
  page: "#f8faf8",
  raised: "#ffffff",
  sunken: "rgba(23, 42, 36, 0.06)",
  border: "rgba(23, 42, 36, 0.12)",
  signal: "#ff6a1a",
});

export const radius = stylex.defineVars({
  control: "0.625rem",
  inner: "0.4375rem",
  panel: "0.875rem",
});
