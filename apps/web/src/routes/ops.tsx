import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { cn } from "cn";
import { useEffect, useId, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  assignTicket,
  boardQuery,
  decideApproval,
  RequestError,
  sessionQuery,
  SignedOutError,
  staffQuery,
  waitingOnValues,
  type Approval,
  type Board,
  type StaffMember,
  type Ticket,
} from "../ops/board-api";
import { BuildingCutaway } from "../ops/cutaway";
import { approvalTitle, plainReason, scopeText } from "../ops/plain-text";
import { useBoardStream, type StreamState } from "../ops/use-board-stream";

// The sign-in page is built separately; until it lands, the redirect ends on the not-found page.
const signIn = { href: "/sign-in", replace: true } as const;

// The session check runs in the split route component rather than in `beforeLoad` or `loader`:
// anything those import ships in the entry chunk, and the board's schemas would add Zod to every
// route's cold JS.
export const Route = createFileRoute("/ops")({ component: OperatorPage });

const columns = {
  operations: { title: "Needs operations", empty: "Nothing is waiting on operations." },
  technician: { title: "With technician", empty: "No work is with a technician." },
  guest: { title: "Waiting on guest", empty: "No ticket is waiting on a guest." },
  closed: { title: "Closed", empty: "No closed tickets yet." },
} satisfies Record<(typeof waitingOnValues)[number], { title: string; empty: string }>;

const streamLabels = {
  connecting: "Connecting…",
  live: "Live",
  reconnecting: "Reconnecting…",
} satisfies Record<StreamState, string>;

const clock = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit" });

function useNow() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

function useSignOut() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  return () => {
    queryClient.removeQueries({ queryKey: ["ops"] });
    void navigate(signIn);
  };
}

function failureText(error: Error, action: string) {
  if (error instanceof RequestError && error.status === 409) {
    return `Someone else changed this first. The board has been refreshed.`;
  }
  return `Could not ${action}. Try again.`;
}

function OperatorPage() {
  const signOut = useSignOut();
  const session = useQuery(sessionQuery);
  const signedOut = session.data === null;
  useEffect(() => {
    if (signedOut) signOut();
  }, [signedOut, signOut]);

  if (session.isError) return <p role="alert">Unable to check your session. Reload the page.</p>;
  if (!session.data) return <p role="status">Checking your session…</p>;
  return <OperatorBoard userId={session.data.userId} onSignedOut={signOut} />;
}

function OperatorBoard({ userId, onSignedOut }: { userId: string; onSignedOut: () => void }) {
  const stream = useBoardStream(onSignedOut);
  const board = useQuery(boardQuery);
  const boardSignedOut = board.error instanceof SignedOutError;
  useEffect(() => {
    if (boardSignedOut) onSignedOut();
  }, [boardSignedOut, onSignedOut]);

  return (
    <div className="grid gap-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-heading text-2xl font-semibold">Operator board</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Tickets, proposals that need a decision, and the affected building.
          </p>
        </div>
        <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
          <span
            aria-hidden="true"
            className={cn(
              "size-2 rounded-full",
              stream === "live" ? "bg-emerald-600" : "bg-amber-500",
            )}
          />
          {streamLabels[stream]}
        </p>
      </div>
      {board.data ? (
        <BoardBody board={board.data} userId={userId} onSignedOut={onSignedOut} />
      ) : board.isError && !boardSignedOut ? (
        <p role="alert">Unable to load the board. It retries when the live connection returns.</p>
      ) : (
        <p className="text-sm text-muted-foreground">Loading the board…</p>
      )}
    </div>
  );
}

type BoardBodyProps = { board: Board; userId: string; onSignedOut: () => void };

function BoardBody({ board, userId, onSignedOut }: BoardBodyProps) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  // Without the list the board still works: cards fall back to "Assigned" and "Assign to me".
  const staff = useQuery(staffQuery).data ?? [];
  const tickets = waitingOnValues.flatMap((key) => board.groups[key]);
  const selected =
    tickets.find((ticket) => ticket.id === selectedId && ticket.seed === "demo") ??
    tickets.find((ticket) => ticket.seed === "demo" && ticket.waitingOn !== "closed");

  // Below lg the approvals come first, so a pending decision is not under four columns. From lg
  // they sit at the top of the right-hand column, above the building.
  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_24rem] lg:grid-rows-[auto_1fr]">
      <div className="lg:col-start-2 lg:row-start-1">
        <Approvals approvals={board.approvals} tickets={tickets} onSignedOut={onSignedOut} />
      </div>
      <div className="grid content-start gap-4 md:grid-cols-2 lg:col-start-1 lg:row-span-2 lg:row-start-1 2xl:grid-cols-4">
        {waitingOnValues.map((key) => (
          <Column
            key={key}
            title={columns[key].title}
            empty={columns[key].empty}
            tickets={board.groups[key]}
            userId={userId}
            staff={staff}
            selectedId={selected?.id}
            onSelect={setSelectedId}
            onSignedOut={onSignedOut}
          />
        ))}
      </div>
      <section
        aria-labelledby="building-heading"
        className="grid content-start gap-3 lg:col-start-2 lg:row-start-2"
      >
        <h2 id="building-heading" className="font-heading text-lg font-medium">
          Building
        </h2>
        {selected ? (
          <>
            <p className="text-sm text-muted-foreground">{selected.title}</p>
            <BuildingCutaway ticket={selected} />
          </>
        ) : (
          <p className="text-sm text-muted-foreground">
            Select a demo building ticket to see the affected units.
          </p>
        )}
      </section>
      {/*
        SLOT(case-brain): proposals from the Python case brain (PR #50, `brain/`) go here, as
        their own section next to Approvals. They are untrusted model output: show them as
        suggestions that map onto allowed playbook steps and send any decision through
        `POST /api/ops/approvals/:id/decision`. The board does not call the case brain yet.
      */}
    </div>
  );
}

