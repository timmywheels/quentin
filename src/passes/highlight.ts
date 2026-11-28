/**
 * The highlight pass: one steady outline per control the director clicked or pointed at, so
 * the viewer's eye lands where the cursor does. It appears once, when that action's line
 * starts or the cursor sets off for it, whichever is first, and stays until the click lands
 * (a point: until the cursor has rested), then fades straight out. It never appears before
 * its screen is on film, and the next outline never starts before this one's click: one on
 * screen at a time, the last fading as the next appears.
 *
 * An outline that blinks off and on reads as a flash: consecutive actions on the same
 * control share one outline, and one with too little room to read is left out. The
 * renderer does the fading.
 */
import type { ActionEvent, Rect } from "#formats/timeline";
import { drawing, film, withOverlays } from "#passes/look";
import type { Overlay } from "#formats/composition";
import type { Pass } from "#contracts/plugins";
import type { Script } from "#formats/script";
import { firstShownFrom } from "#core/clock";
import { shownActions } from "#formats/events";

/** The film a highlight is drawn on. */
type Film = ReturnType<typeof film>;

/** A highlight being placed: when it shows, and where. */
interface Span {
  at: number;
  end: number;
  rect: Rect;
}

/** The cursor sets off this long before a click (the cursor pass's glide and early arrival). */
const CURSOR_LEAD = 800,
  /** It stays this long after the click, the time the renderer takes to fade it out. */
  FADE_OUT = 150,
  FILM_START = 0,
  /** The actions that land on a control the viewer should look at. */
  OUTLINED: ReadonlySet<ActionEvent["action"]["kind"]> = new Set(["click", "point"]),
  PREVIOUS = 1,
  /** Shorter than this (about nine frames), an outline is a flash: it is left out. */
  SHORTEST = 300,
  VERSION = 4,
  /**
   * When an action's outline ends: at a click, or once the cursor has rested on a control pointed at.
   * @param {Film} on - The film.
   * @param {ActionEvent} action - The action.
   * @returns {number} The moment on the film's clock.
   */
  endOf = (on: Film, action: ActionEvent): number => {
    if (action.action.kind === "point") {
      return on.time(action.end);
    }
    return on.time(action.start);
  },
  /**
   * When the line anchored to an action starts on the film, if one is.
   * @param {Film} on - The film.
   * @param {Script | undefined} script - The narration.
   * @param {ActionEvent} action - The action.
   * @returns {number} The caption's start; Infinity when no line is said for it.
   */
  lineAt = (on: Film, script: Script | undefined, action: ActionEvent): number => {
    const line = script?.lines.find((candidate) => typeof candidate.anchor === "object" && candidate.anchor.action === action.id),
      caption = on.composition.captions.find((candidate) => candidate.text === line?.text);
    return caption?.at ?? Number.POSITIVE_INFINITY;
  },
  /**
   * Whether two rects are the same box.
   * @param {Rect} first - One rect.
   * @param {Rect} second - The other.
   * @returns {boolean} True when they match.
   */
  sameRect = (first: Rect, second: Rect): boolean => first.left === second.left && first.top === second.top && first.width === second.width && first.height === second.height,
  /**
   * The spans with each one on the control the one before it framed joined onto that one.
   * @param {Span[]} spans - In time order.
   * @returns {Span[]} The joined spans.
   */
  carriedOn = (spans: readonly Span[]): Span[] => {
    const joined: Span[] = [];
    for (const span of spans) {
      const last = joined.at(-PREVIOUS);
      if (last && sameRect(last.rect, span.rect)) {
        joined[joined.length - PREVIOUS] = { ...last, end: span.end };
      } else {
        joined.push(span);
      }
    }
    return joined;
  },
  /**
   * When the screen an action starts on is there to frame: once the film shows the action
   * ahead of it settled (a hold before the action can show that screen early).
   * @param {Film} on - The film.
   * @param {ActionEvent | undefined} before - The action ahead of it, if any.
   * @returns {number} The moment on the film's clock; the film's start when nothing is ahead.
   */
  settledAt = (on: Film, before: ActionEvent | undefined): number => {
    if (!before) {
      return FILM_START;
    }
    return Math.max(FILM_START, Math.round(firstShownFrom(on.composition.video, before.end)));
  },
  /**
   * Where and when each outlined action's outline shows: from its line or the cursor setting
   * off, whichever is first, but not before its screen is on film, up to its click.
   * @param {Film} on - The film.
   * @param {ActionEvent[]} actions - The shown actions, in order.
   * @param {Script | undefined} script - The narration.
   * @returns {Span[]} One span per outlined action, before any is merged or dropped.
   */
  spansOf = (on: Film, actions: readonly ActionEvent[], script: Script | undefined): Span[] =>
    actions.flatMap((action, index) => {
      const end = endOf(on, action),
        settled = settledAt(on, actions[index - PREVIOUS]),
        cue = Math.min(lineAt(on, script, action), on.time(action.start) - CURSOR_LEAD);
      if (!OUTLINED.has(action.action.kind) || !action.rect) {
        return [];
      }
      return [{ at: Math.min(end, Math.max(settled, cue)), end, rect: on.rect(action.rect) }];
    }),
  /**
   * The highlights for a film: each outlined action's span, joined where one carries on from
   * the last, without any too short to read, each fading out just after its click. The next
   * never starts before that click, so at most one fades out as the next fades in.
   * @param {Film} on - The film.
   * @param {ActionEvent[]} actions - The shown actions, in order.
   * @param {Script | undefined} script - The narration.
   * @returns {Overlay[]} The highlight overlays.
   */
  outlines = (on: Film, actions: readonly ActionEvent[], script: Script | undefined): Overlay[] => {
    const spans = carriedOn(spansOf(on, actions, script)).filter((span) => span.end - span.at >= SHORTEST);
    return spans.map((span) => ({ at: span.at, duration: Math.min(on.composition.duration, span.end + FADE_OUT) - span.at, kind: "highlight", rect: span.rect }));
  },
  /**
   * The highlight pass: adds a highlight overlay on each control clicked or pointed at.
   * @returns {Pass} The pass.
   */
  highlight = (): Pass =>
    drawing({ name: "highlight", settings: {}, uses: [], version: VERSION }, (build) => {
      const on = film(build);
      return withOverlays(build, on.composition, outlines(on, shownActions(build.timeline), build.script));
    });

export { highlight };
