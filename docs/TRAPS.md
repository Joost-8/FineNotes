# Traps

FineNotes runs inside Obsidian, on iPad (WebKit), on Android (WebView) and on desktop. Each item
below is a bug that was already paid for once. Read the section for the area you are changing before
you start.

`npm run gates` must pass before a change is handed in: it runs every check CI runs. For the layout
of the code read [ARCHITECTURE.md](ARCHITECTURE.md); for what a screen may look like read
[DESIGN.md](DESIGN.md); for how to send a change read [../CONTRIBUTING.md](../CONTRIBUTING.md).

## Obsidian host and CSS

- **Obsidian's own selectors out-rank a single class.** Many are (0,2,0) or (0,1,1), such as
  `button:not(.clickable-icon)` (on iPad `.is-tablet button:not(.clickable-icon)` adds 20 px of
  padding) and `.workspace-leaf-content .view-content`. Match their specificity, put the override
  after every component it affects, and check the computed style in Obsidian itself (desktop with
  the iPad's body classes, or on the device). A class name or a width in a stub proves nothing.
- **Give custom buttons `clickable-icon`.** Without it Obsidian's button padding and background
  apply. A label inside such a button needs `white-space: normal` or a long translation is cut off,
  and a fixed-size mark inside a button needs `flex: none` or it is squeezed.
- **A new class name must not already exist.** Two features once both defined the same name and
  restyled each other. `npm run check:css-classes` (`scripts/checks/css-classes.mjs`) catches it.
- **The file explorer's `onFileOpen` is an event callback, not a method to wrap.** Obsidian
  registers it once, so replacing the property later never intercepts anything; listen on the
  workspace instead (`src/view/explorer-folder-notebooks.ts`). `revealActiveFile` only opens the parents and scrolls, and
  auto-reveal calls it on every sort; `revealInFolder` also takes the focus, so never send the first
  through the second. The rows of a closed folder and those scrolled away are out of the document:
  undo a change to them through `view.fileItems`, not a query. A folder row that should look like a
  file swaps `nav-folder-title` for `nav-file-title` (and `-content` inside); every theme rule for
  file rows then applies natively.
- **Opt out of Obsidian's mobile swipes with `data-ignore-swipe="true"`.** Its one swipe recogniser
  listens on the bubbling path of the workspace, so stopping propagation on the page is not enough.
  `InkSurface` sets `dataset.ignoreSwipe = "true"` on the element that catches the page's gestures;
  do the same for any new surface that takes swipes.
- **A setting row's `visible` is the settings search filter.** The search walks
  `getSettingDefinitions()` in `src/settings.ts` and skips rows that are not visible, so never use
  `visible` to hide a row for layout. Hide it with a class instead.
- **Nothing read inside `getSettingDefinitions()` may outlive the showing it was read for.** The
  call happens once, at plugin load. Read vault state from a row's `render` and guard on
  `containerEl.isConnected`; `setName` and `setDesc` empty the row on the next `update()`.
- **Obsidian's `.view-content` padding beats your `overflow: hidden`.** Use the selector
  `.workspace-leaf-content > .view-content.goodobsidian-view` (see `styles.css`), and place things at
  the bottom of the view by where the page body ends, not by the view's height. The 32 px foot
  clears the floating desktop status bar.
- **Take everything tied to painting from the element's window.** A plugin's globals belong to the
  main window, which is throttled while a popout is in front. Use `winOf`, `docOf` and `isElement`
  from `src/view/host-window.ts`, never `window`, `document` or `instanceof Element`.
- **Implement `onExternalSettingsChange`.** A sync tool rewrites `data.json` behind your back, and
  the next local save would write the old copy over it (`src/main.ts`, `usableSettings` skips an
  empty read).

## iPad and Android input

- **Read `--keyboard-height`, never `visualViewport`.** Obsidian caps the app height itself while
  the iPad keyboard is up and the visual viewport does not shrink. Do not let the zoom floor follow
  the shorter pane (`nextZoomFloor` in `src/canvas/zoom.ts`), and give every text field
  `DialogKeyboard` (`src/view/dialog-keyboard.ts`), not only modals.
- **WebKit turns a held pen into a long press.** A stationary Pencil ends in `pointercancel`, and
  `touch-action: none` does not stop it. Cancel `touchstart` and `touchmove` (non-passive,
  `preventDefault`) for stylus touches on the input overlay. Fingers elsewhere must still
  synthesise the tap that focuses a text box.
- **Act on `pointerup` for any button over the page.** Cancelling the stylus `touchstart` also
  suppresses the synthetic `click`, so a Pencil tap never clicks. Use `pointerup` after a
  `pointerdown` on the same control, and `click` only for keyboard activation (`detail === 0`).
- **A control that acts on `pointerup` must swallow the click that follows.** Android fires it at
  whatever is under the finger by then, which may be a modal backdrop that closes the dialog you
  just opened. Use `swallowGhostClick` (`src/view/ghost-click.ts`).
- **Never remove the element a touch began on while that touch drives a drag.** Android sends the
  moves to the original element. Park it somewhere hidden until the drag ends
  (`src/view/touch-keeper.ts`).
- **Pointer handlers only mark damage and request a frame.** No per-page work mid-pinch, no
  `getBoundingClientRect` per coalesced sample, no work that is only needed after the stroke.
  Defer it until the pen rests (`src/view/quiet-work.ts`) or run it in slices that yield when the
  pen lands (`runSliced` in `src/model/steps.ts`).
- **Confirm a field on Return through `onEnterKey`.** With text selected, iPadOS may report Return
  as composing (keyCode 229) or as a `beforeinput` of `insertLineBreak`, so a bare keydown check
  misses it and the line break replaces the selection (`src/view/enter-key.ts`).
- **A modifier flag on a pointer event is not the keyboard.** WKWebView can miss a Cmd key-up and
  keep reporting the flag, which once turned every Pencil stroke into a lasso. Trust Cmd or Ctrl
  only after a key-down the page heard (`CommandKeyWatch` in `src/input/command-key.ts`).
- **Android's clipboard cannot be trusted with rich writes.** `ClipboardItem` resolves but a later
  paste reads nothing, and pictures arrive as 0-byte files. On `Platform.isAndroidApp` write text
  only, and treat an empty picture as no picture.

## Canvas, tiles and zoom

- **Store page space, never viewport space.** A coordinate that depends on the pane width must not
  reach the file. Transform at render time.
- **Anchor zoom and scroll on a page-local point.** A value derived from the pane width moves the
  content. Remember the page and the page-local point at the pane's middle before `layout()` and put
  it back after (`rowPointAt` in `src/view/ink-surface.ts`). Do not re-fit while the pane changes
  for a reason that is not a new pane, such as the keyboard.
- **Key caches on identity or a quantised value.** Never key on a continuous view parameter such
  as the zoom (`quantiseScale`), and bound every cache. A fingerprint must change under every
  command that changes what is drawn; when every writer replaces the data, key on the array's
  identity.
- **Invalidate what was drawn, not what the document holds.** Previews, arrows derived from shapes
  and flipped crops are drawn without being in the document. Invalidate their area before the frame
  that shows them and again when they stop, and repair a cached picture in part
  (`src/canvas/damage.ts`, tested in `tests/canvas/renderer-lasso.test.ts`).
- **Draw only what the region shows, and never put an unbounded pattern in one path.** Painters get
  the tile's `region`; an endless board is up to 67,200 page px a side. Chrome silently drops a path
  of about 200,000 arcs and everything drawn on that canvas after it, so the tile comes out as plain
  paper (`src/canvas/ruling-grid.ts`, #618).
- **Never put `var(--x)` in a canvas string property.** `ctx.font` and `fillStyle` ignore it
  silently. Resolve it with `getComputedStyle(...).getPropertyValue()` first.

## Notebook data and file format

- **Clamping invents a meaning.** `Math.max(0, t0)` turned an unknown start time into "the very
  start of the page". Clamp only where every value in the range is equally meaningful; otherwise
  reject the input and leave the field absent.
- **Strided arrays: never filter, and bound loops by usable length.** A stroke is a flat
  `[x, y, p, ...]` array, so removing a bad value shifts every later element, and `i += STRIDE` on a
  ragged array writes past the end. Map bad values to `0` or reject the record, and loop to
  `length - (length % STRIDE)`. Assume any array from disk is ragged.
- **An id is a string; never read a number out of one.** In a notebook kept as page files a new id
  is a dot (`<device>.<n>`), so `Number(nextElementId(doc, "t").slice(1))` gave `tNaN` to two
  boxes and one was hidden. Several new ids at once come from `idsAfter`
  (`src/view/id-sequence.ts`).
- **An inverse resolves by object identity.** Ids are unique only per file and indexes are clamped
  on insert, so `invert()` must re-find the object it acted on with `doc.pages.indexOf(this.page)`
  and use the id only as a fallback (`src/model/commands.ts`).
- **Copy by spread when a type gains a field.** Rebuilding a stroke or image from picked fields
  (`x`, `y`, `w`, `color: x.color`) silently drops the new one, which may carry a drawing decision.
  Use `{ ...x }` or `structuredClone`, and grep for picked rebuilds (`duplicateImage`, `pieceOf` in
  `src/ink/stroke-eraser.ts`).
- **Infer page or notebook size with `unmarginedGeometry` and `shapePageFor`.** Never take it from
  a board, a frame or the page in view. A new page, a cover's shape and "add from a PDF or picture"
  all need this; test next to a board (`src/model/page-margin.ts`, `src/model/page-commands.ts`).
- **A loader clamp or floor silently edits every writer under it.** `normalizeTextBox` floors
  `fontSize` at 12 and `w` at 80. Before a UI, command or importer can produce a smaller value,
  check the loader keeps it, and pin the round trip in `tests/model/goldens.test.ts`.
- **Write only inside the `<!--goodobsidian-text-->` block.** User prose around it is copied
  through byte for byte (`writeTextSection`); the property test over random note bodies enforces it.
- **Never `JSON.stringify` an object a view hands over.** It may hold Obsidian's `app` and throw on
  a circular structure, while a test fake of plain data passes. Pick plain fields
  (`src/model/companion-options.ts`), and give test fakes the shape of the real value.
- **A file copied over an open notebook is read empty first.** A copy truncates, then writes. On a
  re-read an empty file is skipped and nothing is saved on top of it (`diskReloads`, `LoadGuard` in
  `src/view/load-guard.ts`). Test file changes by writing the file from outside, not by calling
  `setViewData`.

## PDF

- **Bytes handed to pdf.js are not yours any more.** `getDocument({ data })` may transfer and detach
  the buffer. Never use a buffer after handing it over: read the file again through `readBinary`,
  which returns a fresh buffer each call, instead of copying a large PDF up front.
- **Open every PDF through `openPdf` (`src/view/pdf-password.ts`) or `PdfWorker.open`.** Never call
  a bare `getDocument(...).promise`. Pass `false` for work the user did not start, so background
  reads never ask for a password.
- **Copy the options the host's own caller passes.** `pdfAssets()` in `src/view/pdf-worker.ts`
  carries the cMap, font, wasm and ICC locations; without the cMaps CJK text vanishes. Test a worker
  variant with every option set at once.
- **Automatic work is bounded and crash-marked.** Nothing started on open, in the background or on
  close loops over the vault or loads a whole PDF for metadata. `ReadingGuard`
  (`src/recognition/reading-guard.ts`) marks a crash so the same file is not retried on the next
  launch, and `readCompanionSubject` reads the trailer instead of parsing every object with pdf-lib.
- **Overwrite only a file you can show you wrote.** Use a remembered path or a marker in the file,
  never a match by name; "replace the file of that name" once pointed at the user's source PDF.

## Ink and shapes

- **A live stroke never changes what it already drew.** `src/ink/freehand.ts` is append-only; only
  the last half segment is provisional. The tests assert that each `settled()` is a prefix of the
  next one.
- **Pen-up pressure 0 means "no reading", not zero.** Every path that turns a pointer sample into
  ink goes through `StrokeBuilder`'s missing-reading rule (`src/ink/stroke-builder.ts`: the
  neighbour's pressure, or `typicalPressure`). Grep `FALLBACK_PRESSURE` when you add a path.
- **Tune recognisers on real input.** Fixtures in `tests/ink/fixtures/` (for example
  `real-pencil-ipad-2.json`) carry the device's pen-down hooks, overshoot and whole-pixel steps.
  Synthetic noise is low-frequency, never per-sample white noise.
- **Gate a recogniser on geometric size, never point count.** Clean geometry has few points by
  construction (`MIN_POINTS`, `MIN_SPAN` in `src/ink/shape-recognizer.ts`). Run a recogniser over its
  own output, and treat idempotency as a bound, not equality.
- **A confidence score measures fit to the family, not how far beautification moved the output.**
  Score against the best-fit oriented box and apply axis snapping (`RECT_AXIS_SNAP_DEG`) only to the
  emitted geometry.
- **A threshold that guards an artefact applies only where the artefact occurs.** Ask which trigger
  read the stroke (`RecognizeOptions.held`): a hold fires before any tail exists, so it needs a lower
  floor than a quick stroke (`RETRACE_MIN_PX`).

## Text and languages

- **Anything inside a scaled text field that affects line width is in page units.** Padding scales
  with the page and the frame border is an outline, or the same box wraps at different words at
  different zooms.
- **English strings live in TypeScript (`src/i18n/en/`).** The other languages are JSON files in
  `src/i18n/locales/`; a key a language lacks shows in English, so add new strings in English only.
  `npm run languages:check` lists what each language lacks, and fails on a key English no longer
  has (rename a key everywhere at once).
- **Check a "fits" against the language with the longest words, not English.** Any button or row
  that shows a translated name sets `white-space: normal` itself.
- **Edit a tip in `guide/NN-*.md` only.** `guide/tips.md` and `src/model/finenotes-guide-data.ts`
  are generated by `npm run guide`; run it before the gates and commit all three.

## CI and the directory's review rules

- **Use `requestUrl`, never `fetch`.** `fetch` is blocked on the iPad, so every network call goes
  through `src/recognition/http.ts`.
- **`lint:review` is not part of `lint`.** It applies Obsidian's plugin-review standards to `src`,
  and `lint:css` applies the directory scanner's stylelint rules to `styles.css`. Run
  `npm run gates`, which runs all of them. Every lint has `--max-warnings 0`.
- **Write `requireApiVersion("x")` inline, in the `if` itself.** The review lint only recognises it
  there (`if (requireApiVersion("1.12.3")) { ... }`, as in `src/view/audio-recorder.ts`). Check a
  newer API against `minAppVersion` in `manifest.json` before using it.
- **Goldens are deterministic.** Gzip with `mtime: 0` (`tests/model/goldens/generate.ts`), run a
  generator twice and diff before committing, and record what a canvas draws and where, not the
  calls (`tests/canvas/draw-log.ts`).
- **Gate dev-only code on an esbuild `define`d identifier.** An imported constant is not removed
  from the release bundle. The identifiers are in `esbuild.config.mjs` (`__FINENOTES_*`); grep
  `main.js` for a marker string from the gated code.
- **Keep `main.js` small.** It is read at every start, and the startup cost grows with it.
  Payloads unpack on first read through `scripts/build/pack.mjs`; a module-level
  `const X = IMPORTED` still reads at load.
- **New pure modules go in `vitest.config.mts`'s coverage `include` list.** The
  `check:coverage-include` script fails otherwise. `ink-surface.ts`, `toolbar.ts`, `ink-view.ts`,
  `main.ts` and `styles.css` are size-capped in `scripts/checks/file-size.json`; they gain wiring only, and
  new behaviour goes in a new module.
- **The directory does not list forks and bans "obsidian" in a plugin's id or name.** Read
  Obsidian's developer policies before planning a public release. Copy code in only from projects
  whose licence is compatible with the GPL 3.0, and say where it came from.