type ColumnProps = {
  title: string;
  empty: string;
  tickets: Ticket[];
  userId: string;
  staff: StaffMember[];
  selectedId: string | undefined;
  onSelect: (id: string) => void;
  onSignedOut: () => void;
};

function Column({ title, empty, tickets, ...cardProps }: ColumnProps) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="grid content-start gap-3">
      <h2 id={id} className="flex items-baseline gap-2 font-heading text-base font-medium">
        {title}
        <span className="text-sm font-normal text-muted-foreground">{tickets.length}</span>
      </h2>
      {tickets.length === 0 ? (
        <p className="rounded-lg border border-dashed p-3 text-sm text-muted-foreground">{empty}</p>
      ) : (
        <ul className="grid gap-3">
          {tickets.map((ticket) => (
            <li key={ticket.id}>
              <TicketCard ticket={ticket} {...cardProps} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

const chip = "inline-flex items-center rounded-md border px-1.5 py-0.5 text-xs font-medium";

type TicketCardProps = Omit<ColumnProps, "title" | "empty" | "tickets"> & { ticket: Ticket };

function TicketCard({ ticket, userId, staff, selectedId, onSelect, onSignedOut }: TicketCardProps) {
  const id = useId();
  const queryClient = useQueryClient();
  const now = useNow();
  const assign = useMutation({
    mutationFn: (assigneeId: string) => assignTicket(ticket.id, assigneeId),
    onSettled: () => queryClient.invalidateQueries({ queryKey: boardQuery.queryKey }),
    onError: (error) => {
      if (error instanceof SignedOutError) onSignedOut();
    },
  });
  const acknowledged = ticket.acknowledgedAt !== null;
  const due = acknowledged ? ticket.resolveDueAt : ticket.ackDueAt;
  const overdue = ticket.status !== "done" && Date.parse(due) < now;
  const assignee =
    ticket.assigneeId === null
      ? "Unassigned"
      : ticket.assigneeId === userId
        ? "You"
        : (staff.find((person) => person.id === ticket.assigneeId)?.name ?? "Assigned");
  const others = staff.filter((person) => person.id !== userId && person.id !== ticket.assigneeId);
  const open = ticket.status !== "done";

  return (
    <article
      aria-labelledby={id}
      className={cn(
        "grid gap-3 rounded-lg border bg-card p-3 text-card-foreground",
        selectedId === ticket.id && "ring-2 ring-primary/40",
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <h3 id={id} className="font-medium">
          {ticket.title}
        </h3>
        {ticket.priority !== "normal" && (
          <span
            className={cn(
              chip,
              ticket.priority === "emergency"
                ? "border-destructive/30 bg-destructive/10 text-destructive"
                : "border-amber-300 bg-amber-50 text-amber-900",
            )}
          >
            {ticket.priority}
          </span>
        )}
      </div>
      <dl className="grid grid-cols-[auto_1fr] items-baseline gap-x-3 gap-y-1 text-sm">
        <dt className="text-muted-foreground">Scope</dt>
        <dd>
          <span
            className={cn(
              chip,
              ticket.scope === "multi_unit" && "border-primary/40 bg-primary/10 text-primary",
            )}
          >
            {scopeText(ticket)}
          </span>
        </dd>
        <dt className="text-muted-foreground">Status</dt>
        <dd>{ticket.status}</dd>
        <dt className="text-muted-foreground">Owner</dt>
        <dd>{ticket.ownerTeam.replaceAll("_", " ")}</dd>
        <dt className="text-muted-foreground">Assignee</dt>
        <dd>{assignee}</dd>
        <dt className="text-muted-foreground">{acknowledged ? "Resolve by" : "Acknowledge by"}</dt>
        <dd className={cn(overdue && "font-medium text-destructive")}>
          <time dateTime={due}>{clock.format(Date.parse(due))}</time>
          {overdue && " (overdue)"}
        </dd>
      </dl>
      {ticket.because && (
        <p className="font-mono text-xs break-words text-muted-foreground">
          because: {plainReason(ticket.because)}
        </p>
      )}
      {ticket.cases.length > 0 && (
        <ul className="grid gap-1 border-t pt-2 text-sm" aria-label="Guest reports">
          {ticket.cases.map((report) => (
            <li key={report.caseId} className="line-clamp-2 break-words">
              <span className="text-muted-foreground">Unit {report.unitLabel}: </span>
              {report.message}
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap gap-2">
        {open && ticket.assigneeId !== userId && (
          <Button
            size="sm"
            variant="outline"
            isDisabled={assign.isPending}
            onPress={() => assign.mutate(userId)}
          >
            Assign to me
          </Button>
        )}
        {open &&
          others.map((person) => (
            <Button
              key={person.id}
              size="sm"
              variant="outline"
              isDisabled={assign.isPending}
              onPress={() => assign.mutate(person.id)}
            >
              Assign to {person.name}
            </Button>
          ))}
        {ticket.seed === "demo" && (
          <Button
            size="sm"
            variant="ghost"
            aria-pressed={selectedId === ticket.id}
            onPress={() => onSelect(ticket.id)}
          >
            Show in building
          </Button>
        )}
      </div>
      {assign.isError && !(assign.error instanceof SignedOutError) && (
        <p role="alert" className="text-sm text-destructive">
          {failureText(assign.error, "assign the ticket")}
        </p>
      )}
    </article>
  );
}

type ApprovalsProps = { approvals: Approval[]; tickets: Ticket[]; onSignedOut: () => void };

function Approvals({ approvals, tickets, onSignedOut }: ApprovalsProps) {
  return (
    <section aria-labelledby="approvals-heading" className="grid gap-3">
      <h2
        id="approvals-heading"
        className="flex items-baseline gap-2 font-heading text-lg font-medium"
      >
        Approvals
        <span className="text-sm font-normal text-muted-foreground">{approvals.length}</span>
      </h2>
      {approvals.length === 0 ? (
        <p className="rounded-lg border border-dashed p-3 text-sm text-muted-foreground">
          No proposals are waiting for a decision.
        </p>
      ) : (
        <ul className="grid gap-3">
          {approvals.map((approval) => (
            <li key={approval.id}>
              <ApprovalCard
                approval={approval}
                ticket={tickets.find(({ id }) => id === approval.ticketId)}
                onSignedOut={onSignedOut}
              />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

type ApprovalCardProps = {
  approval: Approval;
  ticket: Ticket | undefined;
  onSignedOut: () => void;
};

// TODO(credit-approval): demo beat 6 needs a guest credit approval with a fresh TOTP check. The API
// has no credit tool and no step-up on decisions yet, so credits cannot be proposed or approved here.
// `kind: "action"` approvals (such as the heater offer) are titled from the playbook step label.
function ApprovalCard({ approval, ticket, onSignedOut }: ApprovalCardProps) {
  const id = useId();
  const queryClient = useQueryClient();
  const decide = useMutation({
    mutationFn: (decision: "approve" | "decline") => decideApproval(approval.id, decision),
    onSettled: () => queryClient.invalidateQueries({ queryKey: boardQuery.queryKey }),
    onError: (error) => {
      if (error instanceof SignedOutError) onSignedOut();
    },
  });
  const title = approvalTitle(approval);

  return (
    <article
      aria-labelledby={id}
      className="grid gap-3 rounded-lg border border-primary/30 bg-card p-3 text-card-foreground"
    >
      <div className="grid gap-1">
        <h3 id={id} className="font-medium">
          {title}
        </h3>
        <p className="text-sm text-muted-foreground">
          {ticket ? `Ticket: ${ticket.title} (${scopeText(ticket)})` : "New ticket"}
        </p>
      </div>
      <p className="font-mono text-xs break-words text-muted-foreground">
        because: {plainReason(approval.because)}
      </p>
      <blockquote className="border-l-2 pl-3 text-sm break-words">
        <span className="text-muted-foreground">Guest report: </span>
        {approval.message}
      </blockquote>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" isDisabled={decide.isPending} onPress={() => decide.mutate("approve")}>
          Approve
        </Button>
        <Button
          size="sm"
          variant="outline"
          isDisabled={decide.isPending}
          onPress={() => decide.mutate("decline")}
        >
          Decline
        </Button>
      </div>
      {decide.isError && !(decide.error instanceof SignedOutError) && (
        <p role="alert" className="text-sm text-destructive">
          {failureText(decide.error, "save the decision")}
        </p>
      )}
    </article>
  );
}
