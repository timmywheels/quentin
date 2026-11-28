# Quentin's design

Quentin is a compiler, not a camera. A run through the product is saved as a
**Timeline**; every film, caption file and written guide is built from it. Change
the words, the voice or the look and rebuild without driving the app again.

```
Scenario ─▶ record: Director ⇄ middleware ⇄ Surface ─▶ Timeline (+ footage, screenshots)
                                                         │
                     build: passes (narrate → voice → cut → cursor → camera → highlight | ripple → redact → stage | window → outro)
                                                         │
                                                   Composition ─▶ renderers ─▶ sinks
```

## Ground rules

1. **The core knows no vendor.** `src/formats`, `src/contracts`, `src/core`,
   `src/passes`, `src/presets` import no browser, model SDK or CLI tool. Only
   `src/adapters/*` and `src/renderers/ffmpeg.ts` touch the outside world, and the
   core never imports them. `src/index.ts` exports the core, `src/plugin.ts`
   (`quentin/plugin`) the helpers a third-party plugin needs, and each adapter and
   renderer is its own entry point (`quentin/browser`, `quentin/ffmpeg`, ...).
2. **Surfaces draw nothing.** No cursor, caption or highlight in the app. The
   timeline records rects, pointers and screenshots; passes and renderers draw.
3. **One clock per file.** Timeline times are ms since the surface started
   recording. Composition `at` times are the film's clock; `from`/`to`/`hold` are
   the footage's. Convert only through `#core/clock`. Convert positions (viewport
   pixels to canvas pixels) only through `#core/geometry`.
4. **Deterministic builds.** A pass's output depends only on its input build and
   context. No `Date.now()`, no randomness. Times that matter (`recordedAt`) are
   passed in. Hashed and saved JSON sorts its keys by code unit (`#core/hash`), never
   by locale, so every machine writes the same bytes.
5. **Nothing silent.** A failed step is recorded (`ok: false`, `error`); a run
   that doesn't reach its outcome still writes its timeline, with
   `result.reached: false` and a note saying why.
6. **Saved files outlive releases.** Each format carries a `version`, and a reader
   refuses any other. A new optional field never bumps it (`Screen.focused` came
   that way). A change old files can't meet bumps it, and for the timeline and the
   script ships a migration in the same release: a timeline takes the app and often
   a model to record again, and a script holds lines people locked. A composition
   and the pass cache are rebuilt from those two, so they are never migrated.

## The formats: `src/formats`

