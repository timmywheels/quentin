/**
 * Secret values (a password, a card number): the surface types the real value, and nothing
 * else ever holds it. Directors, middleware, the log and the timeline see `{{name}}` in its
 * place; the value goes back in only where the action reaches the surface, so a replay of a
 * saved `{{password}}` types the password its own run has.
 */
import type { Action, Screen, Target } from "#formats/timeline";
import type { Performed, Surface } from "#contracts/plugins";
import { messageOf } from "#core/errors";

/** The secret values of a run, each with the name that stands in for it. */
type Secrets = readonly (readonly [string, string])[];

const FIRST = 0,
  NONE = 0,
  ONE = 1,
  // The query and fragment are where sign-in links carry their tokens.
  QUERY = /[?#]/u,
  /**
   * What stands in for a secret value.
   * @param {string} name - The value's name.
   * @returns {string} `{{name}}`.
   */
  placeholder = (name: string): string => `{{${name}}}`,
  /**
   * Text with every `{{name}}` of a secret swapped back for its value: what the surface types.
   * @param {string} text - Text a director chose or a timeline kept.
   * @param {Secrets} secrets - The secret values, each with its name.
   * @returns {string} The text with the real values.
   */
  filled = (text: string, secrets: Secrets): string => {
    const [first, ...rest] = secrets;
    if (!first) {
      return text;
    }
    return filled(text.replaceAll(placeholder(first[FIRST]), first[ONE]), rest);
  },
  /**
   * Text with every secret value swapped for its name: `{{password}}`.
   * @param {string} text - Any text bound for the timeline, the log or a model.
   * @param {Secrets} secrets - The secret values, each with its name, longest first.
   * @returns {string} The text, secrets hidden.
   */
  hidden = (text: string, secrets: Secrets): string => {
    const [first, ...rest] = secrets;
    if (!first) {
      return text;
    }
    return hidden(text.replaceAll(first[ONE], placeholder(first[FIRST])), rest);
  },
  /**
   * A screen as directors and the timeline see it: no secret in its text, controls or focus.
   * @param {Screen} screen - The screen as the surface read it.
   * @param {Secrets} secrets - The secret values, each with its name.
   * @returns {Screen} The screen, secrets hidden.
   */
  hiddenScreen = (screen: Screen, secrets: Secrets): Screen => {
    const hide = (text: string): string => hidden(text, secrets),
      { focused } = screen;
    return {
      ...screen,
      ...(focused && { focused: { ...focused, name: hide(focused.name) } }),
      controls: screen.controls.map((control) => ({ ...control, name: hide(control.name) })),
      text: hide(screen.text),
      where: hide(screen.where),
    };
  },
  /**
   * The values as a director is offered them: each secret as its `{{name}}`, which it types
   * as written and the surface fills in.
   * @param {Record<string, string>} values - The run's values.
   * @param {Secrets} secrets - The secret values, each with its name.
   * @returns {Record<string, string>} The values, secrets hidden.
   */
  offered = (values: Record<string, string>, secrets: Secrets): Record<string, string> => Object.fromEntries(Object.entries(values).map(([name, value]) => [name, hidden(value, secrets)])),
  /**
   * Opens the surface at the whole URL. Its error can quote the URL (a browser's "navigating
   * to ..."), so it is thrown again without the query or any secret.
   * @param {Surface} surface - The surface.
   * @param {string} url - The URL, token and all.
   * @param {Secrets} secrets - The secret values, each with its name.
   * @returns {Promise<void>} Resolves once open.
   */
  openHidden = async (surface: Surface, url: string, secrets: Secrets): Promise<void> => {
    try {
      await surface.open(url);
    } catch (error) {
      const tail = url.slice((url.split(QUERY).at(FIRST) ?? url).length),
        message = messageOf(error);
      // oxlint-disable-next-line preserve-caught-error -- The cause would carry the token this error exists to hide.
      throw new Error(hidden((tail === "" && message) || message.replaceAll(tail, ""), secrets));
    }
  },
  /**
   * A target with its name passed through a change.
   * @param {Target} target - The target.
   * @param {(text: string) => string} change - What to do to the name.
   * @returns {Target} The target.
   */
  renamed = (target: Target, change: (text: string) => string): Target => {
    if ("point" in target) {
      return target;
    }
    return { ...target, name: change(target.name) };
  },
  /**
   * An action with its typed text and its target's name passed through a change. With no
   * secrets it is the very same action, which a middleware may compare by identity.
   * @param {Action} action - The action.
   * @param {(text: string) => string} change - What to do to each.
   * @param {Secrets} secrets - The run's secrets.
   * @returns {Action} The action.
   */
  changed = (action: Action, change: (text: string) => string, secrets: Secrets): Action => {
    if (secrets.length === NONE) {
      return action;
    }
    if (action.kind === "type") {
      return { ...action, target: renamed(action.target, change), text: change(action.text) };
    }
    if ("target" in action) {
      return { ...action, target: renamed(action.target, change) };
    }
    if (action.kind === "wait" && action.until) {
      return { ...action, until: { ...action.until, name: change(action.until.name) } };
    }
    return action;
  },
  /**
   * An action as the surface performs it: every `{{name}}` of a secret filled in.
   * @param {Action} action - The action, secrets as `{{name}}`.
   * @param {Secrets} secrets - The secret values, each with its name.
   * @returns {Action} The action with the real values.
   */
  filledFor = (action: Action, secrets: Secrets): Action => changed(action, (text) => filled(text, secrets), secrets),
  /**
   * Performs an action with its secrets filled in. A surface's error can quote what it typed,
   * so it is thrown again with the secrets hidden, before any middleware or log sees it.
   * @param {Surface} surface - The surface.
   * @param {Action} action - The action, secrets as `{{name}}`.
   * @param {Secrets} secrets - The secret values, each with its name.
   * @returns {Promise<Performed>} What the surface reported.
   */
  actFilled = async (surface: Surface, action: Action, secrets: Secrets): Promise<Performed> => {
    try {
      return await surface.act(filledFor(action, secrets));
    } catch (error) {
      // oxlint-disable-next-line preserve-caught-error -- The cause would carry the secret this error exists to hide.
      throw new Error(hidden(messageOf(error), secrets));
    }
  },
  /**
   * An action with any secret it types or names swapped for its name.
   * @param {Action} action - The action as performed.
   * @param {Secrets} secrets - The secret values, each with its name.
   * @returns {Action} The action as recorded.
   */
  hiddenAction = (action: Action, secrets: Secrets): Action => changed(action, (text) => hidden(text, secrets), secrets),
  /**
   * The secret values a run holds, each with its name: the named values that aren't empty.
   * @param {readonly string[]} names - The names of the secret values.
   * @param {Record<string, string>} values - Every value, by name.
   * @returns {Secrets} The secrets, longest first, so one inside another leaves no piece showing.
   */
  secretsOf = (names: readonly string[], values: Record<string, string>): Secrets =>
    names
      .flatMap((name): (readonly [string, string])[] => {
        const value = values[name] ?? "";
        if (value === "") {
          return [];
        }
        return [[name, value]];
      })
      .toSorted((left, right) => right[ONE].length - left[ONE].length),
  /**
   * A start URL as the log and the timeline show it: without its query or fragment, where a
   * sign-in link carries its token, and with any secret hidden.
   * @param {string} url - The URL the surface opens.
   * @param {Secrets} secrets - The secret values, each with its name.
   * @returns {string} The URL to show.
   */
  shownUrl = (url: string, secrets: Secrets): string => hidden(url.split(QUERY).at(FIRST) ?? url, secrets);

export { actFilled, filledFor, hidden, hiddenAction, hiddenScreen, offered, openHidden, secretsOf, shownUrl };
export type { Secrets };
