/**
 * The ripple pass: a thin ring that spreads from each click as it lands and fades, the way
 * a phone answers a tap. It says "clicked here" without boxing anything in, so nothing
 * stays on screen to compete with the cursor. Points and typing get none: nothing was
 * pressed. The renderer spreads and fades the ring.
 */
import { drawing, film, withOverlays } from "#passes/look";
import type { Overlay } from "#formats/composition";
import type { Pass } from "#contracts/plugins";
import { shownActions } from "#formats/events";

/** How long a ring takes to spread and fade. */
const DURATION = 450,
  /** The ring's widest radius at 1080 high. */
  RADIUS = 48,
  REFERENCE_HEIGHT = 1080,
  VERSION = 1,
  /**
   * The ripple pass: adds a ripple where each click landed, as it lands.
   * @returns {Pass} The pass.
   */
  ripple = (): Pass =>
    drawing({ name: "ripple", settings: {}, uses: [], version: VERSION }, (build) => {
      const on = film(build),
        radius = Math.round((RADIUS * on.composition.canvas.height) / REFERENCE_HEIGHT),
        rings: Overlay[] = shownActions(build.timeline).flatMap((action) => {
          if (action.action.kind !== "click" || !action.pointer) {
            return [];
          }
          const at = on.time(action.start),
            { left, top } = on.point(action.pointer);
          return [{ at, duration: Math.min(DURATION, on.composition.duration - at), kind: "ripple", rect: { height: radius + radius, left: left - radius, top: top - radius, width: radius + radius } }];
        });
      return withOverlays(build, on.composition, rings);
    });

export { ripple };