`timeline.ts`, `script.ts`, `composition.ts`, `scenario.ts`, with
`validate.ts` checking what the types can't, `events.ts` picking actions out of a
timeline (`isAction`, `isShown`, `actionsOf`, `shownActions`: the one rule for what a
film shows) and naming what each does (`actionFingerprint`: kind and target, never typed
text, which a script line's `for` records), and `examples/add-customer.ts` showing one demo in all of them. Read those
files before anything else.

## Shared core: `src/core`

The helpers every module uses. A third-party plugin reaches the events rule, the clock,
the geometry and `describeAction` through `quentin/plugin` (`src/plugin.ts`), since `#`
imports are private to the package.

| Module | Exports |
|--------|---------|
| `#core/hash` | `hashBytes(content)`, `hashJson(value)`, `stableJson(value)` |
| `#core/store` | `folderStore(root): Store` |
| `#core/clock` | `outputTime(video, source): Ms \| null`, `nearestOutputTime(video, source): Ms`, `firstShownFrom(video, source): Ms` (the earliest film moment showing that footage or later, a hold included), `sourceTime(video, output): Ms \| null` |
| `#core/geometry` | `fit(viewport, box): Rect`, `placement(viewport, frame): Placement`, `toCanvasPoint`, `toCanvasRect`, `centre(rect)` |
| `#core/png` | `encodePng({ format: "grey" \| "rgba", width, height, pixels }): Promise<Uint8Array>` |
| `#core/paint` | `distanceTo(box, left, top)`, `coverage(distance)`, `over(under, colour, amount)`, `mix(from, to, share)`, `paint(size, shade)`, `roundedMask(size, { corners, radius })`: antialiased shapes as signed distances, for the PNGs passes and renderers draw |
| `#core/colour` | `parseColour(hex): Rgba` |
| `#core/exec` | `run(binary, args, options?): Promise<string>`, `runBytes`, `runPrinted`: a tool with no shell, failing with its name and stderr's last line |
| `#core/errors` | `messageOf(error)`, `firstLine(error)` |
| `#core/secrets` | `secretsOf(names, values)`, `hidden(text, secrets)`, `hiddenAction`, `hiddenScreen`, `filledFor(action, secrets)`, `offered(values, secrets)`, `shownUrl(url, secrets)`, `actFilled`, `openHidden` |
| `#core/files` | `isMissing(error)`, `readText(file): Promise<string \| null>` |
| `#core/json` | `isRecord(value)`, `fieldsOf(value)` |
| `#core/temp.fixture` | `tempDir()`, `tempStore()`, `inTempFolder(run)`: test folders removed after |

## The modules

Each module below lists the exports others rely on. Change one of these signatures
only with every caller, and keep anything else a module needs inside its own files.

### Run: `src/core/record.ts`, `src/core/directors.ts`, `src/core/middleware.ts`

```ts
interface RecordOptions {
  director: Director;        // drives goal steps
  judge?: Judge;             // checks the outcome once the run ends
  log: (message: string) => void;
  middleware?: Middleware[]; // applied in order, outermost first
  recordedAt: string;        // ISO time, passed in
  scenario: Scenario;
  secrets?: string[];        // more secret value names, on top of scenario.secrets
  store: Store;
  surface: Surface;
}
const record: (options: RecordOptions) => Promise<Timeline>;
```

- `scenario.before()` runs first; what it makes is merged over `scenario.values`
  and handed to `scenario.start` when that is a function. The timeline keeps those
  values (`values`, without secrets or empty ones) and the scenario's `title`.
- Secrets: `scenario.secrets` names values (from `values` or `before()`) that are
  secret, such as a password or a card number. Only the surface ever gets the real
  value. Everywhere else it is `{{name}}`: in `turn.values` (so a director types
  `{{name}}`), in every screen read (text, control names, focus, `where`), in every
  action handed to middleware, in errors from the surface, in the log and in the
  timeline (typed text, target names, `why`, `say`, errors and notes). The value is
  filled back in after every middleware, just before `surface.act`. So `trace`, the
  writer, the judge and the narration never see it. A replay types the value its
  own run has for that name. The timeline's `values` leaves secrets out. The secrets
  helpers live in `#core/secrets`.
- The surface opens the whole start URL. The log, the `open` event and any error
  from `surface.open` show it without its query or fragment, where a sign-in link
  carries its token. Screens keep only a path in `where`.
- Opens the surface and waits for the first screen to settle (an `open` event, whose
  `ready` is when it settled), then runs `scenario.steps` in order, or one goal step
  built from `scenario.goal` and `scenario.outcome` when there are none.
- A scripted step is performed as written (`by: { kind: "script" }`, its `say`
  copied onto the action). Its target may name a control by pattern (`Matching`: a role
  and a `RegExp`, for a name with a count in it or words a model wrote); it acts on the
  `nth` matching control of the screen read just before, and the timeline records that
  control's own name (`matchedAction` in `#core/actions`). A goal step asks the director, turn by turn, until it
  says `done` or `stuck`, at most 50 actions, and stops a director that picks the
  same action three times running.
- Once open, it reads `surface.uploads()` (the files an upload may choose, by name in
  the surface's uploads folder; none when the surface has no `uploads`) and offers
  them on every turn as `turn.uploads`. The uploads folder has one home: the surface
  (`browser({ uploads })`), which also refuses any file outside it.
- Every turn reads the screen first (`surface.read(store)`), stores it in
  `timeline.screens` under a new id (`s1`, `s2`, ...), and that id becomes the
  action's `before`.
- Decisions go through each middleware's `decide`; actions through each `act`,
  then the surface. A never-listed control (`scenario.never`) is always refused,
  whatever middleware is configured: named, under a point, or pressed with Enter or
  Space while it has focus (`screen.focused`). An action that throws is recorded with
  `ok: false` and the first line of the error. A director's goes on, since the director
  sees the failure and can try another way; a scripted step's gets the run stuck (a note:
  `Stopped: the scripted step to <why> failed. Couldn't ...`), skipping the steps after it
  and the judge, since those steps were written for the screen it should have led to.
- With a judge, once the steps end, reads the screen and asks whether it shows
  `scenario.outcome`; the answer is `result.check`, and `reached` is false when
  the judge says no with probability ≥ 0.8.
- Always, even after an error: `surface.stop(store)` (the footage) and
  `scenario.after()`. A stuck run returns its timeline with `reached: false` and a
  note event giving the reason; only infrastructure errors throw.

```ts
const judgeDirector: (judge: Judge, options?: { doneAt?: number }) => Director;
const writerDirector: (writer: Writer) => Director;
const replayDirector: (timeline: Timeline, options?: { judge?: Judge }) => Director;

const fallback: (backup: Director, options?: { below?: number }) => Middleware;
const retry: (options?: { times?: number }) => Middleware;
const trace: (log: (message: string) => void) => Middleware;
```

- `judgeDirector` turns the screen's controls into one choice question (click or
  type into each; scroll when the surface can), asks whether the outcome is
  already on screen (done at `doneAt`, default 0.8), and which of `turn.values`
  to type. It records its judgment on the decision.
