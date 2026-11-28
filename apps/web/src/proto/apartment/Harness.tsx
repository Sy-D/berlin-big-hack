import * as stylex from "@stylexjs/stylex";
import { getRouteApi } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { Controls } from "./Controls";
import { assetIds, assets, lookIds, looks, viewIds, views } from "./registry";
import type { AssetId, LookId, Tuning, ViewId } from "./registry";
import { Segmented } from "./Segmented";
import type { Contents, Stage } from "./stage";
import { color, radius } from "./tokens.stylex";

const route = getRouteApi("/proto/apartment");

const lookOptions = lookIds.map((id, index) => ({
  value: id,
  label: looks[id].name,
  shortcut: String(index + 1),
}));
const viewOptions = viewIds.map((id) => ({ value: id, label: views[id].name }));
const defaultTunings = {
  flat: looks.flat.defaults,
  studio: looks.studio.defaults,
  baked: looks.baked.defaults,
  textured: looks.textured.defaults,
  ops: looks.ops.defaults,
} satisfies Record<LookId, Tuning>;

const pixels = ({ width, height }: { width: number; height: number }) => `${width} × ${height} px`;

/** What the browser loaded for the drawn look, in words. */
function describe({ vertexColours, lightMap, detailMaps }: Contents) {
  const parts: string[] = [];
  if (vertexColours) parts.push("ambient occlusion in vertex colours");
  if (lightMap) parts.push(`lightmap ${pixels(lightMap)}`);
  if (detailMaps.length > 0) {
    const sizes = [...new Set(detailMaps.map(pixels))].join(" and ");
    parts.push(
      `${detailMaps.length} detail ${detailMaps.length === 1 ? "texture" : "textures"}, ${sizes}`,
    );
  }
  return parts.length > 0 ? parts.join(" · ") : "no textures";
}

