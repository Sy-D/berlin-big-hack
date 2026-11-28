import { QueryClient, queryOptions } from "@tanstack/react-query";

export const queryClient = new QueryClient();

export const unitsQuery = queryOptions({
  queryKey: ["units"],
  queryFn: async () => (await import("@spare-key/shared/fixtures")).units,
  staleTime: 60_000,
});

export const unitQuery = (unitId: string) =>
  queryOptions({
    queryKey: ["units", unitId],
    queryFn: async () =>
      (await import("@spare-key/shared/fixtures")).units.find((unit) => unit.id === unitId) ?? null,
    staleTime: 60_000,
  });

export const reservationQuery = (unitId: string) =>
  queryOptions({
    queryKey: ["reservations", unitId],
    queryFn: async () => {
      const { reservations } = await import("@spare-key/shared/fixtures");
      await new Promise<void>((resolve) => setTimeout(resolve, 350));
      return reservations.find((reservation) => reservation.unitId === unitId) ?? null;
    },
    staleTime: 60_000,
  });
