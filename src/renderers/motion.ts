/**
 * The layers that move: the cursor gliding between its keys, and the camera easing into a
 * part of the footage's frame and back out. Both are keyframed in the composition and become
 * ffmpeg expressions evaluated every frame.
 */
import type { CameraOverlay, Layer } from "#renderers/types";
import type { Ms, Rect } from "#formats/timeline";
import { cursorScale, cursorSprite } from "#renderers/sprite";
import { eased, within } from "#renderers/ease";
import type { Composition } from "#formats/composition";
import { when } from "#renderers/inputs";

/** Where the camera looks at a moment. */
interface View {
  at: Ms;
  rect: Rect;
}

/** A zoom eases in over at most this long, and out the same; shorter cameras take half each. */
const CAMERA_EASE: Ms = 900,
  HALF = 2,
  NONE = 0,
  ONE = 1,
  /**
   * Whether two cameras meet, so the view moves straight from one to the other.
   * @param {CameraOverlay | undefined} first - The earlier camera, if any.
   * @param {CameraOverlay | undefined} second - The later camera, if any.
   * @returns {boolean} True when the first ends where the second starts (or later).
   */
  meet = (first: CameraOverlay | undefined, second: CameraOverlay | undefined): boolean => {
    if (!first || !second) {
      return false;
    }
    return first.at + first.duration >= second.at;
  },
  /**
   * The stretches the cursor is pressed: from each down key to the key after it.
   * @param {Composition} composition - The composition.
   * @returns {string} The expression over `t`: 1 while pressed, 0 otherwise.
   */
  pressedWhen = (composition: Composition): string => {
    const { cursor } = composition,
      windows = cursor.flatMap((key, index) => {
        const end = cursor[index + ONE]?.at ?? composition.duration;
        return when(key.down === true, () => [{ at: key.at, duration: end - key.at }]);
      });
    return within(windows, "t");
  },
  /**
   * A camera's rect in the frame's own pixels, moved (not cut) inside the frame, so its shape,
   * and so the picture's, stays the same; a rect bigger than the frame becomes the whole frame.
   * @param {Rect} rect - The camera's rect, in canvas pixels.
   * @param {Rect} frame - The footage's rect, in canvas pixels.
   * @returns {Rect} The rect, inside the frame, from the frame's top left.
   */
  slideOn = (rect: Rect, frame: Rect): Rect => {
    const height = Math.min(rect.height, frame.height),
      width = Math.min(rect.width, frame.width);
    return {
      height,
      left: Math.min(Math.max(rect.left - frame.left, NONE), frame.width - width),
      top: Math.min(Math.max(rect.top - frame.top, NONE), frame.height - height),
      width,
    };
  },
  /**
   * When a cursor sprite shows: the pressed one while pressed, the resting one otherwise.
   * @param {Composition} composition - The composition.
   * @param {boolean} pressed - Which sprite.
   * @returns {string} The expression over `t`.
   */
  spriteShows = (composition: Composition, pressed: boolean): string => {
    const down = pressedWhen(composition);
    if (pressed) {
      return down;
    }
    return `1-(${down})`;
  },
  /**
   * A cursor sprite following the keys, its tip on each key's point.
   * @param {Composition} composition - The composition.
   * @param {{ input: number; pressed: boolean }} sprite - The sprite's input index, and whether it is the pressed one.
   * @returns {Layer} The layer.
   */
  pointer = (composition: Composition, sprite: { input: number; pressed: boolean }): Layer => {
    const { tip } = cursorSprite(cursorScale(composition.canvas, sprite.pressed)),
      left = eased(
        composition.cursor.map((key) => ({ at: key.at, value: key.left - tip.left })),
        "t",
      ),
      top = eased(
        composition.cursor.map((key) => ({ at: key.at, value: key.top - tip.top })),
        "t",
      ),
      shows = spriteShows(composition, sprite.pressed);
    return (input, output) => `[${String(sprite.input)}:v]format=rgba[${output}c];[${input}][${output}c]overlay=x='${left}':y='${top}':eval=frame:format=yuv444:enable='${shows}'[${output}]`;
  },
  /**
   * The views the camera moves through: the whole frame, easing into each camera's rect at
   * its start and back out at its end.
   * @param {CameraOverlay[]} cameras - The camera overlays, in time order.
   * @param {Rect} whole - The whole frame.
   * @returns {View[]} The views, in time order.
   */
  views = (cameras: readonly CameraOverlay[], whole: Rect): View[] =>
    cameras.flatMap((camera, index) => {
      const ease = Math.min(CAMERA_EASE, camera.duration / HALF),
        end = camera.at + camera.duration;
      return [
        ...when(!meet(cameras[index - ONE], camera), () => [{ at: camera.at, rect: whole }]),
        { at: camera.at + ease, rect: camera.rect },
        { at: end - ease, rect: camera.rect },
        ...when(!meet(camera, cameras[index + ONE]), () => [{ at: end, rect: whole }]),
      ];
    }),
  /**
   * The eased view as a perspective filter: the view's corners stretched to the frame's. It is
   * a map evaluated per frame (crop can't change size mid-film), so the view moves by
   * fractions of a pixel and the zoom doesn't judder.
   * @param {Composition} composition - The composition.
   * @param {CameraOverlay[]} cameras - The camera overlays.
   * @returns {string} The filter.
   */
  zoom = (composition: Composition, cameras: readonly CameraOverlay[]): string => {
    const { canvas, footage } = composition,
      whole = { height: footage.rect.height, left: NONE, top: NONE, width: footage.rect.width },
      path = views(
        cameras.map((one) => ({ ...one, rect: slideOn(one.rect, footage.rect) })).toSorted((first, second) => first.at - second.at),
        whole,
      ),
      track = (edge: (rect: Rect) => number): string => eased(path.map((view) => ({ at: view.at, value: edge(view.rect) })), `(on/${String(canvas.fps)})`),
      left = track((rect) => rect.left),
      top = track((rect) => rect.top),
      right = track((rect) => rect.left + rect.width),
      bottom = track((rect) => rect.top + rect.height);
    return `perspective=x0='${left}':y0='${top}':x1='${right}':y1='${top}':x2='${left}':y2='${bottom}':x3='${right}':y3='${bottom}':eval=frame`;
  },
  /**
   * The camera: the footage's frame cut out of the footage layer and, while a camera lasts,
   * zoomed into its rect. Only the footage and what marks it zoom; the chrome is laid on after.
   * @param {Composition} composition - The composition.
   * @param {CameraOverlay[]} cameras - The camera overlays; none for a still frame.
   * @returns {Layer} The layer, its picture the size of the footage's rect.
   */
  camera = (composition: Composition, cameras: readonly CameraOverlay[]): Layer => {
    const { rect } = composition.footage,
      crop = `crop=${String(rect.width)}:${String(rect.height)}:${String(rect.left)}:${String(rect.top)}`,
      filters = [crop, ...when(cameras.length > NONE, () => [zoom(composition, cameras)])].join(",");
    return (input, output) => `[${input}]${filters}[${output}]`;
  };

export { camera, pointer };
