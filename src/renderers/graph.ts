/**
 * The composition as one ffmpeg filter graph. Pure: it only builds text, so every part of a
 * film can be tested without ffmpeg. The picture is stacked in layers, each reading the
 * picture so far:
 *
 *   footage: clips → laid on the canvas → redactions → highlights → ripples → footage images → cursor → camera
 *   chrome:  background, backdrop and mask → stage images → text → captions → the output format
 *
 * The camera zooms only the footage layer, which carries what marks the footage along; the
 * chrome goes over it unzoomed, so the stage stays put and a caption never moves onto the
 * control being used.
 */
import type { AudioClip, Composition } from "#formats/composition";
import type { Input, Layer, Plan } from "#renderers/types";
import { camera, pointer } from "#renderers/motion";
import { cutFootage, lay, place } from "#renderers/footage";
import { hasSound, highlightRole, imageRole, inputIndex, inputs, overlaysOf, rippleRole, when } from "#renderers/inputs";
import { picture, redaction, subtitles } from "#renderers/layers";
import { seconds, term } from "#renderers/ease";
import { WORK } from "#renderers/work";
import { highlightLayer } from "#renderers/highlights";
import { rippleLayer } from "#renderers/ripples";

/** The picture so far: the graph's statements and the label of the top layer. */
interface Chain {
  label: string;
  statements: string[];
}

/** What the filter graph gives the command line. */
interface Graph {
  /** Whether the graph writes an "audio" label. It always writes "video". */
  audio: boolean;
  graph: string;
  inputs: Input[];
}