- `writerDirector` gives the writer tools (`click`, `type`, `press`, `upload`,
  `scroll`, `wait`, `done`, `stuck`; only those the surface can do) and a short system prompt: act like a
  careful person using the app for the first time, one action at a time, using
  only controls on screen by role and exact name, never shortcutting through URLs.
  `upload` is offered only when `turn.uploads` has files, and its `file` is an enum of
  them: the writer picks a file, never writes a path.
- `replayDirector` plays a saved timeline's actions back in order
  (`by: { kind: "replay" }`), swapping each of the saved run's `values` for the one of
  the same name in `turn.values`, in typed text and in target names. Before each, it checks the target is on screen (by
  role and name, or with the judge when given); when it isn't, it says `stuck`
  with the reason, which is the signal the app changed and the scenario needs
  driving again.
- `fallback` hands the turn to `backup` when the first director is stuck, when a
  decision's judgment probability is below `below` (default 0.5), or when the
  decision repeats the last two actions. When the backup is stuck too, the first
  director's stuck decision stands.

### Build: `src/core/build.ts`, `src/core/project.ts`, `src/passes/narrate.ts`, `src/passes/voice.ts`

```ts
interface Cache {
  get: (key: string) => Promise<Build | null>;
  set: (key: string, build: Build) => Promise<void>;
}
const folderCache: (root: string) => Cache;
interface BuildOptions { cache?: Cache; context: PassContext; passes: Pass[]; script?: Script; timeline: Timeline }
const build: (options: BuildOptions) => Promise<Build>;
```

- Runs the passes in order. Each pass's cache key is the hash of its name, its
  version and settings, the build it receives, and the parts of the context it
  declares in `uses` (audience, `brand.name`, `brand.logo`, `brand.fonts`, and the
  writer, judge and voice ids; every part when it declares none). So a new voice
  re-runs voice and what follows, never narrate. A hit skips the pass, unless a
  file the cached build points at (a voice clip, an image, a mask) is gone from
  the store: then the pass runs again.

```ts
interface Project {
  readonly root: string;           // <dir>/<id>
  readonly store: Store;           // assets live under it
  readComposition: () => Promise<Composition | null>;
  readScript: () => Promise<Script | null>;
  readTimeline: () => Promise<Timeline | null>;
  writeComposition: (composition: Composition) => Promise<AssetRef>;
  writeScript: (script: Script) => Promise<AssetRef>;
  writeTimeline: (timeline: Timeline) => Promise<AssetRef>;
}
const openProject: (dir: string, id: string) => Project;
```

Layout: `<dir>/<id>/timeline.json`, `script.json`, `composition.json`,
`screens/`, `footage.*`, `voice/`, `renders/`, `brand/`. JSON is written with two-space
indentation and a trailing newline, so it diffs well in a PR.

