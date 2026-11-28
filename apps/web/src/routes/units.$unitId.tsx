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
      <p role="status" className="min-h-5 text-muted-foreground">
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
      <h1 className="font-heading text-2xl font-semibold">{unit.name}</h1>
      <p className="mt-1 text-muted-foreground">{unit.district}</p>
      <h2 className="mt-8 font-heading text-lg font-medium">Reservation</h2>
      <div className="mt-2">
        <Suspense fallback={<p role="status">Loading reservation…</p>}>
          <Reservation unitId={unit.id} />
        </Suspense>
      </div>
      <div className="mt-6 flex flex-wrap items-center gap-3">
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
