# Contract: FineNotes' extension API

Version: 1.0.0 (`API_VERSION` in `src/api/extension-api.ts`)

What another Obsidian plugin may rely on when it uses FineNotes. The types are
`src/api/extension-api.ts`, which an extension copies; this page says what
FineNotes promises about them. `tests/api/extension-host.test.ts` pins the
shapes, and fails when one changes.

## Where it is

`app.plugins.plugins.finenotes.api`, once FineNotes has loaded (an extension
looks for it in `workspace.onLayoutReady`). It is absent while FineNotes is
off; after an `unload` event, the object stays but offers nothing.

## Promises

1. **Read-only.** Every value handed out is a frozen copy. Nothing in the API
   changes a notebook.
2. **Never in the way of the ink.** Events are delivered after the frame
   FineNotes is drawing, never during a stroke. There is no event per pen
   sample. `view-changed` is merged: many changes before a delivery are one
   event.
3. **An extension cannot break FineNotes.** A listener that throws is logged
   once and skipped; a settings section that throws is logged and left empty.
4. **Tidy.** A listener or settings section given an `owner` (any object with
   `register(callback)`, such as the extension's own plugin) goes when the
   owner unloads.
5. **Coordinates are CSS px in the window's client coordinates**, as a
   `PointerEvent`'s `clientX`/`clientY`. Multiply by `devicePixelRatio` for
   device px. `zoom` is CSS px per page px.

## Version 1.0

| Feature           | What it is                                                                      |
| ----------------- | ------------------------------------------------------------------------------- |
| `pen-down`        | `{ notebook }`: a pen or mouse touched a page of the notebook (its path)        |
| `pen-up`          | `{ notebook }`: it lifted, or the press was cancelled                           |
| `stroke-saved`    | `{ notebook, page, rect }`: a stroke was saved and drawn; `rect` covers its ink |
| `view-changed`    | `{ notebook }`: scrolled, zoomed, another tool, pen or notebook (null: none)    |
| `unload`          | `{}`: FineNotes unloads; delivered at once, the last event                      |
| `active-notebook` | `activeNotebook()`: `{ path, pane, pages, zoom, pen, readOnly }` or null        |
| `settings`        | `addSettings({ name, display(el) })`: a group under Settings › General          |

`pages` holds the pages that show in the pane (a board is the whole pane).
`pen` is the pen a press would write with, `{ tool, color, width }`, `width`
in CSS px at the zoom in view; null for another tool, an open text box, or a
notebook that cannot be written in.

## Changing it

- **Adding** (a feature, an event, a field): a minor version. Add the feature
  to `API_FEATURES`, so extensions can check for it with `supports()`.
- **Changing or removing** anything an extension may rely on: a major
  version, announced in the CHANGELOG and to the extensions listed in the
  README, one release ahead.
- **Not without an issue first:** anything that writes to a notebook, events
  per pen sample, or hooks into the toolbar. Each is a larger promise than
  version 1 makes.

## Who changes it

Only the maintainer edits this page and `extension-api.ts`. A contributor who
needs more opens an issue saying what for; the API grows from real uses, not
guesses.
