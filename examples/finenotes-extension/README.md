# A FineNotes extension

An extension is an Obsidian plugin of your own that works with FineNotes
through its extension API. You publish it and keep it working; FineNotes
keeps the API's promises (`contracts/extension-api.md`).

This folder is the smallest one: it counts the strokes written this session
and shows the count in FineNotes' settings. FineNotes' own checks compile it
against the API, so it always matches the version it sits beside.

## Start your own

1. Make an Obsidian plugin as usual (Obsidian's sample plugin is a good start).
2. Copy `src/api/extension-api.ts` from FineNotes into it, and import it as
   `./extension-api` in place of the path `main.ts` uses here.
3. Copy `fineNotes()` and `connect()` from `main.ts`: look for the API once
   Obsidian's layout is ready, and connect again on `API_READY_EVENT`, which
   FineNotes triggers whenever it is ready anew (after an update).
4. Check `api.supports(feature)` for each feature you use.
5. Pass your plugin as the `owner` of every listener and settings section, so
   they go when your plugin unloads.

## What the API offers (version 1)

- `on("pen-down" | "pen-up", …)`: the pen touched a page or left it.
- `on("stroke-saved", …)`: a stroke was saved and drawn; its page, and where
  it is on screen.
- `on("view-changed", …)`: scrolled, zoomed, another tool, pen or notebook.
  Read `activeNotebook()` again.
- `on("unload", …)`: FineNotes is unloading.
- `activeNotebook()`: the notebook in front: its pane and pages on screen, the
  zoom, the pen a press would write with, whether it can be written in.
- `addSettings({ name, display })`: a section in FineNotes' settings.

Everything is read-only, positions are CSS px in the window's client
coordinates (as a `PointerEvent`'s `clientX`), and events arrive after the
frame is drawn, sometimes while the pen is still writing: keep listeners
short. If you
need something the API does not have, open an issue on FineNotes first.

Tell us when yours is published, and FineNotes' README will link to it.
