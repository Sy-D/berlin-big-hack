declare const webRenderer: "redact" | "react-dom";

interface ImportMetaEnv {
  readonly VITE_PUBLIC_RELEASE?: string;
  /** The Poppy staff app's origin (validated in vite.config.ts); unset or empty hides "Log in". */
  readonly VITE_PUBLIC_POPPY_URL?: string;
}
