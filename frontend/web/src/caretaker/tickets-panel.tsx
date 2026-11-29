import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type KeyboardEvent, type ReactNode, useEffect, useRef, useState } from "react";
import { toast, Toaster } from "sonner";
import type { SearchSelection } from "@/components/search/engine";
import { PortfolioSearch } from "@/components/search/portfolio-search";
import type { SceneMark } from "@/landing/scene";
import {
  addTicketNote,
  type Caretaker,
  changeStatus,
  createTicket,
  fetchRoster,
  fetchTicket,
  fetchTickets,
  fetchTransitions,
  PRIORITIES,
  reassignTicket,
  STATUS_WORDS,
  type Ticket,
  type TicketPriority,
  type TicketStatus,
} from "./api";
import { buildings, type CaretakerBuilding } from "./buildings-layout";
import { demoMarksFor, isActive } from "./overlay";
import { caretakerPortfolio, PROBLEM_CATEGORIES, problemLabel } from "./search";
import styles from "./tickets-panel.module.css";

const NO_TICKETS: readonly never[] = [];

export type RightPanelTab = "chat" | "tickets";

interface CaretakerRightPanelProps {
  readonly panel: RightPanelTab;
  readonly onPanelChange: (panel: RightPanelTab) => void;
  /** The unit currently focused in the 3D model ("1".."9" or null). */
  readonly focusUnitId: string | null;
  readonly onFocusUnit: (unitId: string | null) => void;
  /** Publishes ticket status glows for the 3D model on the left. */
  readonly onTicketMarksChange: (marks: readonly SceneMark[]) => void;
  readonly children: ReactNode;
}

const POLL_MS = 10_000;

