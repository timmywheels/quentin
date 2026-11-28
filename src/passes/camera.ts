/**
 * The camera pass: zooms in where the work happens. Consecutive actions on one screen whose
 * controls sit close enough together share one camera: a rect around them, padded, shaped
 * like the footage's frame and inside it, held while they happen. The renderer eases in and
 * out of it. Only the footage zooms, so captions beside or below it stay put.
 *
 * A camera that keeps moving is tiring to watch. A lone click gets no zoom, and when the next
 * group is on the same screen and nothing in between happens outside the view, the camera
 * holds until it and then pans across, rather than zooming out and back in.
 */
import type { ActionEvent, Rect, Screen, Size } from "#formats/timeline";
import { drawing, film, withOverlays } from "#passes/look";
import type { Overlay } from "#formats/composition";
import type { Pass } from "#contracts/plugins";
import { centre } from "#core/geometry";
import { shownActions } from "#formats/events";

/** The film the camera is placed on, with the screens it reads and the most it may zoom. */
type Scene = ReturnType<typeof film> & { screens: Readonly<Record<string, Screen>>; zoom: number };

/** Actions the camera frames together, with their controls on the canvas. */
interface Group {
  actions: ActionEvent[];
  rects: Rect[];
}

const DEFAULT_ZOOM = 1.6,
  /** Actions that change a field's value, or nothing at all (a point), but not what the screen is. */
  FILLS: ReadonlySet<ActionEvent["action"]["kind"]> = new Set(["point", "type", "upload"]),
  HALF = 2,
  /*
   * The cut puts a hold a few frames before the action it waits for; a hold ending this
   * close before an action is the one held while the action's line is said.
   */
  HOLD_NEAR = 250,
  LAST = -1,
  NEXT = 1,
  PADDING = 48,
  SINGLE = 1,
  START_INDEX = 0,
  /** Actions that land on one control and move on: alone, they get no zoom. */
  TAPS: ReadonlySet<ActionEvent["action"]["kind"]> = new Set(["click", "point"]),
  VERSION = 6,
  /**
   * How long something is held on the film between two moments.
   * @param {number} from - When it starts, on the film's clock.
   * @param {number} until - When it ends.
   * @returns {{ at: number; duration: number }[]} The span, or nothing when it has no length.
   */
  held = (from: number, until: number): { at: number; duration: number }[] => {
    if (until <= from) {
      return [];
    }
    return [{ at: from, duration: until - from }];
  },
  /**
   * When the camera moves in for an action: as the hold before it starts, when the picture
   * holds there while its line is said, so the view is in place before the work begins;
   * otherwise at the action's moment.
   * @param {Scene} on - The film.
   * @param {ActionEvent} action - The group's first action.
   * @returns {number} The time on the film's clock.
   */
  inFor = (on: Scene, action: ActionEvent): number => {
    const moment = on.time(action.start),
      hold = on.composition.video.find((clip) => "hold" in clip && Math.round(clip.at + clip.duration) <= moment && clip.at + clip.duration >= moment - HOLD_NEAR);
    if (!hold) {
      return moment;
    }
    return Math.round(hold.at);
  },
  /**
   * Whether a rect lies inside another.
   * @param {Rect} inner - The rect.
   * @param {Rect} outer - The one it may be in.
   * @returns {boolean} True when it is wholly inside.
   */
  inside = (inner: Rect, outer: Rect): boolean =>
    inner.left >= outer.left && inner.top >= outer.top && inner.left + inner.width <= outer.left + outer.width && inner.top + inner.height <= outer.top + outer.height,
  /**
   * A rect grown on every side.
   * @param {Rect} rect - The rect.
   * @param {number} by - How far, in pixels.
   * @returns {Rect} The padded rect.
   */
  padded = (rect: Rect, by: number): Rect => ({
    height: rect.height + by * HALF,
    left: rect.left - by,
    top: rect.top - by,
    width: rect.width + by * HALF,
  }),
  /**
   * Whether two actions happen on one screen: the same reading, or the same place read again
   * after a field was filled in. A click or key press at the same place can open a dialog or
   * a new view without changing the address, so it ends the screen.
   * @param {Record<string, Screen>} screens - The timeline's screens.
   * @param {ActionEvent} earlier - The action before.
   * @param {ActionEvent} later - The action after.
   * @returns {boolean} True when they share a screen.
   */
  sameScreen = (screens: Readonly<Record<string, Screen>>, earlier: ActionEvent, later: ActionEvent): boolean => {
    const before = screens[earlier.before],
      after = screens[later.before];
    if (earlier.before === later.before) {
      return true;
    }
    if (!before || !after || !FILLS.has(earlier.action.kind)) {
      return false;
    }
    return before.where === after.where;
  },
  /**
   * Whether the camera can hold from one shot until the next and pan across: every action
   * from the first's last to the next's first stays on one screen, none scrolls, and each one
   * in between with a control has it inside the first's view.
   * @param {Scene} on - The film.
   * @param {ActionEvent[]} between - The actions from the first shot's last to the next's first, both included.
   * @param {Rect} view - The first shot's camera.
   * @returns {boolean} True when it can hold.
   */
  holds = (on: Scene, between: readonly ActionEvent[], view: Rect): boolean =>
    between.every((action, index) => {
      const next = between[index + NEXT],
        inView = index === START_INDEX || !next || !action.rect || inside(on.rect(action.rect), view);
      return action.action.kind !== "scroll" && inView && (!next || sameScreen(on.screens, action, next));
    }),
  /**
   * The smallest box holding every rect.
   * @param {Rect[]} rects - At least one rect.
   * @returns {Rect} Their union.
   */
  union = (rects: readonly Rect[]): Rect => {
    const left = Math.min(...rects.map((rect) => rect.left)),
      top = Math.min(...rects.map((rect) => rect.top)),
      right = Math.max(...rects.map((rect) => rect.left + rect.width)),
      bottom = Math.max(...rects.map((rect) => rect.top + rect.height));
    return { height: bottom - top, left, top, width: right - left };
  },
  /**
   * Whether controls fit in the camera's smallest view once padded.
   * @param {Rect[]} rects - The controls, on the canvas.
   * @param {Size} view - The smallest view: the footage's frame over the zoom.
   * @returns {boolean} True when the padded union fits.
   */
  fits = (rects: readonly Rect[], view: Size): boolean => {
    const box = padded(union(rects), PADDING);
    return box.width <= view.width && box.height <= view.height;
  },
  /**
   * The camera's rect around a group: padded, shaped like the footage's frame, never smaller
   * than the zoom allows, and kept inside the frame.
   * @param {Rect[]} rects - The group's controls, on the canvas.
   * @param {Rect} frame - Where the footage sits on the canvas.
   * @param {number} zoom - The most the camera may zoom.
   * @returns {Rect} The camera's rect, in canvas pixels inside the frame.
   */
  framing = (rects: readonly Rect[], frame: Rect, zoom: number): Rect => {
    const around = padded(union(rects), PADDING),
      aspect = frame.width / frame.height,
      width = Math.min(frame.width, Math.max(around.width, around.height * aspect, frame.width / zoom)),
      height = width / aspect,
      middle = centre(around),
      left = Math.min(Math.max(middle.left - width / HALF, frame.left), frame.left + frame.width - width),
      top = Math.min(Math.max(middle.top - height / HALF, frame.top), frame.top + frame.height - height);
    return { height: Math.round(height), left: Math.round(left), top: Math.round(top), width: Math.round(width) };
  },
  /**
   * Puts an action with a control in the groups: it joins the open group when it is on the
   * same screen and still fits the zoom, or starts a group of its own.
   * @param {Scene} on - The scene.
   * @param {Group[]} groups - The groups so far; the last is the open one. Changed in place.
   * @param {ActionEvent & { rect: Rect }} action - The action.
   * @returns {void} Nothing.
   */
  place = (on: Scene, groups: Group[], action: ActionEvent & { rect: Rect }): void => {
    const open = groups.at(LAST),
      last = open?.actions.at(LAST),
      rect = on.rect(action.rect),
      frame = on.composition.footage.rect,
      view = { height: frame.height / on.zoom, width: frame.width / on.zoom };
    if (open && last && sameScreen(on.screens, last, action) && fits([...open.rects, rect], view)) {
      open.actions.push(action);
      open.rects.push(rect);
      return;
    }
    groups.push({ actions: [action], rects: [rect] });
  },
  /**
   * Splits the actions into groups the camera can frame together. A scroll closes the open
   * group, since it moves every control; an action with no control (a key press) leaves it open.
   * @param {Scene} on - The scene.
   * @param {ActionEvent[]} actions - The actions that worked, in order.
   * @returns {Group[]} The groups, in order; a scroll leaves an empty one behind.
   */
  grouped = (on: Scene, actions: readonly ActionEvent[]): Group[] => {
    const groups: Group[] = [];
    for (const action of actions) {
      if (action.action.kind === "scroll") {
        groups.push({ actions: [], rects: [] });
      } else if (action.rect) {
        place(on, groups, { ...action, rect: action.rect });
      }
    }
    return groups;
  },
  /**
   * The camera overlay for a group, held from its first action (or the hold before it) to its last's end.
   * A lone click or point gets none: zooming in for one tap only makes the viewer seasick.
   * @param {Scene} on - The film.
   * @param {Group} group - The group.
   * @returns {Overlay[]} The camera, or nothing.
   */
  shot = (on: Scene, group: Group): Overlay[] => {
    const [first] = group.actions,
      last = group.actions.at(LAST);
    if (!first || !last || (group.actions.length === SINGLE && TAPS.has(first.action.kind))) {
      return [];
    }
    return held(inFor(on, first), on.time(last.end)).map((span) => ({
      at: span.at,
      duration: span.duration,
      kind: "camera",
      rect: framing(group.rects, on.composition.footage.rect, on.zoom),
    }));
  },
  /**
   * The groups' cameras, each held until the next where the camera can pan straight across.
   * @param {Scene} on - The film.
   * @param {ActionEvent[]} actions - The shown actions, in order.
   * @param {Group[]} groups - The groups.
   * @returns {Overlay[]} The cameras.
   */
  cameras = (on: Scene, actions: readonly ActionEvent[], groups: readonly Group[]): Overlay[] => {
    const shots = groups.flatMap((group) => shot(on, group).map((overlay) => ({ first: group.actions[START_INDEX], last: group.actions.at(LAST), overlay })));
    return shots.map(({ last, overlay }, index) => {
      const next = shots[index + NEXT],
        from = actions.findIndex((action) => action.id === last?.id),
        until = actions.findIndex((action) => action.id === next?.first?.id);
      if (!next || overlay.kind !== "camera" || from < START_INDEX || until < from || !holds(on, actions.slice(from, until + NEXT), overlay.rect)) {
        return overlay;
      }
      return Object.assign(overlay, { duration: Math.max(overlay.duration, next.overlay.at - overlay.at) });
    });
  },
  /**
   * The camera pass: adds a camera overlay for each group of nearby actions on one screen.
   * @param {{ zoom?: number }} [options] - `zoom`: the most it zooms in; default 1.6×.
   * @returns {Pass} The pass.
   */
  camera = (options: { zoom?: number } = {}): Pass =>
    drawing({ name: "camera", settings: options, uses: [], version: VERSION }, (build) => {
      const on = { ...film(build), screens: build.timeline.screens, zoom: options.zoom ?? DEFAULT_ZOOM },
        actions = shownActions(build.timeline),
        groups = grouped(on, actions);
      return withOverlays(build, on.composition, cameras(on, actions, groups));
    });

export { camera };
