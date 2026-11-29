import { useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, notFound } from "@tanstack/react-router";
import { lazy, Suspense, useState } from "react";
import { z } from "zod/mini";
import { Button } from "@/components/ui/button";
import { Dialog, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { reservationQuery, unitQuery } from "../queries";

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

function NoteForm() {
  const [savedNote, setSavedNote] = useState("");

  return (
    <form
      method="post"
      className="grid gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        const note = noteSchema.safeParse(new FormData(event.currentTarget).get("note"));
        setSavedNote(note.success ? `Preview: ${note.data}` : "Enter a note of 1–200 characters.");
      }}
    >
      <Label htmlFor="unit-note">Note</Label>
      <Input id="unit-note" name="note" required maxLength={200} />
      <Button type="submit" className="mt-2 justify-self-start">
        Preview note
      </Button>
      <p role="status" className="min-h-5 text-sm text-muted-foreground">
        {savedNote}
      </p>
    </form>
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
  const [showChart, setShowChart] = useState(false);

  if (!unit) throw notFound();

  return (
    <>
      <p className="inline-flex rounded-md bg-lime px-3 py-1.5 font-mono text-xs leading-none uppercase">
        {unit.district}
      </p>
      <h1 className="mt-4 font-heading text-4xl font-normal text-balance sm:text-5xl">
        {unit.name}
      </h1>
      <section className="mt-10 rounded-card bg-muted p-6 lg:p-8" aria-labelledby="reservation">
        <h2 id="reservation" className="font-heading text-2xl font-normal">
          Reservation
        </h2>
        <div className="mt-2 text-muted-foreground">
          <Suspense fallback={<p role="status">Loading reservation…</p>}>
            <Reservation unitId={unit.id} />
          </Suspense>
        </div>
      </section>
      <div className="mt-8 flex flex-wrap items-center gap-2">
        <DialogTrigger>
          <Button>Preview a note</Button>
          <Dialog>
            <DialogHeader>
              <DialogTitle>Preview a unit note</DialogTitle>
            </DialogHeader>
            <NoteForm />
          </Dialog>
        </DialogTrigger>
        <Button
          variant="outline"
          onHoverStart={warmChart}
          onFocus={warmChart}
          onPressStart={warmChart}
          onPress={() => setShowChart(true)}
          isDisabled={showChart}
        >
          Show chart
        </Button>
      </div>
      {showChart && (
        <Suspense fallback={<p role="status">Loading chart…</p>}>
          <Chart unitId={unit.id} />
        </Suspense>
      )}
    </>
  );
}
