import { HoverCardContent } from "@/components/ui/hover-card";
import { layout, RISER_UNIT_IDS } from "./landing";
import { floorName } from "./levels";
import {
  buildingsIn,
  cityTickets,
  type DemoBuilding,
  type DemoCity,
  formatReportTime,
} from "./places";
import { TicketLine } from "./ticket-line";
import styles from "./explore.module.css";

const UNITS_PER_BUILDING = layout.units.length;

export function CityCard({ city }: { readonly city: DemoCity }) {
  const buildings = buildingsIn(city.id);
  return (
    <HoverCardContent className={styles.card} aria-label={city.name}>
      <p className={styles.cardTitle}>{city.name}</p>
      <p className={styles.cardMeta}>{city.country}</p>
      <p>
        {buildings.length} {buildings.length === 1 ? "building" : "buildings"},{" "}
        {buildings.length * UNITS_PER_BUILDING} apartments
      </p>
      <TicketLine tickets={cityTickets(city.id)} />
    </HoverCardContent>
  );
}

export function BuildingCard({ building }: { readonly building: DemoBuilding }) {
  return (
    <HoverCardContent className={styles.card} aria-label={building.name}>
      <p className={styles.cardTitle}>{building.name}</p>
      <p className={styles.cardMeta}>{building.address}</p>
      <p>{UNITS_PER_BUILDING} furnished apartments</p>
      <TicketLine tickets={building.tickets} />
      <p className={styles.cardMeta}>Last report {formatReportTime(building.lastReportAt)}</p>
    </HoverCardContent>
  );
}

export function UnitCard({ unitId }: { readonly unitId: string }) {
  return (
    <HoverCardContent className={styles.card} aria-label={`Unit ${unitId}`}>
      <p className={styles.cardTitle}>Unit {unitId}</p>
      <p className={styles.cardMeta}>{floorName(unitId)}</p>
      <p>
        {RISER_UNIT_IDS.includes(unitId)
          ? "On the shared hot-water riser"
          : "Own water supply, no shared riser"}
      </p>
    </HoverCardContent>
  );
}
