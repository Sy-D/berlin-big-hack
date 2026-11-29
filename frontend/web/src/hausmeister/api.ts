import { z } from "zod/mini";

// The case brain's Hausmeister API (backend/case-brain, docs/HAUSMEISTER.md), reached through the /brain prefix: the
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

const hausmeisterSchema = z.object({
  id: z.string(),
  name: z.string(),
  area: z.string(),
  buildings: z.array(z.object({ id: z.string(), name: z.string() })),
  open: z.number(),
  blocked: z.number(),
});
export type Hausmeister = z.infer<typeof hausmeisterSchema>;
const transitionsSchema = z.object({
  transitions: z.record(z.string(), z.array(z.enum(STATUSES))),
});

async function get<T>(path: string, schema: z.ZodMiniType<T>): Promise<T> {
  const response = await fetch(BASE + path, { headers: { accept: "application/json" } });
  if (!response.ok) throw new Error(`The case brain answered ${response.status}`);
  return schema.parse(await response.json());
}

export const fetchRoster = () => get("", z.array(hausmeisterSchema));
export const fetchTickets = (hausmeisterId: string) =>
  get(`/tickets?hausmeister=${encodeURIComponent(hausmeisterId)}`, z.array(ticketSchema));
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

export const CATEGORIES = [
  "heating_hot_water",
  "broken_item",
  "safety",
  "wifi",
  "lock_battery",
  "access",
  "cleanliness",
  "pests",
  "noise_rules",
  "default",
] as const;
export type Category = (typeof CATEGORIES)[number];
export type Priority = Ticket["priority"];

async function send(path: string, body: string) {
  const response = await fetch(BASE + path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body,
  });
  if (response.status === 409)
    throw new Error("That change is not allowed from the ticket's current status.");
  if (response.status === 422)
    throw new Error("The change was not saved. Add a reason of at least three characters.");
  if (!response.ok) throw new Error(`The case brain answered ${response.status}.`);
  return ticketDetailSchema.parse(await response.json());
}
const ticketPath = (ticketId: string, action: string) =>
  `/tickets/${encodeURIComponent(ticketId)}/${action}`;

/** A traced status change: the case brain refuses it without a reason (422) or for a move it does not allow (409). */
export const changeStatus = (ticketId: string, to: TicketStatus, trace: TraceInput) =>
  send(ticketPath(ticketId, "status"), JSON.stringify({ to, ...trace }));
/** Hand the ticket to another Hausmeister. */
export const reassignTicket = (ticketId: string, to: string, trace: TraceInput) =>
  send(ticketPath(ticketId, "reassign"), JSON.stringify({ to, ...trace }));
/** Change priority or the note. */
export const updateTicket = (
  ticketId: string,
  change: { readonly priority?: Priority; readonly note?: string },
  trace: TraceInput,
) => send(ticketPath(ticketId, "update"), JSON.stringify({ ...change, ...trace }));
/** Remove (kept in the log) or archive (read only). */
export const closeTicket = (ticketId: string, how: "remove" | "archive", trace: TraceInput) =>
  send(ticketPath(ticketId, how), JSON.stringify(trace));

export interface NewTicket {
  readonly title: string;
  readonly building_id: string;
  readonly unit_id: string | null;
  readonly category: Category;
  readonly priority: Priority;
}
/** Open a ticket by hand for a building or one flat. */
export const createTicket = (ticket: NewTicket, trace: TraceInput) =>
  send("/tickets", JSON.stringify({ ...ticket, ...trace }));

const streamEventSchema = z.object({ type: z.string() });

/** Calls `onChange` when any Hausmeister ticket changes (the case brain's event stream). */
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
