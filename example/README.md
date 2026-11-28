# The example

A small customer list app (`app/`), and the config and scenarios that film it. It is
what Quentin's own media tests film, and the quickest way to see what Quentin makes.

You need macOS (the narration uses the Mac's `say`), Node 24 or later, pnpm, and
`ffmpeg` on your path (`brew install ffmpeg`).

## Make a film in four commands

From the repository root:

```bash
pnpm install
pnpm exec playwright install chromium
pnpm quentin film add-customer --config example/quentin.config.ts
open example/.quentin/add-customer/renders/add-customer.mp4
```

Quentin serves the app, opens it in Chromium, adds a customer as the scenario says,
and writes three files to `example/.quentin/add-customer/renders/`:

- `add-customer.mp4`: the film, narrated and captioned
- `add-customer.vtt`: the captions on their own
- `add-customer.md`: a written guide, one screenshot per step

## What is in here

| File | What it is |
|------|------------|
| `quentin.config.ts` | The browser, the voice, the preset, what to render, and where to publish |
| `scenarios/add-customer.ts` | Every step written down, with the line said as it happens |
| `scenarios/add-customer-agent.ts` | The same task as a goal: the agent finds its own way |
| `serve.ts` | Serves `app/` on a free port for each run |
| `quentin-on-quentin.config.ts` | The README's film: Quentin's own GitHub repository, in a browser window |
| `scenarios/quentin-on-quentin.ts` | Its steps, from the front page to `add-customer.ts` |

## The README's film

Quentin films its own repository on GitHub, so this one needs nothing served:

```bash
pnpm quentin film quentin-on-quentin --config example/quentin-on-quentin.config.ts
```

With `ELEVENLABS_API_KEY` set, Eric, a stock ElevenLabs voice, says the lines. Without
the key, the Mac's `say` reads them.

## Change the words, not the run

The run is saved in `example/.quentin/add-customer/timeline.json`, and the narration
in `script.json` beside it. Edit a line in `script.json`, set `"locked": true` on it,
and make the film again without opening the app:

```bash
pnpm quentin build add-customer --config example/quentin.config.ts
pnpm quentin render add-customer --config example/quentin.config.ts
```

A line you lock stays word for word, unless the scenario itself gives that step a line.

## Let the agent drive

`add-customer-agent` has a goal and no steps, so it needs a model. Set your
Anthropic key and film it:

```bash
ANTHROPIC_API_KEY=... pnpm quentin film add-customer-agent --config example/quentin.config.ts
```

Claude works through the app one action at a time, using only what is on screen. It
is never allowed to press "Delete all customers". With the key set, Claude also writes
an opening and closing line, and lines for any steps the scenario didn't give one.

Once a run is saved, `replay` drives the app through it again with no model at all:

```bash
pnpm quentin replay add-customer-agent --config example/quentin.config.ts
```

## Every command

```bash
pnpm quentin --help
```
