/**
 * What an ffmpeg render reads: the plan it is built from, and its inputs in order (the
 * footage first, then the files the layers draw, then the sounds). Filters name an input by
 * its index, so each input carries a role to look its index up by.
 */
import type { Composition, Overlay } from "#formats/composition";
import type { Format, Input, Plan } from "#renderers/types";
import { WORK, highlightFile, rippleFile } from "#renderers/work";
import path from "node:path";

const MISSING = -1,
  NONE = 0,
  /**
   * The backdrop drawn under the footage, when the composition has one.
   * @param {Plan} plan - The render.
   * @returns {Input[]} The backdrop's input, or none.
   */
  backdropInput = (plan: Plan): Input[] => {
    const { backdrop } = plan.composition;
    if (!backdrop) {
      return [];
    }
    return [{ args: ["-i", plan.path(backdrop)], role: "backdrop" }];
  },
  /**
   * Whether a format carries sound (and chapters): a GIF has neither.
   * @param {Format} format - The output format.
   * @returns {boolean} True for video formats.
   */
  hasSound = (format: Format): boolean => format !== "gif",
  /**
   * The role of a highlight's input.
   * @param {number} index - Its place among the highlight overlays.
   * @returns {string} The role.
   */
  highlightRole = (index: number): string => `highlight${String(index)}`,
  /**
   * The role of an image overlay's input.
   * @param {number} index - Its place among the image overlays.
   * @returns {string} The role.
   */
  imageRole = (index: number): string => `image${String(index)}`,
  /**
   * An input's index, by its role.
   * @param {Input[]} list - The inputs.
   * @param {string} role - What it is.
   * @returns {number} Its index, as filters and maps name it.
   */
  inputIndex = (list: readonly Input[], role: string): number => {
    const index = list.findIndex((input) => input.role === role);
    if (index === MISSING) {
      throw new Error(`The render has no ${role} input.`);
    }
    return index;
  },
  /**
   * The footage's mask, when it has one.
   * @param {Plan} plan - The render.
   * @returns {Input[]} The mask's input, or none.
   */
  maskInput = (plan: Plan): Input[] => {
    const { mask } = plan.composition.footage;
    if (!mask) {
      return [];
    }
    return [{ args: ["-i", plan.path(mask)], role: "mask" }];
  },
  /**
   * The overlays of one kind, in the composition's order.
   * @param {Composition} composition - The composition.
   * @param {Kind} kind - Which kind.
   * @returns {Extract<Overlay, { kind: Kind }>[]} Those overlays.
   */
  overlaysOf = <Kind extends Overlay["kind"]>(composition: Composition, kind: Kind): Extract<Overlay, { kind: Kind }>[] =>
    composition.overlays.filter((overlay): overlay is Extract<Overlay, { kind: Kind }> => overlay.kind === kind),
  /**
   * The role of a ripple's input.
   * @param {number} index - Its place among the ripple overlays.
   * @returns {string} The role.
   */
  rippleRole = (index: number): string => `ripple${String(index)}`,
  /**
   * Items when a condition holds; none otherwise. The items are made only when it holds, since
   * making them may need what only exists then (an input's index, a camera to ease to).
   * @param {boolean} condition - Whether to include them.
   * @param {() => Item[]} items - Makes the items.
   * @returns {Item[]} The items, or an empty list.
   */
  when = <Item>(condition: boolean, items: () => readonly Item[]): Item[] => {
    if (condition) {
      return [...items()];
    }
    return [];
  },
  /**
   * The inputs the drawing reads: the backdrop, the mask, the highlights, the ripples, the cursor sprites and the images.
   * @param {Plan} plan - The render.
   * @returns {Input[]} Those inputs, in order.
   */
  pictureInputs = (plan: Plan): Input[] => {
    const { composition, work } = plan;
    return [
      ...backdropInput(plan),
      ...maskInput(plan),
      ...overlaysOf(composition, "highlight").map((_highlight, index) => ({ args: ["-i", path.join(work, highlightFile(index))], role: highlightRole(index) })),
      ...overlaysOf(composition, "ripple").map((_ripple, index) => ({ args: ["-i", path.join(work, rippleFile(index))], role: rippleRole(index) })),
      ...when(composition.cursor.length > NONE, () => [{ args: ["-i", path.join(work, WORK.cursor)], role: "cursor" }]),
      ...when(composition.cursor.some((key) => key.down === true), () => [{ args: ["-i", path.join(work, WORK.pressed)], role: "pressed" }]),
      ...overlaysOf(composition, "image").map((image, index) => ({ args: ["-i", plan.path(image.asset)], role: imageRole(index) })),
    ];
  },
  /**
   * The inputs, in order: the footage first, then what the drawing reads, the sounds and the chapters.
   * @param {Plan} plan - The render.
   * @returns {Input[]} Every input, with its role.
   */
  inputs = (plan: Plan): Input[] => {
    const { composition, format, work } = plan,
      sounds = hasSound(format);
    return [
      { args: ["-i", plan.path(composition.footage.asset)], role: "footage" },
      ...pictureInputs(plan),
      ...when(sounds, () => composition.audio.map((clip, index) => ({ args: ["-i", plan.path(clip.asset)], role: `audio${String(index)}` }))),
      ...when(sounds && composition.chapters.length > NONE, () => [{ args: ["-f", "ffmetadata", "-i", path.join(work, WORK.chapters)], role: "chapters" }]),
    ];
  };

export { hasSound, highlightRole, imageRole, inputIndex, inputs, overlaysOf, rippleRole, when };
