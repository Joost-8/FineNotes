# Contributing to FineNotes

Thanks for helping. FineNotes is a small project, and bug reports from real
use are what make it better.

## Reporting a bug or an idea

- Open an [issue](https://github.com/Joost-8/FineNotes/issues). The bug-report
  form asks for:
  - your device;
  - the plugin and Obsidian versions;
  - the steps that reproduce the bug.
- **For anything about writing, erasing, scrolling or zooming on an iPad,**
  attach a screen recording. Switch on **Show or hide the input debug overlay**
  from the command palette first, so the recording shows what the plugin saw.
  Many iPad bugs cannot be reproduced any other way.
- **Security problems** go through
  [private vulnerability reporting](https://github.com/Joost-8/FineNotes/security/advisories/new),
  never a public issue. See [SECURITY.md](SECURITY.md).

## Working on the code

Read these first; they save most review rounds:

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): where things are, and the
  pure modules versus the Obsidian-facing code.
- [docs/TRAPS.md](docs/TRAPS.md): bugs that were already made and fixed, by
  area. Read the section for the area you touch.
- [docs/DESIGN.md](docs/DESIGN.md): how the interface decides, for anything a
  user sees.
- [AGENTS.md](AGENTS.md), if you work with an AI coding agent: point it at
  that file.

You need Node 22 (see `.nvmrc`).

```
npm install
npm run dev          # watch-mode build
npm test             # unit tests (vitest)
npm run typecheck    # tsc --noEmit
npm run lint         # eslint, no warnings allowed
npm run lint:review  # Obsidian's plugin-review rules
npm run format:check # prettier
npm run build        # production build
npm run gates        # all that CI runs, in one go
```

Run `npm run gates` before you open a pull request. It prints one line per
step and stops at the first failure, with the end of that step's log.
`npm run gates -- --only lint,test` runs just those steps.

To try your build in a vault:

1. Put the plugin folder's path (`<vault>/.obsidian/plugins/finenotes`) in a
   `.deploy-target` file at the repo root. The file is gitignored.
2. Build: every build is then copied into that folder.
3. Reload Obsidian.

CI runs the same steps as `npm run gates` on every push: the format check,
lint, the review lint, the CSS lint, three merge checks (the coverage list, the
size of the largest files, CSS class names), the language tables, the type
check, the tests and the build. A pull request needs all of them green. It
also needs a line under `## [Unreleased]` in `CHANGELOG.md` when it changes
`src/` or `styles.css` (`npm run check:changelog`). A change users cannot
notice, such as a refactor, gets the `no changelog` label from a maintainer
instead.

## Android

FineNotes is one plugin for every platform: the same `main.js` runs on the
iPad, on Android and on the desktop. There is no separate Android build. What
differs is the browser engine under Obsidian:

- **iPad:** WebKit. Much of the input code works around it:
  - cancelling `touchstart` and `touchmove` for the stylus, so iPadOS's long
    press and Scribble do not take the stroke;
  - reading the keyboard's height from Obsidian's `--keyboard-height`;
  - falling back when `getCoalescedEvents` is missing (before iPadOS 18.2).
- **Android:** Chromium (Android System WebView). Pen pressure, hover, palm
  rejection, the keyboard and the stylus button may all behave differently.

Rules for Android work:

- **Do not break the iPad to fix Android.** Put behaviour that is truly
  Android-only behind `Platform.isAndroidApp`. If the fix is a decision (which
  touches to ignore, what a reading means), put it in a pure module with tests,
  like the rest of `src/input/` and `src/ink/`.
- **Debug on the device.** Unlike the iPad, Android can be inspected live:
  1. Switch on USB debugging in the tablet's developer options.
  2. Connect it by USB.
  3. Open `chrome://inspect` in a desktop Chrome.
  4. Pick Obsidian's page. You get the console, breakpoints and the DOM.
- **Use the plugin's own diagnostics.** **Show or hide the input debug
  overlay** shows what the plugin sees while you write. **Copy shape
  diagnostics** copies the recent strokes as JSON, with the platform and
  whether coalesced and predicted pointer events exist.
- **Try a build on the tablet.** Point `.deploy-target` at the plugin folder
  of a vault that syncs to the tablet, then reload Obsidian there.
- **Say which device and stylus you tested with** in the pull request. A
  Samsung S Pen, a USI pen and a finger are three different inputs.

## House rules

- **Pure logic lives in pure modules.**
  - `src/model/`, `src/ink/` and much of `src/canvas/` use no DOM, no
    Obsidian and no network. That is what keeps them testable.
  - Put new logic there, with tests.
  - Add each new pure module to the coverage `include` list in
    `vitest.config.mts`; otherwise it goes silently untested.
- **Big files gain wiring, not behaviour.** `src/view/ink-surface.ts`,
  `src/view/toolbar.ts`, `src/view/ink-view.ts`, `src/main.ts` and
  `styles.css` are capped in size (`scripts/checks/file-size.json`, checked in
  CI). New behaviour goes in a new module that they call.
- **Changing a feature changes what hangs off it:** its tests, its English
  strings (`src/i18n/`; the other languages are filled from them), and one
  line under `[Unreleased]` in `CHANGELOG.md`.
- **A warning is a failure.** `npm run lint` runs with `--max-warnings 0`.
  `npm run lint:review` enforces Obsidian's review rules, which plain lint does
  not.
- **The note format is a contract.**
  - `contracts/api.md` describes it.
  - The goldens in `tests/model/goldens/` pin its exact bytes.
  - A format change needs a migration, an updated contract and new goldens.
  - Never store a coordinate that depends on the window's size: strokes live
    in page coordinates.
- **Never touch the user's own text.** FineNotes writes only:
  - its frontmatter keys;
  - its `%%goodobsidian` ink block;
  - its `<!--goodobsidian-text-->` section.
- **Mobile is not optional.** Everything must work on the iPad (the plugin's
  `isDesktopOnly` is `false`). Test gestures on a device, or say in the pull
  request that you could not.
- **Buttons carry `clickable-icon`.** Obsidian restyles plain buttons, and on
  the iPad it pads each one by 20 px.
- **Old names are compatibility, not branding.** Keep `goodobsidian` where it
  appears in CSS classes, note markers, the view type and Keychain ids.
- **Only your own code.** FineNotes began as a fork of InkedMark and was
  rewritten so that it inherits none of its code. Do not copy code in from
  InkedMark, or from any project whose licence is not compatible with the
  GPL 3.0.

## Device support and extensions

FineNotes runs on hardware its maintainers do not own: e-ink tablets, Android
pens, firmware with its own tricks. Where a change for such a device goes
decides who keeps it working.

| Your change                                                                   | Where it goes                                |
| ----------------------------------------------------------------------------- | -------------------------------------------- |
| Helps every device (a stall, a wrong result)                                  | The plugin itself, as any fix                |
| One device needs FineNotes to behave differently (still pages, greys)         | A device profile in `src/devices/`           |
| Talks to another app, the network or the firmware; or nobody here can test it | An extension: an Obsidian plugin of your own |

**A device profile** is one small, pure file in `src/devices/` (see `boox.ts`
and `viwoods.ts`): how to recognise the device by its model name, what kind of
screen it has, and any traits where it differs from that screen's defaults
(`profile.ts` lists them). Add it to `index.ts` and give it a test in
`tests/devices/`. The plugin never names a device outside that folder: if your
device needs a behaviour no trait describes, propose the new trait in an issue
first. Put your GitHub login in the profile's `maintainer`: changes to it are
checked with you, since you have the device.

**Rules for every device pull request:**

- It changes nothing unless that device is detected, or the setting it
  belongs to (such as E-ink screen) is on.
- It gives numbers measured on the device, before and after.
- It names the device, its system version and the pen used.
- Nothing reaches outside the plugin (another app, the network), and nothing
  is on by default, that the maintainers cannot test: that is an extension.

**An extension** is an Obsidian plugin of your own that works with FineNotes
through its extension API: it hears the pen, saved strokes and changes to the
view, reads where the pages are on screen, and can add a section to
FineNotes' settings. You publish it and keep it working; FineNotes keeps the
API's promises (`contracts/extension-api.md`), and the README links to
published extensions. Start from `examples/finenotes-extension/`. The API is
read-only and grows from real uses: if yours needs something it does not
offer, open an issue saying what for.

**The plugin's size is budgeted.** `npm run bundle` fails when `main.js`
grows past `scripts/checks/bundle-size.json`. A pull request that needs more
raises the budget itself and says why.

## Who is working on what

New here? Start with an issue labelled
[good first issue](https://github.com/Joost-8/FineNotes/labels/good%20first%20issue)
(small and well understood) or
[help wanted](https://github.com/Joost-8/FineNotes/labels/help%20wanted)
(bigger, but agreed and open to anyone).

An issue with an assignee is being worked on. Before starting on one, check
that nobody is assigned to it, and say so in the issue (or open a draft pull
request) so two people do not build the same thing.

## Pull requests

- Keep each pull request to one change, with tests for the logic.
- Say how you tested it, and on which devices.
- **A change to behaviour people already have** (what a gesture does, what
  moves with what, a default) is agreed first: link the issue or discussion
  where it was, or open the pull request as a draft and ask.
- For anything a user sees, add screenshots in light and dark (see
  [docs/DESIGN.md](docs/DESIGN.md)).
- A change split over several pull requests says so in each ("Part of #N,
  after #M"), so they can be reviewed and merged in order.
- By contributing, you agree that your contribution is licensed under the
  project's licence, the [GNU General Public License v3.0 or later](LICENSE).

Releases are cut by the maintainer, following [RELEASE.md](RELEASE.md).
