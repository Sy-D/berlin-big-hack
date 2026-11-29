import { lazy, Suspense } from "react";
import type { CardButtonProps } from "./card-button";

const CardButton = lazy(() => import("./card-button"));

/** A place to zoom into. A plain button first; the hover card arrives with its chunk a moment later. */
export function PlaceButton(props: CardButtonProps) {
  const plain = (
    <button
      type="button"
      className={props.className}
      onClick={props.onPress}
      data-selected={props.selected || undefined}
      data-alert={props.alert || undefined}
      data-side={props.side}
    >
      {props.children}
    </button>
  );
  return (
    <Suspense fallback={plain}>
      <CardButton {...props} />
    </Suspense>
  );
}
