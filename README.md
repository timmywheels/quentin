# Quentin

An agent uses your product the way a new customer would, and Quentin turns what
it did into a narrated film. Quentin works like a compiler, not a camera: the run
is saved as a **Timeline**, and every film, caption file and written guide is
built from that timeline. Change the words, the voice or the look and rebuild in
seconds, without driving the app again.

[![Quentin, filmed by Quentin: a 30-second narrated tour of this repository](docs/quentin-on-quentin.png)](https://cdn.jsdelivr.net/gh/timmywheels/quentin@main/docs/quentin-on-quentin.mp4)

Quentin made this 30-second film of its own repository, with sound. The scenario is
[`example/scenarios/quentin-on-quentin.ts`](example/scenarios/quentin-on-quentin.ts).

## Install

You need Node 24 or later, pnpm, and an `ffmpeg` with libass on your path, for the captions. Homebrew's `ffmpeg` has none: `brew install ffmpeg-full`, then put `$(brew --prefix ffmpeg-full)/bin` first on your path.
Filming a web app needs Playwright and its Chromium; filming an iPhone app needs a booted
iOS simulator and [Maestro](https://maestro.mobile.dev). The `say` voice is macOS only.
Playwright is an optional peer dependency: in your own project, add it yourself
(`pnpm add -D playwright`) if you film a web app. Quentin's types name Node's, so a project
that type-checks its dependencies (`skipLibCheck: false`) needs `@types/node` as well.

In your project:

```bash
pnpm add -D quentin playwright
pnpm exec playwright install chromium
```

To try the example, which films a small customer list app, clone this repository, then:

```bash
pnpm install
pnpm exec playwright install chromium
pnpm quentin film add-customer --config example/quentin.config.ts
open example/.quentin/add-customer/renders/add-customer.mp4
```

[`example/README.md`](example/README.md) walks through it.

## A config

A config names the scenarios to film, where they run, and what to make. This one
films one scripted scenario in a browser, voiced by the Mac's `say`:

```ts
// quentin.config.ts
import { defineConfig, guide, noModel, plain, vtt } from "quentin";
import { browser } from "quentin/browser";
import { ffmpeg } from "quentin/ffmpeg";
import { folder } from "quentin/folder";
import { say } from "quentin/say";

export default defineConfig({
  brand: { name: "Acme" },
  director: noModel(), // Scripted steps need no model; see "Let an agent drive" below.
  preset: plain(),
  renderers: [ffmpeg(), vtt(), guide()],
  scenarios: [
    {
      goal: "Add a new customer, Alex Morgan, and save.",
      id: "add-customer",
      outcome: "Alex Morgan is in the customer list.",
      start: "http://localhost:3000/customers",
      steps: [
        {
          do: { kind: "click", target: { name: "Add customer", role: "button" } },
          say: "To add a customer, click Add customer.",
          why: "open the form for a new customer",
        },
        {
          do: { kind: "type", target: { name: "Name", role: "textbox" }, text: "Alex Morgan" },
          say: "Type their name.",
          why: "enter their name",
        },
        {
          do: { kind: "click", target: { name: "Save", role: "button" } },
          say: "Save, and they're in your list.",
          why: "save the new customer",
        },
      ],
      surface: "browser",
      title: "Add a customer",
    },
  ],
  sinks: { folder: folder("films") },
  surfaces: { browser: () => browser() },
  voice: say(),
});
```

Besides `click` and `type`, a step can `press` a key, `scroll`, `upload` a file, `point` at a
control (the cursor goes there and rests, pressing nothing) or `wait`. A wait with `until`
ends as soon as that control is on screen, for work that takes a while:
`{ kind: "wait", ms: 60_000, until: { name: "Download", role: "button" } }`. The film cuts every
wait, and a `say` on one is said over the screen where the film picks up.

A scripted step can type a value its scenario's `before()` made, by name:
`{ kind: "type", target: { name: "Phone", role: "textbox" }, text: "{{phone}}" }` types the
phone `before()` returned as `{ phone }` this run.

A step's target can name a control by pattern when its name has a count in it or words
a model wrote: `{ name: /^Export \d+ rows$/u, role: "button" }`. The step acts on the
first control of that role whose name matches (`nth` for another), and the timeline
records the name it had on screen.

A target can be inside an iframe, cross-origin ones too (a card form from a payment provider).
Nothing in the step changes: the browser looks in the page first, then in each frame that
shows, a frame inside a frame included, in the order they come in the page. `nth` counts
across all of them in that order. Frames of no size are skipped, and the frames are looked up
again for every step, so a form that swaps its frames as it goes is found. The cursor, the
highlights and the timeline's rects are in the page's own pixels, wherever the control is,
and the director's screen lists a frame's controls after the page's, under `- frame "<address>":`.

A film can show a stand-in where the app must hold something else, such as a customer's
email that has to go to a test inbox: `browser({ standIns: { "priya@example.com": "inbox+priya@mail.example" } })`.
The page's own calls (fetch and XHR to its host, on any port) send the real value to the app
and bring the stand-in back, so the film, the typing and the timeline only show
`priya@example.com`. A third party's calls go through untouched.

The brand's `logo` (a PNG, shown by the phone stage, a window's header and the end card) and `fonts` are file paths,
relative to the config file: `brand: { fonts: ["brand/Inter.ttf"], logo: "brand/logo.png", name: "Acme" }`.
So is `dir`, the folder each scenario's recordings and renders go in (default `.quentin`). A path you give an adapter yourself, such as `folder("films")` or
`browser({ uploads: "fixtures/uploads" })`, is an ordinary Node path, relative to the folder you
run `quentin` from. To tie one to the config instead, write `path.join(import.meta.dirname, "films")`.
A scenario's `id` names its folder, so it is letters, digits, `.`, `_` and `-`.

## Make a film

```bash
pnpm exec quentin film add-customer
```

In a clone of this repository, it's `pnpm quentin`.
`film` records, builds and renders. Each step can also run on its own:

| Command | What it does |
|---------|--------------|
| `quentin film <id>` | Record, build and render a scenario |
| `quentin record <id>` | Drive the app through the scenario and save what happened |
| `quentin build <id>` | Write the script and the film's plan from the saved run |
| `quentin render <id>` | Make the films from the saved plan |
| `quentin replay <id>` | Drive the app again from the saved run, with no model |
| `quentin publish <id>` | Send the latest films to a sink |
| `quentin check <id>` | Check the saved files |
| `quentin list` | List the scenarios in the config |

Options: `--config <file>` (default `quentin.config.ts`), `--format mp4,vtt` for
`film` and `render`, and `--to <sink>` for `publish`.

Everything for a scenario lives in `.quentin/<id>/`: `timeline.json` (the run),
`script.json` (the narration), `composition.json` (the film as data), and
`renders/` (the films). Edit a line in `script.json`, then `quentin build` and
`quentin render` make the film again without opening the app.

## Let an agent drive

A scenario with a `goal` and no `steps` is driven by the `director`. With
`quentin/anthropic`, Claude drives it one action at a time and also writes the
lines nobody wrote:

```ts
import { anthropic } from "quentin/anthropic";
import { writerDirector } from "quentin";

const claude = anthropic({ apiKey: process.env.ANTHROPIC_API_KEY ?? "", model: "claude-sonnet-5-5" });
// In the config: director: writerDirector(claude), writer: claude,
```

To let it upload files, give the browser a folder: `browser({ uploads: "fixtures/uploads" })`.
The director is offered the files in it by name and can pick no other.

List controls it must never press in the scenario's `never`. Once a run is saved,
`quentin replay` drives the app through it again with no model, typing the values
this run's `before()` made where the saved run typed its own.

Name secret values in the scenario's `secrets`, such as a password or a card number:

```ts
{ ..., secrets: ["password"], values: { email: "demo@example.com", password: process.env.DEMO_PASSWORD ?? "" } }
```

Only the app gets a secret. The director, the log, `timeline.json` and the
narration see `{{password}}` instead, and a replay types this run's password. The
footage still shows whatever the app shows. To blur the field, add
`redact({ match: [/\{\{password\}\}/u] })`, which matches what was typed into it.

## How a film is made

```
Scenario ─▶ record: Director ⇄ middleware ⇄ Surface ─▶ Timeline (+ footage, screenshots)
                                                         │
                         build: passes, in the preset's order
                                                         │
                                                   Composition ─▶ renderers ─▶ sinks
```

The presets run these passes, in this order:

| Preset | Canvas | Passes |
|--------|--------|--------|
| `plain()` | 1920×1080, captions in a band below the footage | narrate, voice, cut, cursor, camera, highlight (or ripple), then window and outro when asked |
| `vertical()` | 1080×1920, for social | narrate, voice, cut, cursor, camera, highlight |
| `phoneStage()` | 1920×1080, a phone beside the logo, title and captions | narrate, voice, cut, camera, highlight, stage, backdrop |

`plain()` takes the look of a browser film:

```ts
plain({
  caption: { background: null, color: "#000000", font: "Inter SemiBold", size: 52 },
  clicks: "ripple",
  outro: { lines: ["Try it free.", "example.com"] },
  window: { background: ["#E0E7FF", "#A5B4FC"], host: "app.example.com", logo: true, title: true },
  zoom: 1.25,
});
```

- `window` puts the page in a browser window on a backdrop: a colour, or two for a soft
  diagonal gradient, with the window's rounded corners, a soft shadow and a title bar whose
  address shows the page's host and path (never a query), changing as the page does. `host`
  shows another host than the one recorded, such as the real address of a product filmed
  on this machine. The camera zooms the page inside the window; the bar stays put.
  `logo: true` puts the brand's logo in a header above the window, at its left, and `title`
  the film's title against its right (`true` for the scenario's title, or the words to
  show), in the caption's font. The window moves down to make room; the header stays put
  for the whole film.
