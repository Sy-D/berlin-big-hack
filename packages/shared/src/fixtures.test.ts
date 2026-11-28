import { expect, test } from "bun:test";
import { reservations, units } from "./fixtures";

test("the fixture inventory has one distinct reservation per unit", () => {
  const ids = new Set(units.map((unit) => unit.id));
  const bookedIds = new Set(reservations.map((reservation) => reservation.unitId));
  expect(ids.size).toBe(2_000);
  expect(ids.size).toBe(units.length);
  expect(bookedIds.size).toBe(reservations.length);
  expect(bookedIds).toEqual(ids);
  expect(units[1998]?.name).toBe("Apartment 1999");
});
