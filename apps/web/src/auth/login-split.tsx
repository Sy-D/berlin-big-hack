import { useEffect, useRef, useState } from "react";
import type * as React from "react";

let webgl: boolean | undefined;
function supportsWebGL() {
  webgl ??= document.createElement("canvas").getContext("webgl2") !== null;
  return webgl;
}

/**
 * The right half of the login: a close-up of the furnished demo apartment. The still is always
 * there; where the panel is shown (wide screens) and WebGL 2 works, the landing scene draws one unit over it.
 */
function ApartmentCloseUp() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const element = canvas.current;
    // The panel is hidden below the lg breakpoint; phones never download three.js or the model.
    if (!element || !window.matchMedia("(min-width: 64rem)").matches || !supportsWebGL()) return;
    let cancelled = false;
    let scene: { resize(): void; dispose(): void } | undefined;
    const observer = new ResizeObserver(() => scene?.resize());
    observer.observe(element);
    // The landing's own scene module, so the page behind the dialog has already loaded it.
    void import("@/landing/scene")
      .then(async ({ createSplitScene, closeUpUnitId }) => ({
        created: await createSplitScene(element, new Map()),
        closeUpUnitId,
      }))
      .then(
        ({ created, closeUpUnitId }) => {
          if (cancelled) return created.dispose();
          created.update({
            marks: [],
            litUnits: [],
            riserLit: false,
            focusUnitId: closeUpUnitId,
            reducedMotion: true,
          });
          // A resize puts the camera on its goal at once instead of travelling there.
          created.resize();
          scene = created;
          setReady(true);
        },
        // A failed model load leaves the still in place.
        () => {},
      );
    return () => {
      cancelled = true;
      observer.disconnect();
      scene?.dispose();
    };
  }, []);

  return (
    <div
      data-slot="login-visual"
      data-model={ready ? "3d" : "still"}
      className="relative hidden overflow-hidden bg-muted lg:block"
    >
      {/* Decorative: the form says everything. Lazy, so a hidden panel does not fetch it. */}
      <img
        src="/models/apartment_unit.png"
        alt=""
        loading="lazy"
        width="960"
        height="720"
        className={`absolute inset-0 size-full scale-[1.9] object-cover object-[58%_62%] ${ready ? "invisible" : ""}`}
      />
      {/* Wider than the panel and cropped by it: the scene fits a unit to its canvas, so a
          landscape canvas brings one unit close instead of showing the floors below it. */}
      <canvas
        ref={canvas}
        aria-hidden="true"
        className="absolute top-0 left-1/2 h-full w-[180%] -translate-x-1/2"
      />
    </div>
  );
}

/**
 * The shadcn login-02 layout: the form on the left, a picture on the right that is hidden on
 * small screens. `page` fills the viewport for /sign-in; `dialog` fills the sign-in dialog.
 */
export function LoginSplit({
  variant,
  children,
}: {
  variant: "page" | "dialog";
  children: React.ReactNode;
}) {
  return (
    <div
      className={`grid bg-background text-foreground lg:grid-cols-2 ${variant === "page" ? "min-h-svh" : "lg:min-h-[38rem]"}`}
    >
      <div className="flex flex-col gap-4 p-6 md:p-10">
        <div className="flex justify-center md:justify-start">
          <span className="font-heading text-lg leading-none font-semibold">Spare Key</span>
        </div>
        <div className="flex flex-1 items-center justify-center py-4">
          <div className="w-full max-w-xs">{children}</div>
        </div>
      </div>
      <ApartmentCloseUp />
    </div>
  );
}
