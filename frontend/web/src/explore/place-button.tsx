import { lazy, Suspense } from "react";
import type { CardButtonProps } from "./card-button";

const CardButton = lazy(() => import("./card-button"));

/** A place to zoom into. A plain button first; the hover card arrives with its chunk a moment later. */
export function PlaceButton(props: CardButtonProps) {
  const plain = (
    <button
      type="button"
      className={props.className}
      aria-label={props.label}
      // A click from the keyboard (Enter or Space) has no pointer behind it, so its detail is 0.
      onClick={(event) => props.onPress(event.detail === 0)}
      data-place={props.place}
      data-selected={props.selected || undefined}
      data-status={props.status}
      data-size={props.size}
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
