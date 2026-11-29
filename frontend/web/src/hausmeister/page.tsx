import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useEffect, useState, useSyncExternalStore } from "react";
import {
  fetchRoster,
  fetchTicket,
  fetchTickets,
  fetchTransitions,
  subscribeToTickets,
  type Hausmeister,
  type Ticket,
} from "./api";
import { BuildingView } from "./building-view";
import { buildings, type HausmeisterBuilding } from "./buildings-layout";
import { countsByUnit, isActive, lightingFor } from "./overlay";
import styles from "./hausmeister.module.css";
import { NewTicketForm, STATUS_WORDS, TicketActions } from "./ticket-actions";

// The Hausmeister dashboard: the caretaker's buildings in 3D (the landing page's scene), each flat lit by its live
// tickets from the case brain, the tickets beside it, and traced status changes. A preview of the Hausmeister portal:
// the login per Hausmeister comes later; until then the caretaker is picked from the roster.

const reducedMotionQuery = "(prefers-reduced-motion: reduce)";
function subscribeToMotion(onChange: () => void) {
  const query = matchMedia(reducedMotionQuery);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

export function HausmeisterPage() {
  const client = useQueryClient();
  const roster = useQuery({ queryKey: ["hm", "roster"], queryFn: fetchRoster });
  const [hausmeisterId, setHausmeisterId] = useState<string | null>(null);
  const caretaker = roster.data?.find((h) => h.id === hausmeisterId) ?? roster.data?.[0];
  const theirs = buildings.filter((b) => caretaker?.buildings.some((own) => own.id === b.id));
  const [buildingId, setBuildingId] = useState<string | null>(null);
  const building = theirs.find((b) => b.id === buildingId) ?? theirs[0];
  const tickets = useQuery({
    queryKey: ["hm", "tickets", caretaker?.id],
    queryFn: () => fetchTickets(caretaker?.id ?? ""),
    enabled: Boolean(caretaker),
  });
  const [focusUnitId, setFocusUnitId] = useState<string | null>(null);
  const [ticketId, setTicketId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const reducedMotion = useSyncExternalStore(
    subscribeToMotion,
    () => matchMedia(reducedMotionQuery).matches,
    () => false,
  );

  useEffect(
    () => subscribeToTickets(() => void client.invalidateQueries({ queryKey: ["hm"] })),
    [client],
  );

  if (roster.isError) {
    return (
      <main className={styles.page}>
        <TopBar />
        <h1 className={styles.title}>Hausmeister</h1>
        <p className={styles.error} role="alert">
          The case brain is not reachable. Start it with <code>make up</code> and reload.
        </p>
      </main>
    );
  }
  const all = tickets.data ?? [];
  const here = building ? all.filter((t) => t.building_id === building.id) : [];
  const shown = here.filter(
    (t) => focusUnitId === null || t.unit_id === focusUnitId || t.unit_id === null,
  );

  return (
    <main className={styles.page}>
      <TopBar />
      <header className={styles.header}>
        <div>
          <h1 className={styles.title}>{caretaker ? caretaker.name : "Loading…"}</h1>
          {caretaker ? (
            <p className={styles.sub}>
              {caretaker.area} · {caretaker.open} open · {caretaker.blocked} blocked
            </p>
          ) : null}
        </div>
        <label className={styles.picker}>
          <span>Hausmeister</span>
          <select
            value={caretaker?.id ?? ""}
            onChange={(event) => {
              setHausmeisterId(event.target.value);
              setBuildingId(null);
              setFocusUnitId(null);
              setTicketId(null);
            }}
          >
            {roster.data?.map((h) => (
              <option key={h.id} value={h.id}>
                {h.name}
              </option>
            ))}
          </select>
        </label>
      </header>

      <nav className={styles.tabs} aria-label="Buildings">
        {theirs.map((b) => (
          <button
            key={b.id}
            type="button"
            aria-pressed={b.id === building?.id}
            onClick={() => {
              setBuildingId(b.id);
              setFocusUnitId(null);
              setTicketId(null);
            }}
          >
            {b.name}
            <span>{all.filter((t) => t.building_id === b.id && isActive(t)).length}</span>
          </button>
        ))}
      </nav>

      {building ? (
        <div className={styles.grid}>
          <BuildingView
            key={building.id}
            building={building}
            lighting={lightingFor(building, all)}
            counts={countsByUnit(here)}
            focusUnitId={focusUnitId}
            reducedMotion={reducedMotion}
            onPickUnit={(unitId) =>
              setFocusUnitId((current) => (current === unitId ? null : unitId))
            }
          />
          <section className={styles.side} aria-label="Tickets">
            <Flats
              building={building}
              tickets={here}
              focusUnitId={focusUnitId}
              onFocus={setFocusUnitId}
            />
            {creating ? (
              <NewTicketForm
                building={building}
                unitId={focusUnitId}
                by={caretaker?.name ?? "hausmeister"}
                onDone={() => setCreating(false)}
              />
            ) : (
              <button type="button" className={styles.secondary} onClick={() => setCreating(true)}>
                New ticket
              </button>
            )}
            <h2 className={styles.h2}>
              Tickets{" "}
              {focusUnitId ? `· ${building.units.find((u) => u.id === focusUnitId)?.label}` : ""}
            </h2>
            {shown.length === 0 ? <p className={styles.muted}>No tickets here.</p> : null}
            <ul className={styles.tickets}>
              {shown.map((t) => (
                <li key={t.id}>
                  <button
                    type="button"
                    className={styles.ticket}
                    data-status={t.status}
                    aria-pressed={t.id === ticketId}
                    onClick={() => setTicketId(t.id === ticketId ? null : t.id)}
                  >
                    <strong>{t.title}</strong>
                    <span>
                      {t.priority} · {STATUS_WORDS[t.status]} · {unitName(building, t)}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
            {ticketId ? (
              <TicketPanel
                ticketId={ticketId}
                by={caretaker?.name ?? "hausmeister"}
                roster={roster.data ?? []}
              />
            ) : null}
          </section>
        </div>
      ) : (
        <p className={styles.muted}>
          {roster.isPending ? "Loading the roster…" : "No buildings for this Hausmeister."}
        </p>
      )}
    </main>
  );
}

function TopBar() {
  return (
    <div className={styles.topBar}>
      <Link to="/" className={styles.brand}>
        SpareKey
      </Link>
      <p className={styles.eyebrow}>Hausmeister</p>
    </div>
  );
}

function unitName(building: HausmeisterBuilding, ticket: Ticket) {
  return building.units.find((u) => u.id === ticket.unit_id)?.label ?? "whole building";
}

function Flats({
  building,
  tickets,
  focusUnitId,
  onFocus,
}: {
  readonly building: HausmeisterBuilding;
  readonly tickets: readonly Ticket[];
  readonly focusUnitId: string | null;
  readonly onFocus: (unitId: string | null) => void;
}) {
  const counts = countsByUnit(tickets);
  return (
    <div className={styles.flats} role="group" aria-label="Flats">
      <button type="button" aria-pressed={focusUnitId === null} onClick={() => onFocus(null)}>
        Whole building
      </button>
      {building.units.map((unit) => (
        <button
          key={unit.id}
          type="button"
          aria-pressed={focusUnitId === unit.id}
          onClick={() => onFocus(focusUnitId === unit.id ? null : unit.id)}
        >
          {unit.label}
          {counts.get(unit.id) ? <span>{counts.get(unit.id)}</span> : null}
        </button>
      ))}
    </div>
  );
}

function TicketPanel({
  ticketId,
  by,
  roster,
}: {
  readonly ticketId: string;
  readonly by: string;
  readonly roster: readonly Hausmeister[];
}) {
  const detail = useQuery({
    queryKey: ["hm", "ticket", ticketId],
    queryFn: () => fetchTicket(ticketId),
  });
  const transitions = useQuery({
    queryKey: ["hm", "transitions"],
    queryFn: fetchTransitions,
    staleTime: Infinity,
  });
  const t = detail.data;
  if (!t) return <p className={styles.muted}>Loading the ticket…</p>;
  const next = transitions.data?.[t.status] ?? [];
  const leads = t.alternatives?.results ?? [];
  return (
    <article className={styles.panel} aria-label={`Ticket ${t.title}`}>
      <h3>{t.title}</h3>
      <p className={styles.muted}>
        {STATUS_WORDS[t.status]} · {t.priority} · {t.category.replaceAll("_", " ")}
        {t.case_id ? ` · case ${t.case_id}` : ""}
      </p>
      {t.note ? <p>{t.note}</p> : null}
      {t.jobs.length ? (
        <p>
          {t.jobs
            .map(
              (j) =>
                `${j.title ?? "Job"} → ${j.vendor ?? j.team ?? "team"}${j.eta ? ` (${j.eta})` : ""}`,
            )
            .join("; ")}
        </p>
      ) : null}
      {leads.length ? (
        <details className={styles.leads}>
          <summary>
            {leads.length} alternatives near {t.alternatives?.area} (web, untrusted)
          </summary>
          <ul>
            {leads.map((lead) => (
              <li key={lead.url}>
                {/^https?:\/\//.test(lead.url) ? (
                  <a href={lead.url} target="_blank" rel="noopener noreferrer nofollow">
                    {lead.title}
                  </a>
                ) : (
                  lead.title
                )}{" "}
                <span className={styles.muted}>{lead.site}</span>
              </li>
            ))}
          </ul>
        </details>
      ) : null}
      <TicketActions ticket={t} next={next} roster={roster} by={by} />
      <h4>Trace</h4>
      <ol className={styles.trace}>
        {t.history.toReversed().map((h) => (
          <li key={h.seq}>
            <strong>{h.type}</strong> <span className={styles.muted}>{h.actor}</span>
            <p>{h.summary}</p>
            {h.reasoning.length ? (
              <ol>
                {h.reasoning.map((step, index) => (
                  <li key={index}>{step}</li>
                ))}
              </ol>
            ) : null}
          </li>
        ))}
      </ol>
    </article>
  );
}
