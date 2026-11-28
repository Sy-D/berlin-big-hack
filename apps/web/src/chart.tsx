import { useSuspenseQuery } from "@tanstack/react-query";
import { reservationQuery } from "./queries";

export default function Chart({ unitId }: { unitId: string }) {
  const { data } = useSuspenseQuery(reservationQuery(unitId));
  if (!data) return null;

  return (
    <figure className="mt-6 grid max-w-sm gap-2">
      <figcaption className="text-sm font-medium">
        Reservation length: {data.nights} nights
      </figcaption>
      <meter
        aria-label="Reservation length in nights"
        min={0}
        max={12}
        value={data.nights}
        className="w-full"
      />
    </figure>
  );
}