export function CaretakerRightPanel({
  panel,
  onPanelChange,
  focusUnitId,
  onFocusUnit,
  onTicketMarksChange,
  children,
}: CaretakerRightPanelProps) {
  const chatTabRef = useRef<HTMLButtonElement | null>(null);
  const ticketsTabRef = useRef<HTMLButtonElement | null>(null);

  const roster = useQuery({ queryKey: ["hm", "roster"], queryFn: fetchRoster });
  const [caretakerId, setCaretakerId] = useState<string | null>(null);
  const caretaker = roster.data?.find((h) => h.id === caretakerId) ?? roster.data?.[0];
  const theirs = buildings.filter((b) => caretaker?.buildings.some((own) => own.id === b.id));
  const [buildingId, setBuildingId] = useState<string | null>(null);
  const building = theirs.find((b) => b.id === buildingId) ?? theirs[0];

  const tickets = useQuery({
    queryKey: ["hm", "tickets", caretaker?.id],
    queryFn: () => fetchTickets(caretaker?.id ?? ""),
    enabled: Boolean(caretaker),
    refetchInterval: POLL_MS,
  });

  const [ticketId, setTicketId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  // A stable empty list: a fresh [] on every render re-runs the marks effect below, which sets state in the
  // parent and re-renders this panel forever (the /ops page froze).
  const all = tickets.data ?? NO_TICKETS;
  const activeCount = all.filter(isActive).length;
  const here = building ? all.filter((t) => t.building_id === building.id) : [];

  // Map between the 3D demo building ("1".."9") and the selected building's unit IDs.
  const demoUnitFor = (unitId: string | null): string | null => {
    if (!unitId || !building) return null;
    const idx = building.units.findIndex((u) => u.id === unitId);
    return idx >= 0 ? String((idx % 9) + 1) : null;
  };
  const buildingUnitFor = (demoId: string | null): string | null => {
    if (!demoId || !building) return null;
    const idx = Number(demoId) - 1;
    return building.units[idx]?.id ?? null;
  };

  // Publish live ticket status glows to the 3D model on the left.
  useEffect(() => {
    if (!building || all.length === 0) {
      onTicketMarksChange([]);
      return;
    }
    onTicketMarksChange(demoMarksFor(building, all));
  }, [building, all, onTicketMarksChange]);

  // Poll + diff tickets to emit Sonner toasts for new tickets and status changes.
  const snapshotRef = useRef<{ caretakerId: string; statuses: Map<string, TicketStatus> } | null>(
    null,
  );
  useEffect(() => {
    if (!caretaker || !tickets.data) return;
    const prev = snapshotRef.current;
    const nextMap = new Map(tickets.data.map((t) => [t.id, t.status]));
    if (!prev || prev.caretakerId !== caretaker.id) {
      snapshotRef.current = { caretakerId: caretaker.id, statuses: nextMap };
      return;
    }
    for (const t of tickets.data) {
      const oldStatus = prev.statuses.get(t.id);
      if (oldStatus === undefined) {
        toast(`New ticket: ${t.title}`, {
          description: `${t.priority} · ${STATUS_WORDS[t.status]}`,
          action: {
            label: "Open",
            onClick: () => {
              setBuildingId(t.building_id);
              setTicketId(t.id);
              onPanelChange("tickets");
              const targetBuilding = theirs.find((b) => b.id === t.building_id);
              const idx = targetBuilding?.units.findIndex((u) => u.id === t.unit_id) ?? -1;
              onFocusUnit(idx >= 0 ? String((idx % 9) + 1) : null);
            },
          },
        });
      } else if (oldStatus !== t.status) {
        toast(`Status changed: ${t.title}`, {
          description: `${STATUS_WORDS[oldStatus]} → ${STATUS_WORDS[t.status]}`,
          action: {
            label: "Open",
            onClick: () => {
              setBuildingId(t.building_id);
              setTicketId(t.id);
              onPanelChange("tickets");
              const targetBuilding = theirs.find((b) => b.id === t.building_id);
              const idx = targetBuilding?.units.findIndex((u) => u.id === t.unit_id) ?? -1;
              onFocusUnit(idx >= 0 ? String((idx % 9) + 1) : null);
            },
          },
        });
      }
    }
    snapshotRef.current = { caretakerId: caretaker.id, statuses: nextMap };
  }, [caretaker, tickets.data, theirs, onPanelChange, onFocusUnit]);

  const handleTabKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (
      event.key !== "ArrowLeft" &&
      event.key !== "ArrowRight" &&
      event.key !== "Home" &&
      event.key !== "End"
    ) {
      return;
    }
    event.preventDefault();
    const next: RightPanelTab =
      event.key === "Home"
        ? "chat"
        : event.key === "End"
          ? "tickets"
          : panel === "chat"
            ? "tickets"
            : "chat";
    onPanelChange(next);
    (next === "chat" ? chatTabRef : ticketsTabRef).current?.focus();
  };

  const selectFromSearch = (selection: SearchSelection) => {
    if (selection.kind === "building") {
      setBuildingId(selection.id);
      setTicketId(null);
      onFocusUnit(null);
      return;
    }
    if (selection.kind === "unit") {
      const owner = theirs.find((b) => b.units.some((u) => u.id === selection.id));
      if (owner) {
        setBuildingId(owner.id);
        setTicketId(null);
        const idx = owner.units.findIndex((u) => u.id === selection.id);
        onFocusUnit(idx >= 0 ? String((idx % 9) + 1) : null);
      }
      return;
    }
    const found = all.find((t) => t.id === selection.id);
    if (found) {
      setBuildingId(found.building_id);
      setTicketId(found.id);
      const owner = theirs.find((b) => b.id === found.building_id);
      const idx = owner?.units.findIndex((u) => u.id === found.unit_id) ?? -1;
      onFocusUnit(idx >= 0 ? String((idx % 9) + 1) : null);
    }
  };

  const portfolio = caretakerPortfolio(theirs, all);
  const selectedBuildingUnitId = buildingUnitFor(focusUnitId);
  const selectedUnitLabel = building?.units.find((u) => u.id === selectedBuildingUnitId)?.label;
  const shown = selectedBuildingUnitId
    ? here.filter((t) => t.unit_id === selectedBuildingUnitId || t.unit_id === null)
    : here;

  return (
    <div className={styles.wrapper}>
      <Toaster position="bottom-right" />
      <div
        className={styles.tablist}
        role="tablist"
        aria-label="Workspace panel"
        onKeyDown={handleTabKeyDown}
      >
        <button
          ref={chatTabRef}
          id="tab-chat"
          type="button"
          role="tab"
          className={styles.tab}
          aria-selected={panel === "chat"}
          aria-controls="panel-chat"
          tabIndex={panel === "chat" ? 0 : -1}
          onClick={() => onPanelChange("chat")}
        >
          Chat
        </button>
        <button
          ref={ticketsTabRef}
          id="tab-tickets"
          type="button"
          role="tab"
          className={styles.tab}
          aria-selected={panel === "tickets"}
          aria-controls="panel-tickets"
          tabIndex={panel === "tickets" ? 0 : -1}
          onClick={() => onPanelChange("tickets")}
        >
          Tickets
          {activeCount > 0 ? <span className={styles.badge}>{activeCount}</span> : null}
        </button>
      </div>

      {panel === "chat" ? (
        <div id="panel-chat" role="tabpanel" aria-labelledby="tab-chat" className={styles.chatSlot}>
          {children}
        </div>
      ) : (
        <section
          id="panel-tickets"
          role="tabpanel"
          aria-labelledby="tab-tickets"
          className={styles.ticketsPane}
        >
          {roster.isError ? (
            <p className={styles.error} role="alert">
              Case brain is not reachable on /brain. Start it on :8000 and reload.
            </p>
          ) : null}

          <div className={styles.topRow}>
            <label className={styles.picker}>
              <span>Caretaker</span>
              <select
                value={caretaker?.id ?? ""}
                onChange={(event) => {
                  setCaretakerId(event.target.value);
                  setBuildingId(null);
                  setTicketId(null);
                  setCreating(false);
                }}
              >
                {roster.data?.map((h) => (
                  <option key={h.id} value={h.id}>
                    {h.name}
                  </option>
                ))}
              </select>
            </label>
            {building ? (
              <button
                type="button"
                className={styles.primaryBtn}
                onClick={() => setCreating((v) => !v)}
              >
                {creating
                  ? "Cancel"
                  : selectedUnitLabel
                    ? `New ticket (${selectedUnitLabel})`
                    : "New ticket"}
              </button>
            ) : null}
          </div>

          {caretaker && theirs.length > 0 ? (
            <PortfolioSearch key={caretaker.id} portfolio={portfolio} onSelect={selectFromSearch} />
          ) : null}

          {theirs.length > 0 ? (
            <nav className={styles.buildings} aria-label="Buildings">
              {theirs.map((b) => (
                <button
                  key={b.id}
                  type="button"
                  aria-pressed={b.id === building?.id}
                  onClick={() => {
                    setBuildingId(b.id);
                    setTicketId(null);
                  }}
                >
                  {b.name}
                </button>
              ))}
            </nav>
          ) : null}

          <p className={styles.legend} aria-hidden="true">
            <span data-severity="broken">blocked / urgent</span>
            <span data-severity="in_progress">in progress</span>
            <span data-severity="attention">open</span>
            <span data-severity="done">done</span>
          </p>

          {creating && building && caretaker ? (
            <CreateTicketForm
              building={building}
              caretaker={caretaker}
              initialUnitId={selectedBuildingUnitId}
              onCreated={(created) => {
                setCreating(false);
                setTicketId(created.id);
                onFocusUnit(demoUnitFor(created.unit_id));
              }}
              onCancel={() => setCreating(false)}
            />
          ) : null}

          {selectedUnitLabel ? (
            <div className={styles.topRow}>
              <p className={styles.muted}>Filtered to {selectedUnitLabel}</p>
              <button
                type="button"
                className={styles.secondaryBtn}
                onClick={() => onFocusUnit(null)}
              >
                Show all units
              </button>
            </div>
          ) : null}

          {shown.length === 0 ? (
            <p className={styles.muted}>
              {tickets.isPending
                ? "Loading tickets…"
                : selectedUnitLabel
                  ? `No tickets for ${selectedUnitLabel}.`
                  : "No tickets in this building."}
            </p>
          ) : (
            <ul className={styles.list}>
              {shown.map((t) => (
                <li key={t.id}>
                  <button
                    type="button"
                    className={styles.ticket}
                    data-status={t.status}
                    aria-pressed={t.id === ticketId}
                    onClick={() => {
                      if (t.id === ticketId) {
                        setTicketId(null);
                      } else {
                        setTicketId(t.id);
                        onFocusUnit(demoUnitFor(t.unit_id));
                      }
                    }}
                  >
                    <strong>{t.title}</strong>
                    <span>
                      {t.priority} · {STATUS_WORDS[t.status]} ·{" "}
                      {building?.units.find((u) => u.id === t.unit_id)?.label ?? "whole building"}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}

          {ticketId && caretaker ? (
            <TicketDetailPanel ticketId={ticketId} by={caretaker.name} roster={roster.data ?? []} />
          ) : null}
        </section>
      )}
    </div>
  );
}

function CreateTicketForm({
  building,
  caretaker,
  initialUnitId,
  onCreated,
  onCancel,
}: {
  readonly building: CaretakerBuilding;
  readonly caretaker: Caretaker;
  readonly initialUnitId: string | null;
  readonly onCreated: (ticket: Ticket) => void;
  readonly onCancel: () => void;
}) {
  const client = useQueryClient();
  const [title, setTitle] = useState("");
  const [unitId, setUnitId] = useState<string>(initialUnitId ?? "");
  const [category, setCategory] = useState<string>("heating_hot_water");
  const [priority, setPriority] = useState<TicketPriority>("P2");
  const [reason, setReason] = useState("");

  useEffect(() => {
    if (initialUnitId !== null) setUnitId(initialUnitId);
  }, [initialUnitId]);

  const mutation = useMutation({
    mutationFn: () =>
      createTicket({
        title: title.trim(),
        building_id: building.id,
        unit_id: unitId === "" ? null : unitId,
        category,
        priority,
        hausmeister_id: caretaker.id,
        by: caretaker.name,
        reason: reason.trim(),
        reasoning: [],
        evidence: [{ kind: "inspection", ref: "caretaker-ui", quote: reason.trim().slice(0, 300) }],
      }),
    onSuccess: (created) => {
      void client.invalidateQueries({ queryKey: ["hm"] });
      onCreated(created);
    },
  });

  return (
    <form
      className={`${styles.card} ${styles.form}`}
      aria-label="Create ticket"
      onSubmit={(event) => {
        event.preventDefault();
        mutation.mutate();
      }}
    >
      <h3>New ticket</h3>
      <label>
        <span>Title</span>
        <input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          required
          minLength={3}
          maxLength={120}
          placeholder="Boiler shows F.28"
        />
      </label>
      <label>
        <span>Unit / object</span>
        <select value={unitId} onChange={(e) => setUnitId(e.target.value)}>
          <option value="">Whole building</option>
          {building.units.map((u) => (
            <option key={u.id} value={u.id}>
              {u.label}
            </option>
          ))}
        </select>
      </label>
      <div className={styles.formRow}>
        <label>
          <span>Category</span>
          <select value={category} onChange={(e) => setCategory(e.target.value)}>
            {PROBLEM_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {problemLabel(c)}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span>Priority</span>
          <select
            value={priority}
            onChange={(e) => {
              const found = PRIORITIES.find((p) => p === e.target.value);
              if (found) setPriority(found);
            }}
          >
            {PRIORITIES.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>
        </label>
      </div>
      <label>
        <span>Reason</span>
        <input
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          required
          minLength={3}
          maxLength={500}
          placeholder="Found during inspection"
        />
      </label>
      <div className={styles.actions}>
        <button type="submit" className={styles.primaryBtn} disabled={mutation.isPending}>
          Create ticket
        </button>
        <button type="button" className={styles.secondaryBtn} onClick={onCancel}>
          Cancel
        </button>
      </div>
      {mutation.isError ? (
        <p className={styles.error} role="alert">
          {mutation.error.message}
        </p>
      ) : null}
    </form>
  );
}

function TicketDetailPanel({
  ticketId,
  by,
  roster,
}: {
  readonly ticketId: string;
  readonly by: string;
  readonly roster: readonly Caretaker[];
}) {
  const client = useQueryClient();
  const detail = useQuery({
    queryKey: ["hm", "ticket", ticketId],
    queryFn: () => fetchTicket(ticketId),
  });
  const transitions = useQuery({
    queryKey: ["hm", "transitions"],
    queryFn: fetchTransitions,
    staleTime: Infinity,
  });

  const [toStatus, setToStatus] = useState<TicketStatus | "">("");
  const [statusReason, setStatusReason] = useState("");
  const [noteText, setNoteText] = useState("");
  const [reassignTo, setReassignTo] = useState("");
  const [reassignReason, setReassignReason] = useState("");

  const statusMut = useMutation({
    mutationFn: (next: TicketStatus) =>
      changeStatus(ticketId, next, {
        by,
        reason: statusReason,
        reasoning: [],
        evidence: [{ kind: "inspection", ref: "on site", quote: statusReason.slice(0, 300) }],
      }),
    onSuccess: () => {
      setToStatus("");
      setStatusReason("");
      void client.invalidateQueries({ queryKey: ["hm"] });
    },
  });

  const noteMut = useMutation({
    mutationFn: () =>
      addTicketNote(ticketId, noteText.trim(), {
        by,
        reason: noteText.trim(),
        reasoning: [],
        evidence: [{ kind: "note", ref: "caretaker-note", quote: noteText.trim().slice(0, 300) }],
      }),
    onSuccess: () => {
      setNoteText("");
      void client.invalidateQueries({ queryKey: ["hm"] });
    },
  });

  const reassignMut = useMutation({
    mutationFn: () =>
      reassignTicket(ticketId, reassignTo, {
        by,
        reason: reassignReason.trim(),
        reasoning: [],
        evidence: [{ kind: "note", ref: "reassign", quote: reassignReason.trim().slice(0, 300) }],
      }),
    onSuccess: () => {
      setReassignTo("");
      setReassignReason("");
      void client.invalidateQueries({ queryKey: ["hm"] });
    },
  });

  const t = detail.data;
  if (!t) return <p className={styles.muted}>Loading ticket…</p>;
  const next = transitions.data?.[t.status] ?? [];
  const otherCaretakers = roster.filter((c) => c.id !== t.hausmeister_id);

  return (
    <article className={styles.card} aria-label={`Ticket ${t.title}`}>
      <h3>{t.title}</h3>
      <p className={styles.muted}>
        {STATUS_WORDS[t.status]} · {t.priority} · {problemLabel(t.category)}
      </p>
      {t.note ? <p className={styles.noteBox}>{t.note}</p> : null}

      {t.archived ? (
        <p className={styles.muted}>Archived: read only.</p>
      ) : (
        <>
          <form
            className={styles.form}
            onSubmit={(e) => {
              e.preventDefault();
              if (toStatus) statusMut.mutate(toStatus);
            }}
          >
            <h4>Status change</h4>
            <label>
              <span>New status</span>
              <select
                value={toStatus}
                onChange={(e) =>
                  setToStatus(
                    e.target.value === "" ? "" : (next.find((s) => s === e.target.value) ?? ""),
                  )
                }
              >
                <option value="">Choose…</option>
                {next.map((s) => (
                  <option key={s} value={s}>
                    {STATUS_WORDS[s]}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span>Reason</span>
              <input
                value={statusReason}
                onChange={(e) => setStatusReason(e.target.value)}
                required
                minLength={3}
                maxLength={500}
              />
            </label>
            <button
              type="submit"
              className={styles.primaryBtn}
              disabled={!toStatus || statusMut.isPending}
            >
              Update status
            </button>
            {statusMut.isError ? (
              <p className={styles.error} role="alert">
                {statusMut.error.message}
              </p>
            ) : null}
          </form>

          <form
            className={styles.form}
            onSubmit={(e) => {
              e.preventDefault();
              noteMut.mutate();
            }}
          >
            <h4>Add note</h4>
            <label>
              <span>Note</span>
              <textarea
                value={noteText}
                rows={2}
                onChange={(e) => setNoteText(e.target.value)}
                required
                minLength={3}
                maxLength={500}
              />
            </label>
            <button type="submit" className={styles.secondaryBtn} disabled={noteMut.isPending}>
              Save note
            </button>
            {noteMut.isError ? (
              <p className={styles.error} role="alert">
                {noteMut.error.message}
              </p>
            ) : null}
          </form>

          {otherCaretakers.length > 0 ? (
            <form
              className={styles.form}
              onSubmit={(e) => {
                e.preventDefault();
                if (reassignTo) reassignMut.mutate();
              }}
            >
              <h4>Reassign</h4>
              <label>
                <span>Caretaker</span>
                <select value={reassignTo} onChange={(e) => setReassignTo(e.target.value)}>
                  <option value="">Choose…</option>
                  {otherCaretakers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <span>Reason</span>
                <input
                  value={reassignReason}
                  onChange={(e) => setReassignReason(e.target.value)}
                  required
                  minLength={3}
                  maxLength={500}
                />
              </label>
              <button
                type="submit"
                className={styles.secondaryBtn}
                disabled={!reassignTo || reassignMut.isPending}
              >
                Reassign ticket
              </button>
              {reassignMut.isError ? (
                <p className={styles.error} role="alert">
                  {reassignMut.error.message}
                </p>
              ) : null}
            </form>
          ) : null}
        </>
      )}

      <h4>Trace</h4>
      <ol className={styles.trace}>
        {t.history.toReversed().map((h) => (
          <li key={h.seq}>
            <strong>{h.type}</strong> <span className={styles.muted}>{h.actor}</span>
            <p>{h.summary}</p>
          </li>
        ))}
      </ol>
    </article>
  );
}
