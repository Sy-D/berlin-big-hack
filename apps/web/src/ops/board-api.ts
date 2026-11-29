import { queryOptions } from "@tanstack/react-query";
import { z } from "./zod";

// Response shapes of the case API (apps/api/src/case-routes.ts). Objects are not strict so that new
// server fields do not break the board. Guest messages and `because` lines are untrusted text: they
// are rendered as text nodes only.
const caseLinkSchema = z.object({
  caseId: z.string(),
  unitId: z.string(),
  unitLabel: z.string(),
  message: z.string(),
  status: z.string(),
});

export const waitingOnValues = ["operations", "technician", "guest", "closed"] as const;

const ticketSchema = z.object({
  id: z.string(),
  buildingId: z.string(),
  title: z.string(),
  scope: z.enum(["reservation", "unit", "multi_unit"]),
  ownerTeam: z.string(),
  assigneeId: z.nullable(z.string()),
  waitingOn: z.enum(waitingOnValues),
  status: z.enum(["open", "assigned", "blocked", "done"]),
  priority: z.enum(["normal", "urgent", "emergency"]),
  acknowledgedAt: z.nullable(z.iso.datetime()),
  ackDueAt: z.iso.datetime(),
  resolveDueAt: z.iso.datetime(),
  seed: z.nullable(z.literal("demo")),
  cases: z.array(caseLinkSchema),
  because: z.optional(z.nullable(z.string())),
});

const approvalSchema = z.object({
  id: z.string(),
  caseId: z.string(),
  ticketId: z.nullable(z.string()),
  kind: z.enum(["scope", "action"]),
  unitIds: z.nullable(z.array(z.string())),
  stepId: z.nullable(z.string()),
  because: z.string(),
  message: z.string(),
});

export const boardSchema = z.object({
  groups: z.object({
    operations: z.array(ticketSchema),
    technician: z.array(ticketSchema),
    guest: z.array(ticketSchema),
    closed: z.array(ticketSchema),
  }),
  approvals: z.array(approvalSchema),
});

export type Board = z.infer<typeof boardSchema>;
export type Ticket = z.infer<typeof ticketSchema>;
export type Approval = z.infer<typeof approvalSchema>;

/** The server answered 401 or 403: there is no full staff session. */
export class SignedOutError extends Error {
  override name = "SignedOutError";
}

export class RequestError extends Error {
  override name = "RequestError";
  constructor(readonly status: number) {
    super(`Request failed with status ${status}`);
  }
}

function signedOut(response: Response) {
  return response.status === 401 || response.status === 403;
}

async function getJson(path: string) {
  const response = await fetch(path, { headers: { Accept: "application/json" } });
  if (signedOut(response)) throw new SignedOutError();
  if (!response.ok) throw new RequestError(response.status);
  return response.json();
}

type Decision = "approve" | "decline";
type MutationBody = { decision: Decision } | { assigneeId: string };

async function postJson(path: string, body: MutationBody) {
  const response = await fetch(path, {
    method: "POST",
    headers: { Accept: "application/json", "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (signedOut(response)) throw new SignedOutError();
  if (!response.ok) throw new RequestError(response.status);
}

const sessionSchema = z.object({ userId: z.string() });

/** Resolves to the signed-in staff user, or null when there is no full (password + 2FA) session. */
export const sessionQuery = queryOptions({
  queryKey: ["ops", "session"],
  queryFn: async () => {
    try {
      return sessionSchema.parse(await getJson("/auth/protected"));
    } catch (error) {
      if (error instanceof SignedOutError) return null;
      throw error;
    }
  },
  staleTime: 30_000,
});

export const boardKey = ["ops", "board"] as const;

export const boardQuery = queryOptions({
  queryKey: boardKey,
  queryFn: async () => boardSchema.parse(await getJson("/api/ops/board")),
  // The stream keeps the board fresh; it replaces the snapshot on every (re)connect.
  staleTime: Infinity,
  retry: (count, error) => !(error instanceof SignedOutError) && count < 2,
});

const staffSchema = z.object({ staff: z.array(z.object({ id: z.string(), name: z.string() })) });
export type StaffMember = z.infer<typeof staffSchema>["staff"][number];

/** Staff with an active second factor: the people a ticket can be assigned to. */
export const staffQuery = queryOptions({
  queryKey: ["ops", "staff"],
  queryFn: async () => staffSchema.parse(await getJson("/api/ops/staff")).staff,
  staleTime: 60_000,
});

export function decideApproval(id: string, decision: Decision) {
  return postJson(`/api/ops/approvals/${encodeURIComponent(id)}/decision`, { decision });
}

export function assignTicket(ticketId: string, assigneeId: string) {
  return postJson(`/api/ops/tickets/${encodeURIComponent(ticketId)}/assignment`, { assigneeId });
}
