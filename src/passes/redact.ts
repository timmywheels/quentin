/**
 * The redact pass: blurs personal data in the footage's controls. A control is blurred when
 * its name or the text typed into it matches a pattern, or, when asked to, when the judge says
 * it shows personal data; for as long as it is on screen, so no frame lets it slip. While an
 * action changes the screen, the blurs of the screens before and after it are both up.
 *
 * Only controls are covered: a screen records no rects for its other text (a heading, a list
 * row), so a typed value that shows up there is logged rather than blurred.
 */
import type { ActionEvent, Control, Rect, Screen, Target, Timeline } from "#formats/timeline";
import type { Build, ContextPart, Pass } from "#contracts/plugins";
import { film, withOverlays } from "#passes/look";
import type { Overlay } from "#formats/composition";
import { actionsOf } from "#formats/events";
import { flaggedFor } from "#passes/redact-judge";

/** The film a redaction is drawn on. */
type Film = ReturnType<typeof film>;

/** A screen while it is on the film: from when the action that brings it starts until the action that changes it ends. */
interface Showing {
  at: number;
  id: string;
  screen: Screen;
  until: number;
}

/** Text typed that matched a pattern: hidden in its control from the screen it was typed on. */
interface Typed {
  from: number;
  target: Target;
  text: string;
}

/** Where a screen first appears among the actions, and the action that brought it. */
interface Change {
  id: string;
  previous: ActionEvent | null;
  screen: Screen;
}

/** Why a control on a screen is hidden. */
interface Reasons {
  flagged: ReadonlySet<Control>;
  match: readonly RegExp[];
  typed: readonly Typed[];
}

/** A rect blurred for a stretch of the film. */
interface Span {
  at: number;
  rect: Rect;
  until: number;
}

interface RedactOptions {
  /** Also ask `context.judge` which controls show personal data. */
  judge?: boolean;
  /** Patterns for a control's name or the text typed into it. Text outside controls is not covered. */
  match?: RegExp[];
}

