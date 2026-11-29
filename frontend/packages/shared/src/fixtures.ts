const districts = ["Mitte", "Kreuzberg", "Neukölln", "Wedding", "Pankow"];

export const units = Array.from({ length: 2_000 }, (_, index) => {
  const number = index + 1;
  return {
    id: `unit-${number}`,
    name: `Apartment ${String(number).padStart(4, "0")}`,
    district: districts[index % districts.length] ?? "Mitte",
  };
});

export const reservations = units.map((unit, index) => ({
  id: `reservation-${index + 1}`,
  unitId: unit.id,
  nights: 1 + (index % 12),
}));
