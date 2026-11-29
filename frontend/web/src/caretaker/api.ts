import { z } from "zod/mini";

// The case brain's caretaker (Hausmeister) API (backend/case-brain, docs/CARETAKER.md), reached through the /brain prefix: the
// Vite dev proxy and the host forward it to the case brain. Every response is parsed here, at the boundary.
const BASE = "/brain/api/hausmeister";

export const STATUSES = [
  "open",
  "acknowledged",
  "in_progress",
  "waiting",
  "blocked",
  "done",
  "cancelled",
] as const;
export type TicketStatus = (typeof STATUSES)[number];
export const STATUS_WORDS = {
  open: "Open",
  acknowledged: "Acknowledged",
  in_progress: "In progress",
  waiting: "Waiting",
  blocked: "Blocked",
  done: "Done",
  cancelled: "Cancelled",
} as const satisfies Record<TicketStatus, string>;

const evidenceSchema = z.object({ kind: z.string(), ref: z.string(), quote: z.string() });
const traceSchema = z.object({
  seq: z.number(),
  at: z.string(),
  type: z.string(),
  actor: z.string(),
  summary: z.string(),
  reason: z.string(),
  evidence: z.array(evidenceSchema),
  reasoning: z.array(z.string()),
});
const webLeadSchema = z.object({
  title: z.string(),
  url: z.string(),
  site: z.string(),
  snippet: z.string(),
});
const ticketSchema = z.object({
  id: z.string(),
  title: z.string(),
  building_id: z.string(),
  hausmeister_id: z.string(),
  status: z.enum(STATUSES),
  category: z.string(),
  priority: z.enum(["P1", "P2", "P3", "P4"]),
  unit_id: z.nullable(z.string()),
  case_id: z.nullable(z.string()),
  source: z.string(),
  note: z.string(),
  jobs: z.array(
    z.object({
      job_id: z.optional(z.nullable(z.string())),
      title: z.optional(z.nullable(z.string())),
      vendor: z.optional(z.nullable(z.string())),
      team: z.optional(z.nullable(z.string())),
      eta: z.optional(z.nullable(z.string())),
    }),
  ),
  alternatives: z.nullable(
    z.object({
      area: z.nullable(z.string()),
      trust: z.nullable(z.string()),
      results: z.nullable(z.array(webLeadSchema)),
    }),
  ),
  removed: z.boolean(),
  archived: z.boolean(),
  updated_at: z.string(),
});
export type Ticket = z.infer<typeof ticketSchema>;
const ticketDetailSchema = z.extend(ticketSchema, { history: z.array(traceSchema) });
export type TicketDetail = z.infer<typeof ticketDetailSchema>;
export type TraceEntry = z.infer<typeof traceSchema>;

const caretakerSchema = z.object({
  id: z.string(),
  name: z.string(),
  area: z.string(),
  buildings: z.array(z.object({ id: z.string(), name: z.string() })),
  open: z.number(),
  blocked: z.number(),
});
export type Caretaker = z.infer<typeof caretakerSchema>;
const transitionsSchema = z.object({
  transitions: z.record(z.string(), z.array(z.enum(STATUSES))),
});

async function get<T>(path: string, schema: z.ZodMiniType<T>): Promise<T> {
  const response = await fetch(BASE + path, { headers: { accept: "application/json" } });
  if (!response.ok) throw new Error(`The case brain answered ${response.status}`);
  return schema.parse(await response.json());
}

export const fetchRoster = () => get("", z.array(caretakerSchema));
export const fetchTickets = (caretakerId: string) =>
  get(`/tickets?hausmeister=${encodeURIComponent(caretakerId)}`, z.array(ticketSchema));
export const fetchTicket = (ticketId: string) =>
  get(`/tickets/${encodeURIComponent(ticketId)}`, ticketDetailSchema);
export const fetchTransitions = () =>
  get("/statuses", transitionsSchema).then((s) => s.transitions);

export interface TraceInput {
  readonly by: string;
  readonly reason: string;
  readonly reasoning: readonly string[];
  readonly evidence: readonly {
    kind: "note" | "inspection" | "photo";
    ref: string;
    quote: string;
  }[];
}

export const PRIORITIES = ["P1", "P2", "P3", "P4"] as const;
export type TicketPriority = (typeof PRIORITIES)[number];

export interface CreateTicketInput extends TraceInput {
  readonly title: string;
  readonly building_id: string;
  readonly unit_id: string | null;
  readonly category: string;
  readonly priority: TicketPriority;
  readonly hausmeister_id?: string;
}

/** Creates a new caretaker ticket through the case brain. */
export async function createTicket(input: CreateTicketInput) {
  const response = await fetch(`${BASE}/tickets`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(input),
  });
  if (!response.ok) {
    throw new Error(
      "The ticket was not created. Check the title and reason (at least 3 characters).",
    );
  }
  return ticketDetailSchema.parse(await response.json());
}

/** A traced status change: the case brain refuses it without a reason (422) or for a move it does not allow (409). */
export async function changeStatus(ticketId: string, to: TicketStatus, trace: TraceInput) {
  const response = await fetch(`${BASE}/tickets/${encodeURIComponent(ticketId)}/status`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ to, ...trace }),
  });
  if (response.status === 409)
    throw new Error("That status change is not allowed from the current status.");
  if (!response.ok)
    throw new Error("The change was not saved. Add a reason of at least three characters.");
  return ticketDetailSchema.parse(await response.json());
}

/** Adds or updates the caretaker note on a ticket. */
export async function addTicketNote(ticketId: string, note: string, trace: TraceInput) {
  const response = await fetch(`${BASE}/tickets/${encodeURIComponent(ticketId)}/update`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ note, ...trace }),
  });
  if (!response.ok) {
    throw new Error("The note was not saved. Add at least three characters.");
  }
  return ticketDetailSchema.parse(await response.json());
}

/** Reassigns a ticket to another caretaker on the roster. */
export async function reassignTicket(ticketId: string, to: string, trace: TraceInput) {
  const response = await fetch(`${BASE}/tickets/${encodeURIComponent(ticketId)}/reassign`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ to, ...trace }),
  });
  if (!response.ok) {
    throw new Error("The reassignment was not saved. Add a reason of at least three characters.");
  }
  return ticketDetailSchema.parse(await response.json());
}

const streamEventSchema = z.object({ type: z.string() });

/** Calls `onChange` when any caretaker ticket changes (the case brain's event stream). */
export function subscribeToTickets(onChange: () => void): () => void {
  const source = new EventSource("/brain/api/stream?after=999999999999");
  const listener = (event: MessageEvent<string>) => {
    let data: unknown;
    try {
      data = JSON.parse(event.data);
    } catch {
      return;
    }
    const parsed = streamEventSchema.safeParse(data);
    if (parsed.success && parsed.data.type.startsWith("hm.ticket.")) onChange();
  };
  source.addEventListener("brain", listener);
  return () => {
    source.removeEventListener("brain", listener);
    source.close();
  };
}
