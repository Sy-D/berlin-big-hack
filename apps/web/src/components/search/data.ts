import { z } from "zod";

export const TICKET_STATUSES = ["open", "technician", "guest", "fixed"] as const;
export type TicketStatus = (typeof TICKET_STATUSES)[number];
export const STATUS_LABEL = {
  open: "Open",
  technician: "With technician",
  guest: "Waiting on guest",
  fixed: "Fixed",
} as const satisfies Record<TicketStatus, string>;

export const PROBLEMS = ["hotWater", "heating", "keyBox", "wifi", "leak"] as const;
export type Problem = (typeof PROBLEMS)[number];
export const PROBLEM_LABEL = {
  hotWater: "Hot water",
  heating: "Heating",
  keyBox: "Key box",
  wifi: "Wi-Fi",
  leak: "Leak",
} as const satisfies Record<Problem, string>;

export const URGENCIES = ["high", "medium", "low"] as const;
export type Urgency = (typeof URGENCIES)[number];
export const URGENCY_LABEL = {
  high: "High",
  medium: "Medium",
  low: "Low",
} as const satisfies Record<Urgency, string>;

const citySchema = z.object({ id: z.string().min(1), name: z.string().min(1) });
const buildingSchema = z.object({
  id: z.string().min(1),
  cityId: z.string().min(1),
  name: z.string().min(1),
  /** Unit numbers as they read on the door. */
  units: z.array(z.string().min(1)).min(1),
});
const ticketSchema = z.object({
  id: z.string().regex(/^T-\d+$/),
  unitId: z.string().min(1),
  title: z.string().min(1),
  problem: z.enum(PROBLEMS),
  status: z.enum(TICKET_STATUSES),
  urgency: z.enum(URGENCIES),
  openedAt: z.iso.datetime(),
});

const portfolioSchema = z
  .object({
    cities: z.array(citySchema),
    buildings: z.array(buildingSchema),
    tickets: z.array(ticketSchema),
  })
  .superRefine((portfolio, context) => {
    const cityIds = new Set(portfolio.cities.map((city) => city.id));
    const unitIds = new Set(
      portfolio.buildings.flatMap((building) =>
        building.units.map((unit) => unitId(building.id, unit)),
      ),
    );
    for (const building of portfolio.buildings) {
      if (!cityIds.has(building.cityId)) {
        context.addIssue({ code: "custom", message: `Unknown city for ${building.id}` });
      }
    }
    for (const ticket of portfolio.tickets) {
      if (!unitIds.has(ticket.unitId)) {
        context.addIssue({ code: "custom", message: `Unknown unit for ${ticket.id}` });
      }
    }
  });

export type City = z.infer<typeof citySchema>;
export type Building = z.infer<typeof buildingSchema>;
export type Ticket = z.infer<typeof ticketSchema>;
export type Portfolio = z.infer<typeof portfolioSchema>;

/** A unit's id across the portfolio: the building id and the number on the door, as in `berlin-demo/4`. */
export function unitId(buildingId: string, unit: string) {
  return `${buildingId}/${unit}`;
}

export function parsePortfolio(input: z.input<typeof portfolioSchema>): Portfolio {
  return portfolioSchema.parse(input);
}

/**
 * Demo data. `berlin-demo` is the building the landing page draws in 3D (units 1 to 9); its tickets follow the
 * landing story: the riser shared by Units 1, 4 and 7, the key box in Unit 2, Wi-Fi in 5, a leak in 6, heating in 8.
 */
export const demoPortfolio = parsePortfolio({
  cities: [
    { id: "berlin", name: "Berlin" },
    { id: "hamburg", name: "Hamburg" },
    { id: "munich", name: "Munich" },
  ],
  buildings: [
    {
      id: "berlin-demo",
      cityId: "berlin",
      name: "Kastanienallee 12",
      units: ["1", "2", "3", "4", "5", "6", "7", "8", "9"],
    },
    {
      id: "berlin-oderberger",
      cityId: "berlin",
      name: "Oderberger Straße 3",
      units: ["1", "2", "3", "4", "5", "6"],
    },
    {
      id: "hamburg-schanze",
      cityId: "hamburg",
      name: "Schulterblatt 58",
      units: ["1", "2", "3", "4", "5", "6"],
    },
    {
      id: "munich-glockenbach",
      cityId: "munich",
      name: "Fraunhoferstraße 9",
      units: ["1", "2", "3", "4"],
    },
  ],
  tickets: [
    {
      id: "T-1042",
      unitId: "berlin-demo/4",
      title: "No hot water in the shower",
      problem: "hotWater",
      status: "open",
      urgency: "high",
      openedAt: "2026-11-29T07:40:00Z",
    },
    {
      id: "T-1039",
      unitId: "berlin-demo/7",
      title: "Shower runs cold after a minute",
      problem: "hotWater",
      status: "open",
      urgency: "high",
      openedAt: "2026-11-28T21:15:00Z",
    },
    {
      id: "T-1017",
      unitId: "berlin-demo/4",
      title: "Key box code did not work",
      problem: "keyBox",
      status: "fixed",
      urgency: "medium",
      openedAt: "2026-11-20T15:05:00Z",
    },
    {
      id: "T-1040",
      unitId: "berlin-demo/2",
      title: "Key box will not open",
      problem: "keyBox",
      status: "technician",
      urgency: "high",
      openedAt: "2026-11-29T06:55:00Z",
    },
    {
      id: "T-1036",
      unitId: "berlin-demo/5",
      title: "Wi-Fi drops every few minutes",
      problem: "wifi",
      status: "guest",
      urgency: "low",
      openedAt: "2026-11-27T18:30:00Z",
    },
    {
      id: "T-1041",
      unitId: "berlin-demo/6",
      title: "Water under the kitchen sink",
      problem: "leak",
      status: "open",
      urgency: "high",
      openedAt: "2026-11-29T08:10:00Z",
    },
    {
      id: "T-1033",
      unitId: "berlin-demo/8",
      title: "Radiator in the bedroom stays cold",
      problem: "heating",
      status: "technician",
      urgency: "medium",
      openedAt: "2026-11-26T09:20:00Z",
    },
    {
      id: "T-1025",
      unitId: "berlin-oderberger/4",
      title: "Heating clicks at night",
      problem: "heating",
      status: "fixed",
      urgency: "low",
      openedAt: "2026-11-22T22:00:00Z",
    },
    {
      id: "T-1038",
      unitId: "berlin-oderberger/2",
      title: "Bathroom tap is dripping",
      problem: "leak",
      status: "open",
      urgency: "medium",
      openedAt: "2026-11-28T11:45:00Z",
    },
    {
      id: "T-1035",
      unitId: "hamburg-schanze/4",
      title: "Guest cannot join the Wi-Fi",
      problem: "wifi",
      status: "guest",
      urgency: "medium",
      openedAt: "2026-11-27T16:10:00Z",
    },
    {
      id: "T-1030",
      unitId: "hamburg-schanze/1",
      title: "Boiler shows an error light",
      problem: "hotWater",
      status: "technician",
      urgency: "high",
      openedAt: "2026-11-25T07:00:00Z",
    },
    {
      id: "T-1028",
      unitId: "munich-glockenbach/3",
      title: "Lockbox battery is low",
      problem: "keyBox",
      status: "open",
      urgency: "low",
      openedAt: "2026-11-24T13:30:00Z",
    },
  ],
});
