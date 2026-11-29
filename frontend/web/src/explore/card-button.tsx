import type { ReactNode } from "react";
import { Button } from "react-aria-components";
import { HoverCard } from "@/components/ui/hover-card";
import { BuildingCard, CityCard, UnitCard } from "./cards";
import type { DemoBuilding, DemoCity, TicketStatus } from "./places";

// A button with a hover card: the city and building dots, and the apartment choices. Loaded as its own chunk after
// the page is up; until then `PlaceButton` (explore.tsx) draws the same button without the card.

export type Card =
  | { readonly kind: "city"; readonly city: DemoCity }
  | { readonly kind: "building"; readonly building: DemoBuilding }
  | { readonly kind: "unit"; readonly unitId: string };

export interface CardButtonProps {
  readonly card: Card;
  readonly className: string | undefined;
  /** `viaKeyboard` is true for Enter or Space, so the caller can move focus on. */
  readonly onPress: (viaKeyboard: boolean) => void;
  readonly children?: ReactNode;
  /** The accessible name of a button without text, such as a dot on the map. */
  readonly label?: string;
  /** The place id, so focus can return to this button. */
  readonly place?: string;
  readonly selected?: boolean;
  readonly status?: TicketStatus;
  /** A city dot's size step: 1, 2 or 3 and more buildings. */
  readonly size?: 1 | 2 | 3;
}

function CardContent({ card }: { readonly card: Card }) {
  switch (card.kind) {
    case "city":
      return <CityCard city={card.city} />;
    case "building":
      return <BuildingCard building={card.building} />;
    case "unit":
      return <UnitCard unitId={card.unitId} />;
  }
}

export default function CardButton({
  card,
  className,
  onPress,
  children,
  label,
  place,
  selected,
  status,
  size,
}: CardButtonProps) {
  return (
    <HoverCard>
      <Button
        className={className ?? ""}
        {...(label ? { "aria-label": label } : {})}
        onPress={(event) => onPress(event.pointerType === "keyboard")}
        data-place={place}
        data-selected={selected || undefined}
        data-status={status}
        data-size={size}
      >
        {children}
      </Button>
      <CardContent card={card} />
    </HoverCard>
  );
}