const FILM_START = 0,
  FIRST_NTH = 0,
  NEXT = 1,
  NOT_FOUND = -1,
  VERSION = 2,
  /**
   * Whether text matches any pattern. `search` ignores a global pattern's last index, so a
   * pattern reused across controls can't skip one.
   * @param {RegExp[]} match - The patterns.
   * @param {string} text - A control's name or typed text.
   * @returns {boolean} True when one matches.
   */
  matches = (match: readonly RegExp[], text: string): boolean => match.some((pattern) => text.search(pattern) !== NOT_FOUND),
  /**
   * When a screen may first be on the film: as soon as the action that brings it starts (a
   * click can navigate, and a scroll moves the page, before the action settles), or at the start.
   * @param {Film} on - The film.
   * @param {ActionEvent | null} previous - The action before the screen was read, if any.
   * @returns {number} The time on the film's clock.
   */
  appearsAt = (on: Film, previous: ActionEvent | null): number => {
    if (!previous) {
      return FILM_START;
    }
    return on.time(previous.start);
  },
  /**
   * When a screen may last be on the film: once the action that changes it has settled, or
   * the film's end.
   * @param {Film} on - The film.
   * @param {Change | undefined} next - The next screen's change, if any.
   * @returns {number} The time on the film's clock.
   */
  goneAt = (on: Film, next: Change | undefined): number => {
    if (!next?.previous) {
      return on.composition.duration;
    }
    return on.time(next.previous.end);
  },
  /**
   * Each screen the film shows, in order. Neighbouring showings overlap for the action that
   * changes one into the other, so both screens' blurs cover every frame of the change.
   * @param {Film} on - The film.
   * @param {Timeline} timeline - The timeline.
   * @returns {Showing[]} The showings, in order.
   */
  showings = (on: Film, timeline: Timeline): Showing[] => {
    const actions = actionsOf(timeline),
      changes: Change[] = actions.flatMap((action, index) => {
        const previous = actions[index - NEXT] ?? null,
          screen = timeline.screens[action.before];
        if (!screen || previous?.before === action.before) {
          return [];
        }
        return [{ id: action.before, previous, screen }];
      });
    return changes.map((change, index) => ({
      at: appearsAt(on, change.previous),
      id: change.id,
      screen: change.screen,
      until: goneAt(on, changes[index + NEXT]),
    }));
  },
  /**
   * Typing whose text matches a pattern, with the showing it was typed on.
   * @param {Showing[]} shown - The showings.
   * @param {Timeline} timeline - The timeline.
   * @param {RegExp[]} match - The patterns.
   * @returns {Typed[]} What was typed that must stay hidden.
   */
  typedFor = (shown: readonly Showing[], timeline: Timeline, match: readonly RegExp[]): Typed[] =>
    actionsOf(timeline)
      .flatMap((event: ActionEvent) => {
        const from = shown.findIndex((showing) => showing.id === event.before);
        if (event.action.kind !== "type" || from === NOT_FOUND || !matches(match, event.action.text)) {
          return [];
        }
        return [{ from, target: event.action.target, text: event.action.text }];
      }),
  /**
   * Whether an action's target is a control: by role and name, or by a point inside it.
   * @param {Target} target - The target.
   * @param {Control} control - A control on screen.
   * @returns {boolean} True when the target is that control.
   */
  targets = (target: Target, control: Control): boolean => {
    const { rect } = control;
    if ("point" in target) {
      const { left, top } = target.point;
      return left >= rect.left && left < rect.left + rect.width && top >= rect.top && top < rect.top + rect.height;
    }
    return target.role === control.role && target.name === control.name && (target.nth ?? FIRST_NTH) === control.nth;
  },
  /**
   * Whether a control on a showing is hidden.
   * @param {Reasons} reasons - The patterns, what was typed, and what the judge flagged.
   * @param {Control} control - The control.
   * @param {number} index - The showing's place in the film.
   * @returns {boolean} True when it is blurred.
   */
  hidden = (reasons: Reasons, control: Control, index: number): boolean =>
    matches(reasons.match, control.name) ||
    reasons.flagged.has(control) ||
    reasons.typed.some((typed) => typed.from <= index && targets(typed.target, control)),
  /**
   * Whether a screen's text shows a value on a line that isn't one of its controls (a heading,
   * a list row), where there is no rect to blur.
   * @param {Screen} screen - The screen.
   * @param {string} value - The typed value.
   * @returns {boolean} True when it does.
   */
  outsideControls = (screen: Screen, value: string): boolean =>
    screen.text
      .split("\n")
      .some((line) => line.includes(value) && !screen.controls.some((control) => line.includes(`${control.role} "${control.name}"`))),
  /**
   * Says where a matched typed value shows up as a later screen's text, outside any control,
   * where the pass can't blur it.
   * @param {Typed[]} typed - What was typed that must stay hidden.
   * @param {Showing[]} shown - The showings.
   * @param {(message: string) => void} log - Where to say so.
   * @returns {void}
   */
  warnUncovered = (typed: readonly Typed[], shown: readonly Showing[], log: (message: string) => void): void => {
    const seen = typed.flatMap((value) =>
      shown
        .filter((showing, index) => index > value.from && outsideControls(showing.screen, value.text))
        .map((showing) => `redact: "${value.text}" shows as text on ${showing.screen.where}, outside any control, so it isn't blurred there.`),
    );
    for (const message of new Set(seen)) {
      log(message);
    }
  },
  /**
   * The parts of the context the pass reads: the judge, only when it asks one.
   * @param {RedactOptions} options - The pass's options.
   * @returns {ContextPart[]} Those parts.
   */
  usesOf = (options: RedactOptions): ContextPart[] => {
    if (options.judge === true) {
      return ["judge"];
    }
    return [];
  },
  /**
   * Whether two rects are the same box.
   * @param {Rect} one - A rect.
   * @param {Rect} other - Another.
   * @returns {boolean} True when they match exactly.
   */
  sameRect = (one: Rect, other: Rect): boolean =>
    one.left === other.left && one.top === other.top && one.width === other.width && one.height === other.height,
  /**
   * Joins spans of the same rect that run on from each other, so a field blurred across
   * several screens is one overlay.
   * @param {Span[]} spans - The spans, in film order.
   * @returns {Span[]} The joined spans, in film order.
   */
  joined = (spans: readonly Span[]): Span[] => {
    const out: Span[] = [];
    for (const span of spans) {
      const same = out.findLast((earlier) => sameRect(earlier.rect, span.rect));
      if (same && same.until >= span.at) {
        same.until = Math.max(same.until, span.until);
      } else {
        out.push({ ...span });
      }
    }
    return out;
  },
  /**
   * The blurs for a build: every hidden control on every showing, joined.
   * @param {Build} build - The build so far.
   * @param {Reasons} reasons - Why controls are hidden.
   * @param {Showing[]} shown - The showings.
   * @returns {Overlay[]} The redact overlays, in film order.
   */
  blurs = (build: Build, reasons: Reasons, shown: readonly Showing[]): Overlay[] => {
    const on = film(build),
      spans = shown.flatMap((showing, index) =>
        showing.screen.controls
          .filter((control) => showing.until > showing.at && hidden(reasons, control, index))
          .map((control) => ({ at: showing.at, rect: on.rect(control.rect), until: showing.until })),
      );
    return joined(spans).map((span) => ({ at: span.at, duration: span.until - span.at, kind: "redact", rect: span.rect }));
  },
  /**
   * The redact pass: adds a redact overlay over each control that shows personal data.
   * @param {RedactOptions} [options] - The patterns, and whether to ask the judge.
   * @returns {Pass} The pass.
   */
  redact = (options: RedactOptions = {}): Pass => ({
    name: "redact",
    run: async (build, context) => {
      const on = film(build),
        match = options.match ?? [],
        shown = showings(on, build.timeline),
        flagged = await flaggedFor(options, context, shown),
        reasons = { flagged, match, typed: typedFor(shown, build.timeline, match) };
      warnUncovered(reasons.typed, shown, context.log);
      return withOverlays(build, on.composition, blurs(build, reasons, shown));
    },
    settings: { judge: options.judge === true, match: (options.match ?? []).map((pattern) => [pattern.source, pattern.flags]) },
    uses: usesOf(options),
    version: VERSION,
  });

export { redact };
export type { RedactOptions, Showing };