```ts
const narrate: (options?: { language?: string }) => Pass;
const voice: () => Pass;
```

- `narrate` writes `build.script`. Lines the scenario's author wrote (`say` on an
  action, locked) and every line of the saved `build.script` whose action is
  still in the timeline (locked or not) are kept word for word; the scenario's
  line wins its action. With `context.writer`, while the script has no `open` or
  no `close` line, it drafts the anchors that have no line: one continuous
  voiceover cut into lines, each anchored on the action it talks about, plus an
  `open` and a `close` line; spoken, plain words, about the viewer not the system,
  only what the steps show happened, no em-dashes or exclamation marks; shaped by
  `context.audience`. Every line on an action carries `for`, that action's
  `actionFingerprint`; a saved line whose `for` no longer matches its action (ids are
  positions, so a new recording can put another step there) is left out, with a log
  line. Recording again drops such locked lines from `script.json` by the same rule. A drafted line on a taken step moves to the next free one,
  never an earlier one. A script with both ends is a finished draft, so a rebuild
  never asks the writer again; delete `script.json` to redraft. Without a writer,
  only the lines already written.
- `voice` gives every line without audio from `context.voice` (or with audio
  from another voice, of other words, or whose clip is gone from the store) a
  clip, saying all of them in one take. No voice: no-op.

### Cut: `src/passes/cut.ts`

```ts
interface CutOptions {
  align?: "centre" | "top";          // where the footage sits in a taller frame; default centred
  canvas: Canvas;
  frame?: Rect;                      // where the footage sits; default: fit to the canvas
  styles: Record<string, TextStyle>; // must include "caption"
  typingRate?: number;               // speed-up for long typing; default 2
}
const cut: (options: CutOptions) => Pass;
```

Creates `build.composition` from the timeline and script:
- Keeps, from the footage, a short lead-in before the first action, each action
  that worked (from just before it starts to when the screen settled), and a
  short tail after the last. Drops the director's thinking time between actions,
  failed actions, waits, and setup before the first action. The lead-in never starts
  before the open event's `ready`, so the film never opens on a page still loading.
- Typing longer than about a second plays at `typingRate`.
- Places each script line on the film (via `#core/clock`) as a caption (style
  "caption") and, when voiced, an audio clip, both starting where the line starts.
  A line on an action leads it, the way a person narrates a demo: it is said over
  the screen before the action, and the action starts 300ms (`LAND`) before the
  line ends. The line starts a breath after the line before it, never before the
  action ahead of its own has played out, and otherwise early enough to land its
  action. When the footage before the action is too short for that, the picture
  holds (a `HoldClip`) on a frame from just before the action (never from cut
  footage), placed at that frame's own moment so the footage plays on from it
  and nothing shows early. The cursor glides in and the outline shows during the
  line, and the action plays just after the hold. A line shorter than `LAND`
  starts with its action. A second line on the same action follows it and never
  holds the picture. The only holds after an action are at the end: the closing
  line (due just after the last action settles) waits on the result's frame for
  the line before it, and the last frame holds until the last line and a breath
  are done. The opening line starts with the film.
