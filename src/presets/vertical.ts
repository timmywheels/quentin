/**
 * The vertical look, for social: a tall canvas with the footage fitted at the top and the
 * captions in the space below it, large enough to read on a phone.
 */
import type { Canvas, TextStyle } from "#formats/composition";
import type { Preset } from "#contracts/plugins";
import type { Rect } from "#formats/timeline";
import { camera } from "#passes/camera";
import { cursor } from "#passes/cursor";
import { cut } from "#passes/cut";
import { highlight } from "#passes/highlight";
import { narrate } from "#passes/narrate";
import { voice } from "#passes/voice";

const CANVAS: Canvas = { background: "#141414", fps: 30, height: 1920, width: 1080 },
  /** The top of the canvas, where the footage fits. */
  FRAME: Rect = { height: 1260, left: 0, top: 0, width: 1080 },
  STYLES: Record<string, TextStyle> = {
    caption: { box: { height: 440, left: 80, top: 1340, width: 920 }, color: "#FFFFFF", font: "Inter", size: 56 },
  },
  /**
   * The vertical preset: 1080×1920.
   * @returns {Preset} The preset.
   */
  vertical = (): Preset => ({
    name: "vertical",
    passes: [narrate(), voice(), cut({ align: "top", canvas: CANVAS, frame: FRAME, styles: STYLES }), cursor(), camera(), highlight()],
  });

export { vertical };
