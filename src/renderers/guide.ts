/**
 * A written step-by-step guide from the same run as the film: a heading from the title, then
 * one numbered step per action, each with the screenshot of the screen it started on. A step
 * says its narrated line, or the action's why when nothing was narrated there, so a guide
 * reads whole even before a script is written. Written as renders/<timeline id>.md, with the
 * screenshots copied beside it into renders/<timeline id>/, blurred where the film blurs them.
 */
import type { ActionEvent, AssetRef, Rect, Size, Timeline } from "#formats/timeline";
import { RENDERS, renderName } from "#core/project";
import type { Renderer, Store } from "#contracts/plugins";
import { hiddenRects, redactedShot } from "#renderers/redacted";
import type { Script } from "#formats/script";
import { messageOf } from "#core/errors";
import path from "node:path";
import { shownActions } from "#formats/events";

/** One screenshot to copy next to the guide. */
interface Copy {
  from: AssetRef;
  /** The screen it shows. */
  screen: string;
  /** Its name in the store, beside the guide. */
  to: string;
}

/** A guide's text and the screenshots it links to. */
interface Guide {
  copies: Copy[];
  markdown: string;
}

const NONE = 0,
  FIRST = 0,
  NUMBER_FROM = 1,
  ENDS_A_SENTENCE = /[.!?]$/u,
  TRAILING_STOP = /\.+$/u,
  /** Characters Markdown would read as formatting anywhere in a line. */
  MARKUP = /[\\`*_[\]<>]/gu,
  /** What turns the start of a line into a list item, or a heading or quote. */
  NUMBERED = /^(?<number>\d+)(?<mark>[.)])/u,
  SYMBOL = /^(?<symbol>[#>+-])/u,
  /**
   * Text as Markdown shows it literally, on one line.
   * @param {string} text - Plain text.
   * @returns {string} The text with formatting characters escaped.
   */
  literal = (text: string): string =>
    text
      .replaceAll(/\s+/gu, " ")
      .trim()
      .replaceAll(MARKUP, String.raw`\$&`)
      .replace(NUMBERED, String.raw`$<number>\$<mark>`)
      .replace(SYMBOL, String.raw`\$<symbol>`),
  /**
   * A few words as a sentence: capitalised, with a full stop.
   * @param {string} words - Like an action's why ("open the form").
   * @returns {string} "Open the form."
   */
  sentence = (words: string): string => {
    const trimmed = words.trim(),
      capitalised = `${trimmed.charAt(FIRST).toUpperCase()}${trimmed.slice(NUMBER_FROM)}`;
    if (ENDS_A_SENTENCE.test(capitalised)) {
      return capitalised;
    }
    return `${capitalised}.`;
  },
  /**
   * The lines anchored at one place, in script order.
   * @param {Script | null} script - The script, if there is one.
   * @param {(anchor: Script["lines"][number]["anchor"]) => boolean} at - Whether a line's anchor is the place.
   * @returns {string[]} Their texts.
   */
  linesAt = (script: Script | null, at: (anchor: Script["lines"][number]["anchor"]) => boolean): string[] => (script?.lines ?? []).filter((line) => at(line.anchor)).map((line) => line.text),
  /**
   * What a step says: its narrated lines, or the action's why when it has none.
   * @param {ActionEvent} action - The action.
   * @param {Script | null} script - The script, if there is one.
   * @returns {string} The step's text.
   */
  stepText = (action: ActionEvent, script: Script | null): string => {
    const said = linesAt(script, (anchor) => typeof anchor === "object" && anchor.action === action.id);
    if (said.length > NONE) {
      return said.join(" ");
    }
    return sentence(action.why);
  },
  /**
   * Where the guide is written in the store.
   * @param {Timeline} timeline - The timeline.
   * @returns {string} Its name.
   */
  guideName = (timeline: Timeline): string => renderName(timeline.id, "md"),
  /**
   * One segment of a link, URL-encoded. encodeURIComponent leaves brackets alone, and
   * Markdown ends a link at the first ")".
   * @param {string} part - A file or folder name.
   * @returns {string} The name as a link writes it.
   */
  linkPart = (part: string): string => encodeURIComponent(part).replaceAll("(", "%28").replaceAll(")", "%29"),
  /**
   * A screenshot copied beside the guide, and the guide's link to it.
   * @param {Timeline} timeline - The timeline.
   * @param {string} screen - The screen's key.
   * @param {AssetRef} shot - Its screenshot.
   * @returns {{ copy: Copy; link: string }} The copy, and its path relative to the guide, URL-encoded.
   */
  shotCopy = (timeline: Timeline, screen: string, shot: AssetRef): { copy: Copy; link: string } => {
    const to = `${RENDERS}/${timeline.id}/${screen}${path.extname(shot.path) || ".png"}`,
      relative = path.posix.relative(path.posix.dirname(guideName(timeline)), to);
    return { copy: { from: shot, screen, to }, link: relative.split("/").map((part) => linkPart(part)).join("/") };
  },
  /**
   * A step with its screenshot indented under its text, so Markdown keeps it in the list item.
   * @param {string} marker - The step's number, as the list writes it.
   * @param {{ action: ActionEvent; text: string }} step - The action and the step's text.
   * @param {{ copy: Copy; link: string }} shot - The screenshot's copy and link.
   * @returns {{ copy: Copy[]; markdown: string }} The step's Markdown and the screenshot to copy.
   */
  illustrated = (marker: string, step: { action: ActionEvent; text: string }, shot: { copy: Copy; link: string }): { copy: Copy[]; markdown: string } => ({
    copy: [shot.copy],
    markdown: `${marker}${literal(step.text)}\n\n${" ".repeat(marker.length)}![${literal(sentence(step.action.why))}](${shot.link})`,
  }),
  /**
   * One numbered step: its text, then its screenshot indented under it.
   * @param {Timeline} timeline - The timeline.
   * @param {{ action: ActionEvent; number: number; text: string }} step - The action, its number and its text.
   * @returns {{ copy: Copy[]; markdown: string }} The step's Markdown and the screenshot to copy, if any.
   */
  stepBlock = (timeline: Timeline, step: { action: ActionEvent; number: number; text: string }): { copy: Copy[]; markdown: string } => {
    const marker = `${String(step.number)}. `,
      shot = timeline.screens[step.action.before]?.screenshot;
    if (!shot) {
      return { copy: [], markdown: `${marker}${literal(step.text)}` };
    }
    return illustrated(marker, step, shotCopy(timeline, step.action.before, shot));
  },
  /**
   * The guide's Markdown and the screenshots to copy beside it.
   * @param {Timeline} timeline - The run.
   * @param {Script | null} script - Its narration, if written.
   * @returns {Guide} The guide.
   */
  guideMarkdown = (timeline: Timeline, script: Script | null): Guide => {
    const actions = shownActions(timeline),
      steps = actions.map((action, index) => stepBlock(timeline, { action, number: index + NUMBER_FROM, text: stepText(action, script) })),
      opening = linesAt(script, (anchor) => anchor === "open").map((text) => literal(text)),
      closing = linesAt(script, (anchor) => anchor === "close").map((text) => literal(text)),
      heading = `# ${literal((timeline.title ?? timeline.goal).trim().replace(TRAILING_STOP, ""))}`,
      unique = new Map(steps.flatMap((step) => step.copy).map((copy) => [copy.to, copy]));
    return { copies: [...unique.values()], markdown: `${[heading, ...opening, ...steps.map((step) => step.markdown), ...closing].join("\n\n")}\n` };
  },
  /**
   * Copies a screenshot beside the guide, blurred where the film blurs that screen.
   * @param {Copy} copy - The screenshot and where it goes.
   * @param {{ hidden: Map<string, Rect[]>; viewport: Size }} film - What the film blurs on each screen, and the viewport the screenshots show.
   * @param {Store} store - The store.
   * @returns {Promise<AssetRef>} The copy.
   */
  copyShot = async (copy: Copy, film: { hidden: ReadonlyMap<string, Rect[]>; viewport: Size }, store: Store): Promise<AssetRef> => {
    try {
      return await store.put(copy.to, await redactedShot(await store.get(copy.from), film.hidden.get(copy.screen) ?? [], film.viewport));
    } catch (error) {
      throw new Error(`The guide can't blur what the film hides in ${copy.from.path}: ${messageOf(error)}`, { cause: error });
    }
  },
  /**
   * The guide renderer.
   * @returns {Renderer} A renderer for "md".
   */
  guide = (): Renderer => ({
    formats: ["md"],
    render: async (build, format, store) => {
      if (format !== "md") {
        throw new Error(`The guide renderer makes Markdown ("md"); it can't make "${format}".`);
      }
      const { copies, markdown } = guideMarkdown(build.timeline, build.script ?? null),
        film = { hidden: hiddenRects(build), viewport: build.timeline.surface.viewport },
        [asset] = await Promise.all([
          store.put(guideName(build.timeline), new TextEncoder().encode(markdown)),
          ...copies.map(async (copy) => {
            const copied = await copyShot(copy, film, store);
            return copied;
          }),
        ]);
      return asset;
    },
  });

export { guide, guideMarkdown };
export type { Guide };