- One chapter per line anchored to an action, titled by that action's `why`.
- `footage` placed in `frame`; `cursor` and `overlays` start empty; `source`
  carries the timeline's and script's `hashJson` (`SourceHash`: a hash of the value,
  not of the file's bytes). The result passes `checkComposition`.

### Look: `src/passes/{cursor,camera,highlight,ripple,redact,stage,browser-window,outro}.ts`, `src/presets/*.ts`

```ts
const cursor: () => Pass;
const camera: (options?: { zoom?: number }) => Pass;
const highlight: () => Pass;
const ripple: () => Pass;
const redact: (options?: { match?: RegExp[]; judge?: boolean }) => Pass;
const stage: (options?: { title?: string }) => Pass;
const browserWindow: (options?: { background?: string | [string, string]; host?: string; logo?: boolean; title?: boolean | string }) => Pass;
const outro: (options?: { background?: string | [string, string]; lines?: string[]; ms?: number }) => Pass;

const plain: (options?: {
  canvas?: Canvas; caption?: CaptionLook; clicks?: "highlight" | "ripple";
  outro?: { lines?: string[]; ms?: number }; window?: WindowOptions; zoom?: number | false;
}) => Preset; // 1920×1080
const phoneStage: (options?: PhoneStageOptions) => Preset;    // phone screen beside logo, title and captions; no pointer
const vertical: () => Preset;                                // 1080×1920 for social
```

- `cursor` keys the pointer gliding to each action's `pointer`, arriving just
  before the action, pressed during a click. An action's moment is when the film
  plays it, after any hold before it, so the glide happens while its line is said.
- `camera` zooms in where the work happens: consecutive actions on one screen
  whose controls sit close together get a camera rect around them, padded,
  shaped like the footage frame and inside it, eased in and out; never zoom past
  `zoom` (default 1.6×). It moves in as the hold before the group's first action
  starts, when there is one, so the view is in place while the line is said.
  "One screen" means the same screen reading, or the same address read again after
  typing or an upload; a click or key press ends it, since it can open a dialog
  without changing the address. Only the footage layer zooms (footage, cursor,
  highlights, ripples, redactions, and images with `layer: "footage"`); captions, text, other
  images and the canvas stay put, so a caption never lands on the control being used. A camera that keeps moving tires the
  viewer: a lone click or point gets none, and when the next camera is on the same screen,
  with nothing in between happening outside this one's view and no scroll, this camera holds
  until the next starts, so the renderer pans straight across instead of zooming out and in.
  The renderer eases each move over 900ms (smoothstep, no overshoot).
- `highlight` puts one steady outline on each control clicked or pointed at: on from when
  that action's line starts or the cursor sets off for it (800ms before the click), whichever
  is first, but never before the film shows the action ahead of it settled
  (`firstShownFrom`); off 150ms after the click (a point's: after the cursor has rested).
  Consecutive actions on the same control share one outline; one shorter than 300ms is left
  out. The next never starts before this one's click, so at most one fades out as the next
  fades in. The renderer fades each in over 200ms and out over 150ms (each at most a third),
  with no grow or pulse.
- `ripple` marks each click with a thin ring spreading from where the cursor presses, as it
  presses: overlay kind `ripple`, its `rect` the ring at its widest (48px radius on 1080p),
  for 450ms. Points and typing get none. The renderer spreads it from 15% of its size with
  an ease-out while it fades from half strength to nothing, in the "ripple" style's colour
  (a dark neutral by default).
- `redact` blurs controls whose name or typed text matches `match` (and, with
  `judge: true` and `context.judge`, ones the judge says show personal data), for
  as long as they are on screen: from the start of the action that brings their
  screen until the action that changes it has settled, so both screens' blurs are
  up while one turns into the other. Only controls are covered: text outside them
  (a heading, a list row) has no rect, so a matched typed value seen there is
  logged, not blurred.
- `backdrop` paints the canvas behind footage that has no window (the phone stage's
  `background`): one PNG `backdrop` the canvas's size, drawn as the window's is. With
  `device: true` it draws a phone around the footage too (`#passes/phone-device`): a 16px
  near-black bezel on 1080p following the screen's rounded corners, a titanium rail with a
  lighter edge, slim side buttons (action and volume left, side button right) and two soft
  shadows tinted by the background. It is all under the footage, so the screen stays the real
  recording, status bar included, and taps and ripples land where they did; it fails, saying
  so, when the frame would leave the canvas.
- `browserWindow` (the `plain` preset's `window` option, run last) frames browser footage
  as a window: one PNG `backdrop` the canvas's size under the footage (the background colour
  or diagonal gradient, two soft shadows tinted by the background, a title bar with three
  buttons and an address pill) and a mask rounding the footage's bottom corners (`#core/paint`).
  The address is a text overlay (style "address", Inter at 15px on 1080p unless the
  composition has one): host and path, never a query, switching to a new page's address
  when the film first shows the action that went there settled; `host` replaces the recorded
  host, and a long address is shortened in the middle. The preset fits the footage with
  `windowFrame(area, canvas)`, which keeps margins and the bar's height free; the pass fails,
  saying so, when the footage leaves no room for the bar. Only the footage layer zooms, so
  the bar stays still while the page inside zooms, and the cursor and highlights stay on it.
  With `logo` or `title` a header sits above the window (60px on 1080p, room for a logo on a padded plate; 22px above the bar;
  `windowFrame(area, canvas, true)` keeps room for it): the brand's logo at its left, its
  full height, sized from the PNG's header (`#passes/logo`), and the title in the "title"
  style against its right, clear of the logo (the preset sets it in the caption's font).
  Both are overlays for the film's whole length, so they stay put while the page zooms.
- `outro` (the `plain` preset's `outro` option, run after the window) holds the last frame
  for `ms` more (default 3000) under an end card: a full-canvas image of the background
  fades in over 600ms, then the brand's logo (112px tall on 1080p, centred) and the
  `lines` under it (style "outro") fade in over 400ms. Overlays that reached the film's end
  run on through the fade, text fading out with it, since text is drawn over images. It
  adds no caption and no sound: the .vtt and guide are unchanged and the sound ends.
- `stage` puts the brand around a phone: logo (a PNG, sized from its header, 80px tall on
  1080p, 36px above the title) and title overlays (the `title` option, else the timeline's `title`, else its goal), a rounded mask for the screen (via `#core/png`).
- Presets are a name and the passes in order (the canvas and styles are the cut pass's options): narrate, voice, cut,
  cursor, camera, highlight, then stage and backdrop (with the phone, unless `device: false`)
  for the phone stage, or window for `plain({ window })`
  and outro for `plain({ outro })`. `plain({ clicks: "ripple" })` swaps highlight for ripple;
  `zoom` sets the camera's most zoom, `false` leaves the camera out (`#presets/marks`).
  `plain({ caption })` changes the caption style (`background: null` takes its box away); a
  weight is named by the font's full name, which libass matches (`"Inter SemiBold"`).

### Render: `src/renderers/{ffmpeg,vtt,guide}.ts`

```ts
const ffmpeg: (options?: { binary?: string; crf?: number }) => Renderer; // "mp4", "webm", "gif"
const vtt: () => Renderer;                                               // "vtt"
const guide: () => Renderer;                                             // "md"
```

- `ffmpeg` renders every part of a composition: clips (trimmed, sped up, held),
  the footage placed (and masked) on the canvas background and the composition's `backdrop`,
  the camera (an eased crop and scale), the cursor (a generated sprite following the keys,
  smaller while pressed), highlights (a rounded outline drawn per highlight, looped and faded
  per frame: `#renderers/highlights`), ripples (a ring per ripple, looped, faded and scaled per
  frame: `#renderers/ripples`), redactions (a blur of that rect), images (scaled with lanczos;
  one with a `fade` is looped and faded), text (aligned by its style's `align`, faded by `fade`),
  captions in their styles, and the audio mixed at its times. Writes
  `renders/<id>.<format>` through the store. The ffmpeg arguments come from a pure
  function (`ffmpegArgs` in `src/renderers/args.ts`), so they are tested without ffmpeg.
- `vtt` writes the captions as WebVTT. `guide` writes a step-by-step Markdown
  guide, headed by the timeline's `title` (else its goal): each narrated line with the screenshot of the screen its action started
  on, blurred where the film blurs that screen just before the action starts (from
  that moment the next screen's blurs are up too).

### Adapters: `src/adapters/*.ts`

```ts
const browser: (options?: { headless?: boolean; viewport?: Size; standIns?: Record<string, string>; storageState?: string; uploads?: string }) => Surface; // Playwright
const phone: (options: { app: string; device?: string; maestro?: string }) => Surface;               // iOS simulator
const anthropic: (options: { apiKey: string; model: string }) => Judge & Writer;
const jev: (options: { apiKey: string; model?: string }) => Judge;
const elevenlabs: (options: { apiKey: string; settings?: VoiceSettings; voice: string }) => Voice;
const say: (options?: { voice?: string }) => Voice;            // macOS `say`, free and offline
const slack: (options: { channel: string; token: string }) => Sink;
const folder: (dir: string) => Sink;
```

A voice's `id` names everything that changes how it sounds, since the voice pass re-says a
line whose clip another id made: `elevenlabs` sends `settings` (stability, similarity boost,
style, speaker boost, speed) as ElevenLabs' `voice_settings` and adds them to its id
(`elevenlabs:<voice>?speed=1.1&stability=0.5`); with none, the id is the voice alone.

Both surfaces do every action. `point` finds a control and reports where it is, pressing
nothing (the browser's mouse glides there, so hover states show); the cursor pass draws the
pointer resting on it. `wait` with `until` ends as soon as that control is on screen and fails,
naming it, when it isn't there within `ms`: the way to sit out work that outlasts settling,
such as building an export. Like every wait, the cut drops it from the film.

The browser's `standIns` (`{ shown: real }`, in `browser-stand-ins.ts`) let a film show a
plausible value where the app must hold another, such as a customer's email that has to
reach a test inbox. The page's fetch and XHR calls carry the real value to the app and the
stand-in back, so the page, the typing, the screenshots and the timeline only ever hold the
stand-in. Only calls to the page's own host (any port: an app and its API) are rewritten;
third parties, streams and non-text answers go through untouched, and a call that can't be
rewritten goes on as it was.

`browser` reports the focused control (`screen.focused`, read from the focused
element's aria snapshot); `phone` reports `null`, since Maestro's view hierarchy
doesn't say which element has focus.

An entry point exports only its adapter and options. A helper its test needs (`spread`,
`cutPoints`, `voiceNames`) sits in a sibling module (`anthropic-spread.ts`,
`elevenlabs-cut.ts`, `say-voices.ts`) that the test imports by `#` path.

### Use: `src/core/config.ts`, `src/core/quentin.ts`, `src/cli/main.ts`, `example/`

```ts
interface QuentinConfig {
  audience?: "external" | "internal";
  brand: BrandFiles;                   // { name; logo?: string; fonts?: string[] }: files by path
  director: Director;
  dir?: string;                        // where projects live; default ".quentin"
  formats?: string[];                  // default ["mp4", "vtt", "md"]
  judge?: Judge;
  middleware?: Middleware[];
  preset: Preset;
  renderers: Renderer[];
  scenarios: Scenario[];
  sinks?: Record<string, Sink>;
  surfaces: Record<string, () => Surface>;
  voice?: Voice;
  writer?: Writer;
}
const defineConfig: (config: QuentinConfig) => QuentinConfig;
const quentin: (config: QuentinConfig, options?: { log?: (message: string) => void }) => {
  build: (id: string) => Promise<Build>;          // from the saved timeline: no app needed
  check: (id: string) => Promise<string[]>;
  film: (id: string) => Promise<Output[]>;         // record, build, render
  publish: (id: string, sink: string) => Promise<{ url: string }>;
  record: (id: string) => Promise<Timeline>;
  render: (id: string, formats?: string[]) => Promise<Output[]>;
  replay: (id: string) => Promise<Timeline>;       // drive again from the saved timeline, no model
};
```

- `brand.logo` (a PNG) and `brand.fonts` are file paths. The CLI resolves them, like
  `dir`, from the config file's folder; `quentin()` reads them as given. Every build
  copies them into the project's store (`brand/<file>`, `brand/fonts/<n>-<file>`), and
  the passes get a `Brand` of `AssetRef`s to those copies. A file that isn't there fails
  the build, naming it.
- `build` removes the renders made before it (`renders/<id>.*`), so `publish` only
  ever sends formats rendered from the latest build.
- `checkConfig` refuses a scenario id that isn't a plain folder name (letters, digits,
  `.`, `_` and `-`, starting with a letter or digit), since the id names its project
  folder: `"../x"` would write outside `dir`.

The CLI is `quentin <film|record|build|render|replay|publish|check|list> [id]`
with `--config` (default `quentin.config.ts`), `--format` and `--to`. `example/`
holds a small app to film (static files, no build step), its config and
scenarios, and is what `test:media` films.
