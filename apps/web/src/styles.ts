import * as stylex from "@stylexjs/stylex";

export const styles = stylex.create({
  shell: {
    maxWidth: "48rem",
    marginInline: "auto",
    padding: "1.5rem",
  },
  controls: {
    display: "flex",
    flexWrap: "wrap",
    gap: "0.75rem",
    alignItems: "center",
  },
  image: {
    display: "block",
    marginBlockStart: "1rem",
  },
  form: {
    display: "grid",
    gap: "0.5rem",
    marginBlock: "1rem",
    maxWidth: "32rem",
  },
});