export function Harness() {
  const { v: lookId } = route.useSearch();
  const navigate = route.useNavigate();
  const fullCanvas = useRef<HTMLCanvasElement>(null);
  const fullLabel = useRef<HTMLDivElement>(null);
  const tileCanvas = useRef<HTMLCanvasElement>(null);
  const tileLabel = useRef<HTMLDivElement>(null);
  const [stage, setStage] = useState<Stage | null>(null);
  const [failure, setFailure] = useState<"webgl" | "model" | null>(null);
  const [drawn, setDrawn] = useState<{ look: LookId; contents: Contents } | null>(null);
  const [view, setView] = useState<ViewId>("unit");
  const [selection, setSelection] = useState<AssetId | null>(null);
  const [widened, setWidened] = useState(false);
  const [tunings, setTunings] = useState(defaultTunings);
  const look = looks[lookId];

  useEffect(() => {
    let created: Stage | null = null;
    let live = true;
    void import("./stage").then(
      ({ createStage }) => {
        const mounts = [
          { canvas: fullCanvas.current, label: fullLabel.current },
          { canvas: tileCanvas.current, label: tileLabel.current },
        ].flatMap(({ canvas, label }) => (canvas && label ? [{ canvas, label }] : []));
        if (!live || mounts.length !== 2) return;
        try {
          created = createStage(mounts, setSelection);
          setStage(created);
        } catch {
          setFailure("webgl");
        }
      },
      () => setFailure("model"),
    );
    return () => {
      live = false;
      created?.dispose();
    };
  }, []);

  useEffect(() => {
    if (!stage) return;
    let live = true;
    // The tuning is read once per switch on purpose. Later slider moves go through setTuning.
    stage.setLook(lookId, tunings[lookId]).then(
      (contents) => {
        if (live && contents) setDrawn({ look: lookId, contents });
      },
      () => {
        if (live) setFailure("model");
      },
    );
    return () => {
      live = false;
    };
  }, [stage, lookId]);

  useEffect(() => {
    if (drawn) stage?.setTuning(tunings[drawn.look]);
  }, [stage, drawn, tunings]);
  useEffect(() => stage?.setView(view), [stage, view]);
  useEffect(() => stage?.setSelection(selection), [stage, selection]);
  useEffect(() => stage?.setScope(widened), [stage, widened]);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (event.key === "Escape") setSelection(null);
      const next = lookIds[Number(event.key) - 1];
      if (next) void navigate({ search: { v: next }, replace: true });
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [navigate]);

  const labelText = widened
    ? selection && selection !== "Asset_Riser"
      ? `${assets[selection].name} · ${assets[selection].room}`
      : "Heating riser · 2 units affected"
    : selection
      ? `${assets[selection].name} · ${assets[selection].room}`
      : "";
  const sceneName = `Apartment cutaway, ${look.name} look, ${views[view].name} view`;

  return (
    <section data-look={drawn?.look ?? ""} {...stylex.props(styles.page)}>
      <header {...stylex.props(styles.header)}>
        <h1 {...stylex.props(styles.title)}>Apartment look</h1>
        <p {...stylex.props(styles.lede)}>
          Five ways to render the unit for issue #4, each doing the same job. Keys 1–5 switch the
          variant.
        </p>
        <Segmented
          label="Look variant"
          options={lookOptions}
          value={lookId}
          onChange={(next) => void navigate({ search: { v: next }, replace: true })}
        />
        <div {...stylex.props(styles.about)}>
          <p {...stylex.props(styles.axis)}>{look.axis}</p>
          {drawn?.look === lookId && (
            <p {...stylex.props(styles.asset)}>
              <strong {...stylex.props(styles.badge)}>Asset</strong>{" "}
              {`${look.model.replace("/models/", "")} · ${describe(drawn.contents)}`}
            </p>
          )}
        </div>
      </header>

      {failure ? (
        <div role="alert" {...stylex.props(styles.failure)}>
          <p {...stylex.props(styles.failureText)}>
            {failure === "webgl"
              ? "This browser could not start WebGL. Showing the Blender still of the unit instead."
              : "The apartment model did not load. Reload the page to try again."}
          </p>
          <img
            src="/models/apartment_unit.png"
            width="960"
            height="720"
            alt="Rendered still of the furnished unit, seen from the south-west"
            {...stylex.props(styles.still)}
          />
        </div>
      ) : (
        <div {...stylex.props(styles.layout)}>
          <div {...stylex.props(styles.column)}>
            <div {...stylex.props(styles.view, backdrops[lookId])}>
              <canvas
                ref={fullCanvas}
                role="img"
                aria-label={sceneName}
                {...stylex.props(styles.canvas)}
              />
              <div ref={fullLabel} aria-hidden="true" {...stylex.props(styles.label)}>
                {labelText}
              </div>
              {!drawn && (
                <p role="status" {...stylex.props(styles.loading)}>
                  Loading 3D view…
                </p>
              )}
            </div>
            <p role="status" {...stylex.props(styles.readout)}>
              {labelText || "Nothing selected. Click an asset in the view, or use the buttons."}
            </p>
            <div {...stylex.props(styles.row)}>
              <Segmented label="Camera" options={viewOptions} value={view} onChange={setView} />
              <button
                type="button"
                aria-pressed={widened}
                {...stylex.props(styles.chip, widened && styles.chipPressed)}
                onClick={() => {
                  setWidened(!widened);
                  if (!widened) setView("building");
                  else if (view === "building") setView("unit");
                }}
              >
                Scope widened
              </button>
            </div>
            <div role="group" aria-label="Assets" {...stylex.props(styles.row)}>
              {assetIds.map((id) => (
                <button
                  key={id}
                  type="button"
                  aria-pressed={selection === id}
                  {...stylex.props(styles.chip, selection === id && styles.chipPressed)}
                  onClick={() => setSelection(selection === id ? null : id)}
                >
                  {assets[id].name}
                </button>
              ))}
            </div>
          </div>

          <div {...stylex.props(styles.column)}>
            <figure {...stylex.props(styles.figure)}>
              <div {...stylex.props(styles.view, styles.tile, backdrops[lookId])}>
                <canvas
                  ref={tileCanvas}
                  role="img"
                  aria-label={`${sceneName}, 320 pixel tile`}
                  {...stylex.props(styles.canvas)}
                />
                <div
                  ref={tileLabel}
                  aria-hidden="true"
                  {...stylex.props(styles.label, styles.tileLabel)}
                >
                  {labelText}
                </div>
              </div>
              <figcaption {...stylex.props(styles.caption)}>Tile preview, 320 px wide</figcaption>
            </figure>
            <Controls
              look={look.name}
              tuning={tunings[lookId]}
              onChange={(tuning) => setTunings({ ...tunings, [lookId]: tuning })}
              onReset={() => setTunings({ ...tunings, [lookId]: look.defaults })}
            />
          </div>
        </div>
      )}
    </section>
  );
}

const wide = "@media (min-width: 62rem)";

