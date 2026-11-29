import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import {
  CATEGORIES,
  changeStatus,
  closeTicket,
  createTicket,
  reassignTicket,
  updateTicket,
  type Category,
  type Hausmeister,
  type Priority,
  type TicketDetail,
  type TicketStatus,
  type TraceInput,
} from "./api";
import type { HausmeisterBuilding } from "./buildings-layout";
import styles from "./hausmeister.module.css";

// Every change a Hausmeister makes carries an argument and, optionally, reasoning steps; the case brain stores both
// in the ticket's trace and refuses a change without an argument.

const PRIORITIES = ["P1", "P2", "P3", "P4"] as const;
const ACTION_KEYS = ["status", "reassign", "priority", "note", "remove", "archive"] as const;
type Action = (typeof ACTION_KEYS)[number];
const ACTIONS = {
  status: "Change status",
  reassign: "Hand to another Hausmeister",
  priority: "Change priority",
  note: "Add a note",
  remove: "Remove",
  archive: "Archive",
} as const satisfies Record<Action, string>;

export const STATUS_WORDS = {
  open: "Open",
  acknowledged: "Acknowledged",
  in_progress: "In progress",
  waiting: "Waiting",
  blocked: "Blocked",
  done: "Done",
  cancelled: "Cancelled",
} as const satisfies Record<TicketStatus, string>;

function pick<Value extends string>(options: readonly Value[], value: string): Value | undefined {
  return options.find((option) => option === value);
}

function useTrace(by: string) {
  const [reason, setReason] = useState("");
  const [steps, setSteps] = useState("");
  const trace = (evidenceKind: "inspection" | "note"): TraceInput => ({
    by,
    reason,
    reasoning: steps
      .split("\n")
      .map((step) => step.trim())
      .filter(Boolean)
      .slice(0, 8),
    evidence: reason
      ? [{ kind: evidenceKind, ref: "hausmeister", quote: reason.slice(0, 300) }]
      : [],
  });
  const reset = () => {
    setReason("");
    setSteps("");
  };
  const fields = (
    <>
      <label>
        <span>Argument (why)</span>
        <input
          value={reason}
          maxLength={500}
          minLength={3}
          required
          onChange={(event) => setReason(event.target.value)}
        />
      </label>
      <label>
        <span>Reasoning, one step per line</span>
        <textarea value={steps} rows={3} onChange={(event) => setSteps(event.target.value)} />
      </label>
    </>
  );
  return { trace, reset, fields };
}

interface TicketActionsProps {
  readonly ticket: TicketDetail;
  readonly next: readonly TicketStatus[];
  readonly roster: readonly Hausmeister[];
  readonly by: string;
}

