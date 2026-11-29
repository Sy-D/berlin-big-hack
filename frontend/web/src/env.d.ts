declare const webRenderer: "redact" | "react-dom";

interface ImportMetaEnv {
  readonly VITE_PUBLIC_RELEASE?: string;
  /** The Poppy staff app's origin (validated in vite.config.ts); defaults to http://localhost:3100. */
  readonly VITE_PUBLIC_POPPY_URL?: string;
  /** The case-brain dashboard URL (validated in vite.config.ts); defaults to http://localhost:8000/. */
  readonly VITE_PUBLIC_BRAIN_DASHBOARD_URL?: string;
}