const styles = stylex.create({
  // The app shell is 48rem wide. The harness breaks out of it to fit the view beside the tile.
  page: {
    display: "grid",
    gap: "1.25rem",
    width: "min(76rem, calc(100vw - 4rem))",
    marginInlineStart: "calc(50% - min(38rem, 50vw - 2rem))",
    paddingBlock: "1rem 3rem",
    color: color.text,
    WebkitFontSmoothing: "antialiased",
  },
  header: {
    display: "grid",
    justifyItems: "start",
    gap: "0.75rem",
  },
  title: {
    margin: 0,
    fontSize: "1.625rem",
    lineHeight: 1.2,
    letterSpacing: "-0.015em",
    textWrap: "balance",
  },
  lede: {
    margin: 0,
    maxWidth: "65ch",
    color: color.muted,
  },
  // Tall enough for the axis line plus the asset note, so the view below does not move while
  // the note is away during a variant switch.
  about: {
    display: "grid",
    alignContent: "start",
    gap: "0.375rem",
    minHeight: "3.5rem",
  },
  axis: {
    margin: 0,
    fontSize: "0.9375rem",
  },
  asset: {
    display: "flex",
    flexWrap: "wrap",
    alignItems: "baseline",
    gap: "0.5rem",
    margin: 0,
    fontSize: "0.875rem",
    color: color.muted,
  },
  badge: {
    paddingInline: "0.5rem",
    borderRadius: "999px",
    backgroundColor: color.sunken,
    color: color.text,
    fontSize: "0.8125rem",
    fontWeight: 600,
    lineHeight: "1.5rem",
  },
  layout: {
    display: "grid",
    alignItems: "start",
    gap: "1.5rem",
    gridTemplateColumns: { default: "minmax(0, 1fr)", [wide]: "minmax(0, 1fr) 20rem" },
  },
  column: {
    display: "grid",
    gap: "0.75rem",
    minWidth: 0,
  },
  view: {
    position: "relative",
    overflow: "hidden",
    aspectRatio: "4 / 3",
    borderRadius: radius.panel,
    boxShadow: "inset 0 0 0 1px rgba(23, 42, 36, 0.08)",
    isolation: "isolate",
  },
  tile: {
    width: "20rem",
    maxWidth: "100%",
  },
  canvas: {
    display: "block",
    width: "100%",
    height: "100%",
    cursor: "pointer",
    touchAction: "manipulation",
  },
  label: {
    position: "absolute",
    top: 0,
    left: 0,
    display: { default: "block", ":empty": "none" },
    paddingBlock: "0.25rem",
    paddingInline: "0.625rem",
    borderRadius: "999px",
    backgroundColor: color.text,
    color: "#ffffff",
    fontSize: "0.8125rem",
    fontWeight: 600,
    lineHeight: "1.25rem",
    whiteSpace: "nowrap",
    boxShadow: "0 1px 2px rgba(23, 42, 36, 0.2), 0 4px 12px rgba(23, 42, 36, 0.18)",
    pointerEvents: "none",
    userSelect: "none",
  },
  tileLabel: {
    paddingInline: "0.5rem",
    fontSize: "0.75rem",
    lineHeight: "1.125rem",
  },
  loading: {
    position: "absolute",
    inset: 0,
    display: "grid",
    placeItems: "center",
    margin: 0,
    color: color.muted,
  },
  readout: {
    margin: 0,
    minHeight: "1.5rem",
    fontSize: "0.9375rem",
    color: color.muted,
  },
  row: {
    display: "flex",
    flexWrap: "wrap",
    alignItems: "center",
    gap: "0.5rem",
  },
  chip: {
    paddingInline: "0.875rem",
    borderRadius: radius.control,
    borderWidth: "1px",
    borderStyle: "solid",
    borderColor: color.border,
    backgroundColor: color.raised,
    color: color.text,
    fontSize: "0.9375rem",
    fontWeight: 500,
    cursor: "pointer",
    touchAction: "manipulation",
    transform: { default: "none", ":active": "scale(0.96)" },
    // Only the press moves. The pressed colours switch at once, like the variant swap.
    transitionProperty: "transform",
    transitionDuration: "100ms",
    transitionTimingFunction: "ease-out",
  },
  chipPressed: {
    borderColor: color.text,
    backgroundColor: color.text,
    color: "#ffffff",
  },
  figure: {
    display: "grid",
    gap: "0.375rem",
    margin: 0,
  },
  caption: {
    fontSize: "0.8125rem",
    color: color.muted,
  },
  failure: {
    display: "grid",
    gap: "0.75rem",
    maxWidth: "48rem",
  },
  failureText: {
    margin: 0,
  },
  still: {
    display: "block",
    width: "100%",
    height: "auto",
  },
});

// Solid colours, not gradients: the canvas is transparent, and the page behind it is the backdrop.
const backdrops = stylex.create({
  flat: { backgroundColor: color.page },
  studio: { backgroundColor: "#e8e5e0" },
  baked: { backgroundColor: "#aba5be" },
  textured: { backgroundColor: "#aba5be" },
  ops: { backgroundColor: "#ffffff" },
});
