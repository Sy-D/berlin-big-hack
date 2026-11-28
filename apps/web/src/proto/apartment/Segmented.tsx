import * as stylex from "@stylexjs/stylex";
import { color, radius } from "./tokens.stylex";

type Option<Value extends string> = { value: Value; label: string; shortcut?: string };

type SegmentedProps<Value extends string> = {
  /** Accessible name of the group, and the `name` shared by its radio inputs. */
  label: string;
  options: readonly Option<Value>[];
  value: Value;
  onChange: (value: Value) => void;
};

/**
 * A segmented control built on native radio inputs, so arrow keys, form semantics and the focus
 * ring come from the browser. The input is the visible segment; the text sits on top of it.
 */
export function Segmented<Value extends string>({
  label,
  options,
  value,
  onChange,
}: SegmentedProps<Value>) {
  return (
    <div role="radiogroup" aria-label={label} {...stylex.props(styles.group)}>
      {options.map((option) => (
        <label key={option.value} {...stylex.props(styles.segment)}>
          <input
            type="radio"
            name={label}
            value={option.value}
            checked={option.value === value}
            onChange={() => onChange(option.value)}
            {...stylex.props(styles.input)}
          />
          <span {...stylex.props(styles.text, option.value === value && styles.textChecked)}>
            {option.shortcut && <kbd {...stylex.props(styles.shortcut)}>{option.shortcut}</kbd>}
            {option.label}
          </span>
        </label>
      ))}
    </div>
  );
}

const styles = stylex.create({
  group: {
    display: "inline-flex",
    flexWrap: "wrap",
    gap: "2px",
    padding: "3px",
    borderRadius: radius.control,
    backgroundColor: color.sunken,
  },
  segment: {
    position: "relative",
    display: "inline-flex",
    alignItems: "center",
    minHeight: "2.75rem",
  },
  input: {
    appearance: "none",
    position: "absolute",
    inset: 0,
    margin: 0,
    borderRadius: radius.inner,
    cursor: "pointer",
    touchAction: "manipulation",
    backgroundColor: {
      default: "transparent",
      ":checked": color.raised,
      "@media (hover: hover) and (pointer: fine)": {
        default: "transparent",
        ":hover": "rgba(255, 255, 255, 0.55)",
        ":checked": color.raised,
      },
    },
    boxShadow: {
      default: "none",
      ":checked": "0 0 0 1px rgba(23, 42, 36, 0.06), 0 1px 2px rgba(23, 42, 36, 0.14)",
    },
    transitionProperty: "background-color, box-shadow",
    transitionDuration: "150ms",
    transitionTimingFunction: "ease-out",
  },
  text: {
    position: "relative",
    display: "inline-flex",
    alignItems: "center",
    gap: "0.5rem",
    paddingInline: "0.875rem",
    fontSize: "0.9375rem",
    fontWeight: 500,
    whiteSpace: "nowrap",
    color: color.muted,
    pointerEvents: "none",
  },
  textChecked: {
    color: color.text,
  },
  shortcut: {
    minWidth: "1.25rem",
    paddingInline: "0.25rem",
    borderRadius: "0.25rem",
    borderWidth: "1px",
    borderStyle: "solid",
    borderColor: color.border,
    fontFamily: "inherit",
    fontSize: "0.75rem",
    lineHeight: "1.125rem",
    fontVariantNumeric: "tabular-nums",
    textAlign: "center",
  },
});