- `outro` ends the film with a card: the window fades out to the background, then the
  brand's logo, large and centred, fades in with up to a few `lines` under it in the
  caption's font, held for `ms` (default 3000). Nothing is said over it and no caption is
  added, so the .vtt and the guide are unchanged.
- `clicks` says how a click shows: `"highlight"` (the default) outlines the control from
  when its line starts or the cursor sets off for it, whichever is first, until just after
  the click, one outline at a time; `"ripple"` spreads a thin ring from where the click
  lands as it lands, and fades it, with nothing for points or typing.
- `zoom` is the most the camera zooms in (default 1.6); `false` keeps the whole page in
  view. A lone click never zooms, and where the next zoom is on the same screen the camera
  holds and pans across rather than zooming out and back in.
- `caption` changes the caption style. Name a weight by the font's full name
  (`"Inter SemiBold"`), with that font file in the brand's `fonts`. `background: null`
  takes the dark box away, for type straight on the backdrop.

`phoneStage()` takes the same `caption`, `clicks`, `zoom` and `outro`, plus `background` (the
canvas, a colour or two for a gradient, which the end card shares), `title`, `typingRate`
(how much faster long typing plays, default 2) and `device` (default `true`: the screen sits
in a drawn phone, with a near-black bezel, side buttons and a soft shadow; the recording
stays the screen, status bar and all). It never draws a pointer: a phone is
tapped, so a tap shows where it lands (with `clicks: "ripple"`) and nothing glides between
taps. The title takes the caption's font and colour, and a left-aligned caption sits at its
box's left, halfway down.