const AUDIO = { layout: "stereo", rate: 48_000 },
  /** A GIF plays at a lower frame rate and at most this wide, to keep the file shareable. */
  GIF = { fps: 12, width: 960 },
  NONE = 0,
  /**
   * Adds a layer to the picture under a fresh label.
   * @param {Chain} chain - The picture so far.
   * @param {Layer} layer - The layer.
   * @returns {Chain} The picture with the layer on top.
   */
  add = (chain: Chain, layer: Layer): Chain => {
    const output = `v${String(chain.statements.length)}`;
    return { label: output, statements: [...chain.statements, layer(chain.label, output)] };
  },
  /**
   * The cursor sprites: the resting one whenever there are keys, the pressed one when it is
   * ever down. Their inputs exist only then, so they are looked up only then.
   * @param {Composition} composition - The composition.
   * @param {Input[]} list - The inputs.
   * @returns {Layer[]} The cursor's layers, if any.
   */
  cursorLayers = (composition: Composition, list: readonly Input[]): Layer[] => {
    const layers: Layer[] = [];
    if (composition.cursor.length > NONE) {
      layers.push(pointer(composition, { input: inputIndex(list, "cursor"), pressed: false }));
    }
    if (composition.cursor.some((key) => key.down === true)) {
      layers.push(pointer(composition, { input: inputIndex(list, "pressed"), pressed: true }));
    }
    return layers;
  },
  /**
   * The image overlays on one layer, each over the picture so far. Their inputs are numbered
   * among all the composition's images, whichever layer each is on.
   * @param {Composition} composition - The composition.
   * @param {Input[]} list - The inputs.
   * @param {"chrome" | "footage"} layer - Which layer to draw.
   * @returns {Layer[]} One layer per image on it.
   */
  images = (composition: Composition, list: readonly Input[], layer: "chrome" | "footage"): Layer[] =>
    overlaysOf(composition, "image").flatMap((overlay, index) => {
      if ((overlay.layer ?? "chrome") !== layer) {
        return [];
      }
      return picture(overlay, inputIndex(list, imageRole(index)), composition.canvas.fps);
    }),
  /**
   * The output format's needs: a GIF's lower rate, width and palette (made per frame, so the
   * film needn't be held in memory for one palette), or even sides and 4:2:0 colour for video.
   * @param {Plan} plan - The render.
   * @returns {Layer} The last layer, labelled "video".
   */
  finish =
    (plan: Plan): Layer =>
    (input) => {
      if (plan.format === "gif") {
        return `[${input}]fps=${String(GIF.fps)},scale=w='min(iw,${String(GIF.width)})':h=-1:flags=lanczos,split[gifa][gifb];[gifa]palettegen=stats_mode=single[palette];[gifb][palette]paletteuse=new=1[video]`;
      }
      return `[${input}]pad=ceil(iw/2)*2:ceil(ih/2)*2,format=yuv420p[video]`;
    },
  /**
   * The chrome over the framed footage, unzoomed: the canvas, backdrop and mask, stage images, text,
   * captions and the output format.
   * @param {Plan} plan - The render.
   * @param {Input[]} list - The inputs.
   * @returns {Layer[]} The layers.
   */
  chromeLayers = (plan: Plan, list: readonly Input[]): Layer[] => {
    const { composition } = plan,
      under: { backdrop: number | null; mask: number | null } = { backdrop: null, mask: null };
    if (composition.backdrop) {
      under.backdrop = inputIndex(list, "backdrop");
    }
    if (composition.footage.mask) {
      under.mask = inputIndex(list, "mask");
    }
    return [
      place(composition, under),
      ...images(composition, list, "chrome"),
      ...when(overlaysOf(composition, "text").length > NONE, () => [subtitles(plan, WORK.texts)]),
      ...when(composition.captions.length > NONE, () => [subtitles(plan, WORK.captions)]),
      finish(plan),
    ];
  },
  /**
   * The footage layer, bottom first: the footage laid on the canvas, what marks it and footage images (each only
   * when the composition has some), and the camera, which cuts the footage's frame back out.
   * @param {Plan} plan - The render.
   * @param {Input[]} list - The inputs.
   * @returns {Layer[]} The layers.
   */
  footageLayers = (plan: Plan, list: readonly Input[]): Layer[] => {
    const { composition } = plan;
    return [
      lay(composition),
      ...overlaysOf(composition, "redact").flatMap((overlay) => redaction(overlay, composition)),
      ...overlaysOf(composition, "highlight").map((overlay, index) => highlightLayer(overlay, inputIndex(list, highlightRole(index)), composition)),
      ...overlaysOf(composition, "ripple").map((overlay, index) => rippleLayer(overlay, inputIndex(list, rippleRole(index)), composition)),
      ...images(composition, list, "footage"),
      ...cursorLayers(composition, list),
      camera(composition, overlaysOf(composition, "camera")),
    ];
  },
  /**
   * One sound at its gain, delayed to its moment.
   * @param {AudioClip} clip - The sound.
   * @param {number} input - Its input index.
   * @param {number} index - Its place among the sounds, which names its label.
   * @returns {string} The statement.
   */
  sound = (clip: AudioClip, input: number, index: number): string => {
    let gain = "";
    if (typeof clip.gain === "number") {
      gain = `volume=${term(clip.gain)},`;
    }
    return `[${String(input)}:a]${gain}adelay=delays=${String(Math.round(clip.at))}:all=1[a${String(index)}]`;
  },
  /**
   * The sounds mixed at their moments without lowering any (normalize=0 keeps a voice at the
   * level it was recorded), then padded or cut to the film's length.
   * @param {Composition} composition - The composition.
   * @param {Input[]} list - The inputs.
   * @returns {string[]} The statements, ending in the label "audio".
   */
  mix = (composition: Composition, list: readonly Input[]): string[] => {
    const { audio } = composition,
      length = seconds(composition.duration),
      labels = audio.map((_clip, index) => `[a${String(index)}]`).join("");
    return [
      ...audio.map((clip, index) => sound(clip, inputIndex(list, `audio${String(index)}`), index)),
      `${labels}amix=inputs=${String(audio.length)}:normalize=0:duration=longest,aformat=sample_rates=${String(AUDIO.rate)}:channel_layouts=${AUDIO.layout},apad=whole_dur=${length},atrim=duration=${length}[audio]`,
    ];
  },
  /**
   * The whole filter graph and the inputs it reads.
   * @param {Plan} plan - The render.
   * @returns {Graph} The graph (writing "video", and "audio" when the film has sound) and its inputs.
   */
  filterGraph = (plan: Plan): Graph => {
    const list = inputs(plan),
      audio = hasSound(plan.format) && plan.composition.audio.length > NONE;
    let chain: Chain = { label: "film", statements: cutFootage(plan.composition, inputIndex(list, "footage")) };
    for (const layer of [...footageLayers(plan, list), ...chromeLayers(plan, list)]) {
      chain = add(chain, layer);
    }
    if (audio) {
      return { audio, graph: [...chain.statements, ...mix(plan.composition, list)].join(";"), inputs: list };
    }
    return { audio, graph: chain.statements.join(";"), inputs: list };
  };

export { filterGraph };
export type { Graph };