/** The traced changes a Hausmeister can make to one ticket. */
export function TicketActions({ ticket, next, roster, by }: TicketActionsProps) {
  const client = useQueryClient();
  const [action, setAction] = useState<Action>("status");
  const [status, setStatus] = useState<TicketStatus | undefined>(undefined);
  const [to, setTo] = useState("");
  const [priority, setPriority] = useState<Priority>(ticket.priority);
  const [note, setNote] = useState("");
  const { trace, reset, fields } = useTrace(by);
  const others = roster.filter((h) => h.id !== ticket.hausmeister_id);
  const save = useMutation({
    mutationFn: async () => {
      if (action === "status" && status)
        return changeStatus(ticket.id, status, trace("inspection"));
      if (action === "reassign" && to) return reassignTicket(ticket.id, to, trace("note"));
      if (action === "priority") return updateTicket(ticket.id, { priority }, trace("note"));
      if (action === "note") return updateTicket(ticket.id, { note }, trace("note"));
      if (action === "remove" || action === "archive")
        return closeTicket(ticket.id, action, trace("note"));
      throw new Error("Choose what to change.");
    },
    onSuccess: () => {
      reset();
      setStatus(undefined);
      setNote("");
      void client.invalidateQueries({ queryKey: ["hm"] });
    },
  });
  if (ticket.archived) return <p className={styles.muted}>Archived: read only.</p>;
  return (
    <form
      className={styles.change}
      onSubmit={(event) => {
        event.preventDefault();
        save.mutate();
      }}
    >
      <label>
        <span>Change</span>
        <select
          value={action}
          onChange={(event) => setAction(pick(ACTION_KEYS, event.target.value) ?? "status")}
        >
          {ACTION_KEYS.filter((key) => key !== "reassign" || others.length > 0).map((key) => (
            <option key={key} value={key}>
              {ACTIONS[key]}
            </option>
          ))}
        </select>
      </label>
      {action === "status" ? (
        <label>
          <span>New status</span>
          <select
            value={status ?? ""}
            onChange={(event) => setStatus(pick(next, event.target.value))}
            required
          >
            <option value="">Choose…</option>
            {next.map((s) => (
              <option key={s} value={s}>
                {STATUS_WORDS[s]}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      {action === "reassign" ? (
        <label>
          <span>Hand to</span>
          <select value={to} onChange={(event) => setTo(event.target.value)} required>
            <option value="">Choose…</option>
            {others.map((h) => (
              <option key={h.id} value={h.id}>
                {h.name} ({h.area})
              </option>
            ))}
          </select>
        </label>
      ) : null}
      {action === "priority" ? (
        <label>
          <span>Priority</span>
          <select
            value={priority}
            onChange={(event) => setPriority(pick(PRIORITIES, event.target.value) ?? priority)}
          >
            {PRIORITIES.map((p) => (
              <option key={p}>{p}</option>
            ))}
          </select>
        </label>
      ) : null}
      {action === "note" ? (
        <label>
          <span>Note</span>
          <textarea
            value={note}
            maxLength={500}
            rows={2}
            required
            onChange={(event) => setNote(event.target.value)}
          />
        </label>
      ) : null}
      {fields}
      <button type="submit" disabled={save.isPending}>
        {action === "remove"
          ? "Remove ticket"
          : action === "archive"
            ? "Archive ticket"
            : "Save change"}
      </button>
      {save.isError ? (
        <p className={styles.error} role="alert">
          {save.error.message}
        </p>
      ) : null}
    </form>
  );
}

interface NewTicketFormProps {
  readonly building: HausmeisterBuilding;
  readonly unitId: string | null;
  readonly by: string;
  readonly onDone: () => void;
}

/** Open a ticket by hand for the building, or for the flat in focus. */
export function NewTicketForm({ building, unitId, by, onDone }: NewTicketFormProps) {
  const client = useQueryClient();
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState<Category>("default");
  const [priority, setPriority] = useState<Priority>("P3");
  const { trace, fields } = useTrace(by);
  const save = useMutation({
    mutationFn: () =>
      createTicket(
        { title, building_id: building.id, unit_id: unitId, category, priority },
        trace("inspection"),
      ),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ["hm"] });
      onDone();
    },
  });
  const where = building.units.find((u) => u.id === unitId)?.label ?? "the whole building";
  return (
    <form
      className={`${styles.panel} ${styles.change}`}
      aria-label="New ticket"
      onSubmit={(event) => {
        event.preventDefault();
        save.mutate();
      }}
    >
      <h3>New ticket for {where}</h3>
      <label>
        <span>Title</span>
        <input
          value={title}
          minLength={3}
          maxLength={120}
          required
          onChange={(event) => setTitle(event.target.value)}
        />
      </label>
      <label>
        <span>Category</span>
        <select
          value={category}
          onChange={(event) => setCategory(pick(CATEGORIES, event.target.value) ?? "default")}
        >
          {CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {c.replaceAll("_", " ")}
            </option>
          ))}
        </select>
      </label>
      <label>
        <span>Priority</span>
        <select
          value={priority}
          onChange={(event) => setPriority(pick(PRIORITIES, event.target.value) ?? "P3")}
        >
          {PRIORITIES.map((p) => (
            <option key={p}>{p}</option>
          ))}
        </select>
      </label>
      {fields}
      <button type="submit" disabled={save.isPending}>
        Open ticket
      </button>
      <button type="button" className={styles.secondary} onClick={onDone}>
        Cancel
      </button>
      {save.isError ? (
        <p className={styles.error} role="alert">
          {save.error.message}
        </p>
      ) : null}
    </form>
  );
}