`redact` blurs controls whose name or typed text matches a pattern. No preset runs
it; add it after `highlight`:

```ts
import { plain, redact } from "quentin";

const look = plain();
const preset = { ...look, passes: [...look.passes, redact({ match: [/@/u, /\d{3}-\d{4}/u] })] };
```

Two rules keep the timeline rebuildable:

- **Surfaces draw nothing.** The cursor, highlights and zooms are added when the
  film is built, from the rects and points the timeline recorded. Restyling never
  means filming again.
- **One clock.** Every timeline time is milliseconds since the surface started
  recording, so footage and events never need lining up afterwards.

## The formats

Everything rests on four files. Each one is versioned and readable in a PR.

| Format | What it is | Who writes it |
|--------|------------|---------------|
| `Scenario` (`src/formats/scenario.ts`) | the goal, scripted steps, agent segments | you |
| `Timeline` (`src/formats/timeline.ts`) | what happened, on one clock, with where everything was | a run |
| `Script` (`src/formats/script.ts`) | the narration, anchored to actions; lines can be locked | a writer, then you |
| `Composition` (`src/formats/composition.ts`) | the finished film as data: clips, cursor, captions, audio, overlays | passes |

`src/formats/examples/add-customer.ts` is one demo in all of them, and the
type-check proves they fit together. `checkTimeline`, `checkScript` and
`checkComposition` check what the types can't: no gaps between clips, every line
anchored to a real action, events in order.

