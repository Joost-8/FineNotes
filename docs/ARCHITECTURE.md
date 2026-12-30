# Architecture

How FineNotes is put together, for anyone about to change it. Read this with
[CONTRIBUTING.md](../CONTRIBUTING.md) (how to work), [TRAPS.md](TRAPS.md)
(bugs we already paid for) and [DESIGN.md](DESIGN.md) (how the UI decides).

## The one idea

Every other Obsidian handwriting plugin is an infinite canvas. **FineNotes is
paginated**: real pages of a fixed size, like Goodnotes. Strokes live in page
coordinates, never in screen or window coordinates, so a notebook looks the
same on an iPad, an Android tablet and a desktop.

## Pure parts and Obsidian parts

The code is split so that most decisions can be tested under Node:

- **Pure** modules use no DOM, no Obsidian and no network. All of
  `src/model/` and `src/ink/` are pure, and so are many files elsewhere
  (marked below). New logic goes in a pure module first, with tests, and the
  module is added to the coverage `include` list in `vitest.config.mts` (a
  check fails otherwise).
- **Obsidian-facing** modules (`src/view/`, `src/ui/`, `src/main.ts`) wire the
  pure parts to the screen. They should gain wiring, not logic.

Five files are capped in size by `scripts/checks/file-size.json`:
`src/view/ink-surface.ts`, `src/view/toolbar.ts`, `src/view/ink-view.ts`,
`src/main.ts` and `styles.css`. New behaviour goes in a new module that these
files call; CI fails if a capped file grows past its limit.

## Where things are

- `src/model/` (pure): the notebook. `document.ts` (pages, backdrops,
  rulings, strokes, images), `serialize.ts` (encode, decode, migrations),
  `compress.ts`, `commands.ts` and `page-commands.ts` (every edit is an
  invertible command, which is why undo is free), `history.ts`,
  `notebook.ts` (the `_notebook.md` manifest), `templates.ts`, `library.ts`.
- `src/ink/` (pure): turning pen samples into ink. `freehand.ts` (the ink
  tracer), `stroke-builder.ts`, `shape-recognizer.ts` (hold to snap: geometric
  fitting, gated on confidence), `scribble.ts`, `pen-gestures.ts`.
- `src/input/`: pen, touch and keyboard. `pointer-controller.ts` owns the
  stroke being drawn; `finger-gesture.ts` (pure), `palm-rejection.ts`,
  `pen-rejoin.ts`.
- `src/canvas/`: drawing. `renderer.ts` paints three layers (backdrop, dry
  ink, wet ink); the dry layer copies cached page tiles. `tile-grid.ts`,
  `scroll-physics.ts`, `page-layout.ts` and `backdrop.ts` are pure. The
  surface never scrolls the DOM: it moves the paper with a transform.
- `src/view/`: Obsidian views. `ink-view.ts` (the notebook view),
  `ink-surface.ts` (the paginated surface), `toolbar.ts`, `page-sidebar.ts`,
  `template-picker.ts`, `pdf-backdrop.ts`, `library-view.ts` (Home),
  `note-*.ts` (text notes), `read-worker.ts` (decodes notebooks off the main
  thread), `gif-layer.ts` (plays animated GIFs on small canvases between the
  dry and wet ink; `gif-worker.ts` unpacks their frames).
- `src/recognition/`: handwriting recognition and transcription. Every
  network request goes through `http.ts`, which uses Obsidian's `requestUrl`
  (`fetch` is blocked on the iPad). `hwr/` runs Grape, the on-device
  handwriting recognizer.
- `src/audio/`: recordings and on-device transcription (whisper.cpp built to
  WASM by `scripts/whisper-runtime/`).
- `src/export/`, `src/search/`, `src/import/`.
- `src/i18n/`: English strings in TypeScript; 42 more languages in
  `src/i18n/locales/`, where a missing key falls back to English.
  `npm run languages:check` reports what each language lacks.

## How a stroke flows

pointer event → `page-layout` maps the screen point to page-local
coordinates → `stroke-builder` builds the stroke → an invertible command
changes the document → `renderer` paints the backdrop, then the ink →
`serialize` and `compress` write the notebook file.

## The file format is a contract

[`contracts/api.md`](../contracts/api.md) describes what FineNotes writes, and
the goldens in `tests/model/goldens/` pin its exact bytes. A format change
needs a migration in `serialize.ts`, an updated contract and new goldens.
FineNotes writes only its own frontmatter keys, its ink block and its
`<!--goodobsidian-text-->` section; the user's own text in a note is never
touched.

## Old names that stay

FineNotes was called GoodObsidian until 0.10.0. The old name stays wherever
it is compatibility: CSS classes `goodobsidian-*`, note markers, the view
type `goodobsidian-view`, Keychain ids and some class names. Do not rename
them.

## Commands

`npm run gates` runs everything CI runs and names the step that failed. The
single steps: `npm run build`, `npm test`, `npm run typecheck`,
`npm run lint`, `npm run lint:review`, `npm run lint:css`,
`npm run format:check`; `npm run dev` builds on every save.
