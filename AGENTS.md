# Notes for AI coding agents

This file is for AI coding agents (and the people driving them) working on
FineNotes. Read these before changing code:

1. [CONTRIBUTING.md](CONTRIBUTING.md): how to build, test and open a pull
   request.
2. [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): where things are, and the
   split between pure modules and Obsidian-facing code.
3. [docs/TRAPS.md](docs/TRAPS.md): bugs that were already made and fixed.
   Read the section for the area you touch.
4. [docs/DESIGN.md](docs/DESIGN.md): for anything a user sees.

If a `CLAUDE.md` file exists next to this one, you are in a maintainer's
checkout: its rules come first.

## Rules that are never skipped

- `npm run gates` passes before a pull request. It runs everything CI runs;
  every lint runs with `--max-warnings 0`.
- New logic goes in a pure module (no DOM, no Obsidian, no network) with
  tests, and that module is added to the coverage `include` list in
  `vitest.config.mts`. The capped files in `scripts/checks/file-size.json`
  gain wiring only.
- One change per pull request. A change to behaviour people already have is
  agreed in an issue or discussion first, or opened as a draft that asks.
- The note format is a contract (`contracts/api.md` and the goldens in
  `tests/model/goldens/`). Never write outside FineNotes' own frontmatter
  keys, ink block and `<!--goodobsidian-text-->` section.
- It must work on iPad and Android. Network requests use Obsidian's
  `requestUrl`, never `fetch`. Say in the pull request what you could not
  test on a device.
- Changing a feature changes what hangs off it: its tests, its English
  strings in `src/i18n/`, and one line under `[Unreleased]` in
  `CHANGELOG.md`.
- No new dependency without asking in an issue first. Never copy code from
  projects whose licence is not compatible with the GPL 3.0.