## What ships

| Entry point | What it is |
|-------------|------------|
| `quentin` | The formats, contracts, `record`, `build`, every built-in pass and preset (so a look can be rebuilt from its parts, with `windowFrame`), the `vtt` and `guide` renderers, `defineConfig` and `quentin()` |
| `quentin/plugin` | What a third-party pass, renderer or sink builds with: which actions a film shows, the clock and geometry conversions, `describeAction`, the look helpers (`film`, `drawing`, `withOverlays`), `encodePng` and `parseColour` for image overlays, `renderName` for where a render goes, `companionsOf` for the files one needs beside it, and `audioMs`, `checkLines` and `eachLineOnce` for a voice |
| `quentin/browser` | A web app in Playwright's Chromium |
| `quentin/phone` | An iPhone app in the iOS simulator |
| `quentin/ffmpeg` | Renders MP4, WebM and GIF; the only video renderer |
| `quentin/anthropic` | Claude as a judge and a writer |
| `quentin/jev` | Jev as a judge |
| `quentin/elevenlabs` | ElevenLabs voices, said in one take |
| `quentin/say` | The Mac's `say`, free and offline, for drafts |
| `quentin/slack` | Publishes to a Slack channel |
| `quentin/folder` | Publishes to a folder |

## Extending it

There are three kinds of extension, all in `src/contracts/plugins.ts` and
`src/contracts/models.ts`:

- **Adapters** do I/O: a `Surface` (browser, phone), a `Voice`, a `Renderer`, a
  `Sink`, and the two model ports: a `Writer` generates text, a `Judge` decides
  and says how sure it is.
- **Passes** are transforms. `Middleware` wraps the live run: a safety policy,
  falling back from one director to another, logging. A `Pass` rebuilds the film
  from the timeline.
- **Presets** are a look: a name and a list of passes. The canvas and text styles are the
  `cut` pass's options.

A **Director** chooses actions. It can be built on a judge, on a writer, or on a
saved timeline (replay).

Every pass has a version, and its output is cached by its inputs' hashes. A
rebuild redoes only what changed, and a line already in the script is never
redrafted.

A pass that draws something new (a callout, an arrow, a spotlight) adds `image` and `text`
overlays to the composition, using `film`, `drawing` and `encodePng` from `quentin/plugin`.
An image stays put on the canvas unless it has `layer: "footage"`, which moves it with the
camera, so it stays on the control it points at. Text is always drawn above images. A build
fails, saying why, when a pass adds an overlay no renderer draws or text in a style it never
defined.

A renderer stores its output under `renderName(id, format)`, where `publish` finds it; a render
stored anywhere else fails. A surface lists the `actions` it can do: a director is never offered
the others, and a scenario with a scripted step outside them is refused before anything runs.

## Working on Quentin

Read [DESIGN.md](DESIGN.md) for what goes where and
[CONTRIBUTING.md](CONTRIBUTING.md) for how the code is written.

```bash
pnpm type-check
pnpm lint
pnpm test         # what CI runs
pnpm test:media   # films for real: Chromium, ffmpeg, say, the iOS simulator
```
