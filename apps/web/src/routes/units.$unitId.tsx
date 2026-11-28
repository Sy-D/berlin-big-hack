import * as stylex from "@stylexjs/stylex";
import { useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, notFound } from "@tanstack/react-router";
import { lazy, Suspense, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { z } from "zod/mini";
import { reservationQuery, unitQuery } from "../queries";
import { styles } from "../styles";

const unitIdSchema = z.string().check(z.regex(/^unit-[1-9]\d{0,3}$/));
const noteSchema = z.string().check(z.trim(), z.minLength(1), z.maxLength(200));
const loadChart = () => import("../chart");
const Chart = lazy(loadChart);

export const Route = createFileRoute("/units/$unitId")({
  loader: async ({ context, params }) => {
    if (!unitIdSchema.safeParse(params.unitId).success) throw notFound();
    const options = unitQuery(params.unitId);
    if (!(await context.queryClient.query(options))) throw notFound();
    void context.queryClient.prefetchQuery(reservationQuery(params.unitId));
  },
  remountDeps: ({ params }) => params,
  component: UnitDetail,
});

function Reservation({ unitId }: { unitId: string }) {
  const { data } = useSuspenseQuery(reservationQuery(unitId));
  return (
    <p>
      {data
        ? `Fixture reservation: ${data.nights} ${data.nights === 1 ? "night" : "nights"}`
        : "No reservation"}
    </p>
  );
}

function NotesDialog({ onClose }: { onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [savedNote, setSavedNote] = useState("");

  useLayoutEffect(() => {
    dialog.current?.showModal();
  }, []);

  return createPortal(
    <dialog aria-labelledby="note-title" ref={dialog} onClose={onClose}>
      <h2 id="note-title">Preview a unit note</h2>
      <form
        method="post"
        {...stylex.props(styles.form)}
        onSubmit={(event) => {
          event.preventDefault();
          const note = noteSchema.safeParse(new FormData(event.currentTarget).get("note"));
          setSavedNote(
            note.success ? `Preview: ${note.data}` : "Enter a note of 1–200 characters.",
          );
        }}
      >
        <label htmlFor="unit-note">Note</label>
        <input id="unit-note" name="note" required maxLength={200} />
        <button type="submit">Preview note</button>
        <p role="status">{savedNote}</p>
      </form>
      <button type="button" onClick={() => dialog.current?.close()}>
        Close
      </button>
    </dialog>,
    document.body,
  );
}

function warmChart() {
  void loadChart().catch(() => {
    // Opening the chart sends a failed import to the route's error component.
  });
}

function UnitDetail() {
  const { unitId } = Route.useParams();
  const { data: unit } = useSuspenseQuery(unitQuery(unitId));
  const [showNote, setShowNote] = useState(false);
  const [showChart, setShowChart] = useState(false);

  if (!unit) throw notFound();

  return (
    <>
      <h1>{unit.name}</h1>
      <p>{unit.district}</p>
      <h2>Reservation</h2>
      <Suspense fallback={<p role="status">Loading reservation…</p>}>
        <Reservation unitId={unit.id} />
      </Suspense>
      <div {...stylex.props(styles.controls)}>
        <button type="button" onClick={() => setShowNote(true)}>
          Preview a note
        </button>
        <button
          type="button"
          onPointerEnter={warmChart}
          onFocus={warmChart}
          onPointerDown={warmChart}
          onClick={() => setShowChart(true)}
          disabled={showChart}
        >
          Show chart
        </button>
      </div>
      {showNote && <NotesDialog onClose={() => setShowNote(false)} />}
      {showChart && (
        <Suspense fallback={<p role="status">Loading chart…</p>}>
          <Chart unitId={unit.id} />
        </Suspense>
      )}
    </>
  );
}
