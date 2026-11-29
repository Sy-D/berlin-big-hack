import type { ReactNode } from "react";
import { Button } from "react-aria-components";
import { HoverCard } from "@/components/ui/hover-card";
import { BuildingCard, CityCard, UnitCard } from "./cards";
import type { DemoBuilding, DemoCity } from "./places";

// A button with a hover card: the city and building pins, and the apartment choices. Loaded as its own chunk after
// the page is up; until then `PlaceButton` (explore.tsx) draws the same button without the card.

export type Card =
  | { readonly kind: "city"; readonly city: DemoCity }
  | { readonly kind: "building"; readonly building: DemoBuilding }
  | { readonly kind: "unit"; readonly unitId: string };

export interface CardButtonProps {
  readonly card: Card;
  readonly className: string | undefined;
  readonly onPress: () => void;
  readonly children: ReactNode;
  readonly selected?: boolean;
  readonly alert?: boolean;
  /** For a city pin: the side of the dot its name sits on. */
  readonly side?: "left" | "right";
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
  selected,
  alert,
  side,
}: CardButtonProps) {
  return (
    <HoverCard>
      <Button
        className={className ?? ""}
        onPress={onPress}
        data-selected={selected || undefined}
        data-alert={alert || undefined}
        data-side={side}
      >
        {children}
      </Button>
      <CardContent card={card} />
    </HoverCard>
  );
}
