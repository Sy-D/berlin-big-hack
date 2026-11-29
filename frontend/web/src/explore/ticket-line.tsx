import { type Tickets, ticketStatus, ticketSummary } from "./places";
import styles from "./explore.module.css";

/** The open tickets, after a dot in the colour of the worst status. On the hover cards and in the tray. */
export function TicketLine({ tickets }: { readonly tickets: Tickets }) {
  return (
    <p className={styles.tickets} data-status={ticketStatus(tickets)}>
      {ticketSummary(tickets)}
    </p>
  );
}
