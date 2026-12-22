# Releasing FineNotes

CI (`ci.yml`) gates every push: lint → lint:review → typecheck → test → build.
Releases are automated. A few steps are manual by nature. There is no website
(see below).

Releases go to **`Joost-8/FineNotes`**. Pass `-R Joost-8/FineNotes` to `gh`
release commands, or run `gh repo set-default Joost-8/FineNotes` once per
clone: when a clone has a remote named `upstream`, a bare `gh` command talks to
that repository instead.

## Cut a release (automated)

1. Make sure `main` is green and the working tree is clean.
2. Check for pending dependency advisories. Merge them, or consciously defer
   them, _before_ tagging, so a release never goes out with a known-open alert:
   ```bash
   gh pr list -R Joost-8/FineNotes   # open Dependabot PRs
   npm audit                         # catches advisories Dependabot hasn't filed yet
   ```
3. Add a `## [x.y.z] - YYYY-MM-DD` section to `CHANGELOG.md`. `release.yml`
   uses it as the GitHub Release notes, and falls back to a generic line if the
   section is missing.
4. Before the version bump, so that all of it is in the tagged commit, bring
   what users see up to date with the release:
   - **Animate What's new.** If the release has something to show, add an
     entry for it at the top of `RELEASE_HIGHLIGHTS` in `src/model/tips.ts`
     (at most three pictures), each with its own animated scene in
     `src/model/tip-scenes.ts`. A release of fixes adds none, and Home shows
     no card.
   - **Add to Tips when it fits.** A new gesture, shortcut or control someone
     would not find alone gets a tip in `TIP_SECTIONS` in the same file, with
     its scene and its text in `src/i18n/en/notebooks.ts`. Fixes, and features
     that explain themselves, get none. Check every claim in a tip against
     the code that handles it, never against the changelog.
   - **Something else to say?** Add it to `ANNOUNCEMENTS` in
     `src/model/home-card.ts`: Home shows it once, after What's new is closed.
     It ships with the release. Never fetch one: the directory's policies
     forbid "dynamic ads that are loaded over the internet", and a static one
     must be named in the README.
   - **Thank new sponsors.** With the version about to be tagged:
     ```bash
     npm run sponsors -- --release x.y.z
     ```
     It adds FineNotes' new public GitHub sponsors to `sponsors.json`, marks
     them as thanked in this release and redraws the README's avatars. Home's
     what's-new card then thanks them by name, before everyone earlier; a
     release with no new sponsor thanks nobody. Between releases,
     `npm run sponsors` alone updates the README.
   - **Update the languages.** Every text added or changed since the last
     release, tips included, goes into each table in `src/i18n/locales/`:
     ```bash
     npm run languages:check -- --missing <dir>   # what each language lacks
     ```
     Translate those and run it again; no language should lack a key. The
     plugin fetches its tables at the tag of the version it is running, so a
     translation added after the tag does not reach that version.
   - **See What's new in real Obsidian.** Last, on `main` as it will be
     tagged, play the update in the rig:
     ```bash
     node .claude/tools/lock.mjs take rig
     RIG_PORT=<a port of your own> node scripts/ui-gallery/real-obsidian/whats-new-check.mjs x.y.z
     ```
     It plays the update from the previous release and checks that Home's
     card is on screen at the top level and inside a folder: it says "New in
     x.y.z", every picture is drawn, every new sponsor is thanked, and
     Tips › What's new brings it back. The preflight refuses the release
     without a pass for this commit. (3.0.0's first build showed a card nobody saw:
     Home reopened in a folder, where the card was never drawn.)
5. Bump the version:
   ```bash
   npm version patch   # or minor / major, or an explicit x.y.z
   ```
   This updates `manifest.json` and `versions.json` (via `version-bump.mjs`,
   which records the current `minAppVersion` for the new version). It also tags
   the commit as `x.y.z`, with **no `v` prefix** (enforced by `.npmrc`'s
   `tag-version-prefix=""`). Obsidian requires the tag to match
   `manifest.json`'s version exactly.
6. Push the commit and **that one tag**:
   ```bash
   git push origin main && git push origin x.y.z
   ```
   Never run `git push --tags`: a clone that still holds the pre-1.0 tags
   would push them, and they would carry the old history into this repository
   (see "History" below).
7. `release.yml` builds and creates a GitHub Release:
   - it attaches `main.js`, `manifest.json` and `styles.css`, the three files
     Obsidian downloads;
   - it attests their build provenance;
   - it uses the matching `CHANGELOG.md` section as the notes.

> `minAppVersion` (now 1.13.0) lives in `manifest.json`. Raise it there before
> releasing if you start using a newer Obsidian API.

## A beta to test on the iPad

A beta reaches only whoever installs it by hand in BRAT; Obsidian's updater
never offers it, because it reads `manifest.json` on `main` and a beta never
touches `main`.

1. Branch off `main` (`git switch -c beta`), commit the work there, and run
   the gates.
2. `npm version 1.0.2-beta.1` (the next version, a dash, `beta.N`). The dash is
   what makes `release.yml` publish a **pre-release**, never marked Latest, with
   the `[Unreleased]` section of `CHANGELOG.md` as its notes.
3. `git push origin beta && git push origin 1.0.2-beta.1`: the branch and
   that one tag, never `main`.
4. On the iPad: BRAT → Add beta plugin → `Joost-8/FineNotes` → pick the beta
   version. It replaces the installed FineNotes; notes and settings stay.
5. When it is good: merge `beta` into `main` and cut the real release above
   (`npm version 1.0.2` overwrites the beta's version; its line in
   `versions.json` is harmless). BRAT and the directory both move to it.
   Until then, never push `main` with the beta's `manifest.json`: that would
   update every user.

## Grape bundle: the bridge, then the switch

Grape (models/grape-1.0.bin, 3.5 MB) is downloaded on first use, but
people who already have FineNotes must not have to download it. So it
leaves `main.js` in two releases, from the same code:

1. **The bridge release** (the next one after 2.3.0): `BUNDLE_GRAPE` in
   `esbuild.config.mjs` is on (the default). The plugin still carries
   Grape, and 8 s after the layout is ready it writes the bundled copy to
   `<plugin>/handwriting/grape-1.0.bin`, verified against the pinned
   SHA-256, when no verified file is there. No prompt; vault sync carries
   the file to the user's other devices. `main.js` is about 6.7 MB.
2. **The switch release**: set `BUNDLE_GRAPE` to `false` (one line). Only
   do it once the bridge release has been out for a while (a month, or two
   releases), so most users have opened the bridge build at least once.
   `main.js` drops to about 2 MB. Before tagging, check the bundle:
   `grep -c Rk5IV main.js` must print 0 (Grape's header in base64).

Users who skip the bridge release, and fresh installs, see the download
card once.

**Done 2026-10-22, early:** the bridge was 2.4.0, and the switch came the
next release rather than a month later, because a `main.js` over 5 MB
(2.4.0's was 9.7 MB) cannot sync on Obsidian Sync's Standard plan, which
the directory's review warns about. People who update from 2.3.0 or older
straight to the next release download Grape once. `main.js` is now
about 2.3 MB; `FINENOTES_BUNDLE_GRAPE=1 npm run build` bundles it again.

## A new Grape, released with FineNotes

When a new Grape replaces the one users have, the switch must cost them
nothing they already gave: every user is told once that a more accurate
model is out, and anyone who taught the old Grape their handwriting gets it
back in one tap. Done for Grape 3 (3.1.0); do the same for every next one.

1. **The file.** Take the model that passed Grape's gates (GRAPE-RULES, held-out
   donors) with its CROHME-free training record. Write its public header with
   `research/handwriting-rig/release/rehead.mjs` (name, date, licence); it
   pads the header so the sections start at a multiple of 4 bytes. Then
   `tests/recognition/grape3-model.test.ts` (renamed for the version) must
   load `models/grape-x.y.bin` and read a line: a size and a hash alone once
   passed a file the app could not read.
2. **Publish it first** on Joost-8/Grape as release `vX.Y` with LICENSE and
   NOTICE (donated handwriting credited, never published), and check the
   downloaded file's SHA-256. Update that repository's README and NOTICE.
   A FineNotes release that pins a Grape not yet published downloads nothing.
3. **Pin it** in `src/recognition/hwr/grape-model.ts`: a new `id`
   (`grape-N`), its own `folder`, version, URL, size, SHA-256. A format change
   also bumps `BUNDLE_FORMAT`.
4. **Give it a learned slot**: one line in `LEARNED_SLOTS`
   (`learned-model.ts`: its base id, settings keys, learned folder, version
   number and model file) and its two settings fields in `settings-data.ts`.
   Nothing else: the card's news, the older files it looks for and the
   version in its texts follow the slots.
5. **What carries over, by itself:** the practice sheets, every correction
   and the remembered words (`corrections.json` and `words.txt` live outside
   any Grape's folder). A learned model does not: its weights belong to the
   old Grape. So:
   - The download card says a new handwriting model is here and more
     accurate (`grape-news.ts`), for anyone with an older Grape on the device
     or a model learned from one.
   - For a writer with a learned model it offers **Download and learn my
     handwriting**: it downloads the new Grape and learns from all their
     sheets and corrections at once.
   - Who chose the plain Download gets the "learn again" card as soon as
     the download is done (`offerNewGrape`). Until they learn, it comes back
     at start-up, three times at most (`NEW_GRAPE_ASKS`): a card tapped away,
     or seen first on another device, must not end the offer.
   - The old Grape's model stays on the device as it was, so nothing is lost
     if learning fails.
6. **What's new**: one picture for the new Grape, first in the release's
   highlights (at most 12), saying what it reads better and that you can
   learn again in one tap. A CHANGELOG line with the held-out donor result.
7. **Before the tag**, on the iPad with the vault build: start from a device
   that has the old Grape and a learned model, open a notebook, see the card,
   tap Download and learn, and check the learned model reads with the new
   Grape (Settings › Handwriting).

## Bundle size

`npm run build` logs the size of `main.js` for visibility without enforcing a
hard 5 MB budget cap (bundles over 5 MB are allowed, though Obsidian Sync's
Standard plan does not sync a single file over 5 MB and the directory's review
warns about one).

What keeps it down (`scripts/build/pack.mjs`, since 2026-12-06; 5.8 to
4.8 MB):

- Imported `.txt`/`.md` files, the inlined workers and the generated data
  modules (`DATA_MODULES`) are stored DEFLATEd as base64 and unpack the
  first time something reads them, never when the plugin loads. A new big
  generated module belongs in `DATA_MODULES` (its exports must be plain
  JSON; the build refuses one that is not).
- `read-worker` is built without the English strings
  (`STRINGLESS_WORKERS`): it never shows one, and a lookup there throws, so
  Home reads that notebook on the main thread instead.
- What's new carries the latest `CHANGELOG_RELEASES` (8) releases and links
  the rest.

Over budget? Find what grew with esbuild's metafile (`metafile: true`,
then sum `outputs["main.js"].inputs` by folder) before cutting anything.
Moving something out to a download is a product decision (the design
rulings: nothing is downloaded by itself; it is offered when used), not a
way to make room.

A check that greps `main.js` for a string cannot see inside a packed
payload (a worker, a `.txt`/`.md` import, a data module): grep the output
of `node scripts/build/unpack.mjs main.js` too. The same command is how a
directory reviewer reads the packed code; each payload is named after its
source. If the review asks for the code to be readable in `main.js`, the
workers can be left unpacked (`packedWorkerModule`) for ~160 KB.

## History

FineNotes 1.0.0 (2026-09-26) is the root commit of this repository.

- **Where the older history lives:** everything before it was called
  GoodObsidian and started as a fork of InkedMark. That history is in the
  private `Joost-8/GoodObsidian` repository, and in a local git bundle.
- **Why it starts fresh:** Obsidian's community directory does not list a fork
  of a listed plugin. FineNotes took the route the policy names: it inherits no
  code. Every line InkedMark's author still had was rewritten or removed before
  1.0.0. The method, the keep list of one-way lines and the
  `git blame` result are kept with the private history.
- **Why the name changed:** the directory also bans "obsidian" in a plugin's id
  and name, so GoodObsidian (id `goodobsidian`) became FineNotes (id
  `finenotes`). Settings saved under the old id carry over once.

**Do not change** these old names. They are compatibility facts, not branding,
and changing them would break existing notes, workspaces or keys:

- the CSS classes `goodobsidian-*`;
- the note markers (`%%goodobsidian`, `<!--goodobsidian-text-->`, the
  frontmatter flag);
- the view type `goodobsidian-view`;
- the Keychain ids `goodobsidian-*-api-key`;
- `PREVIOUS_PLUGIN_ID`;
- the `LEGACY_*` names.

## The Community directory

Plugins are submitted at [community.obsidian.md](https://community.obsidian.md),
not by a pull request to `obsidianmd/obsidian-releases`:

1. Sign in with an Obsidian account, and connect GitHub (Profile → GitHub →
   Connect).
2. Go to **Plugins → New plugin**. Enter the repo URL, choose the owner, agree
   to the Developer policies, and submit.
3. The directory reads `manifest.json` at the HEAD of `main`. Installs download
   the three files from the release whose tag equals `version`.
4. An automated review runs. Fix whatever it flags, and release again with a
   higher version.

Once it is listed, announce it:

- in the forum, under [Share & showcase](https://forum.obsidian.md/c/share-showcase/9);
- in Discord's `#updates` channel, which needs the developer role.

## Website

**There is none, deliberately.** `docs/` and `pages.yml` came from the original
project: its marketing site, and a workflow that published it to GitHub Pages.
They were removed so this repo could never serve someone else's site. If a site
is wanted, write a new one.

## Manual steps (not automatable)

- **On-device QA.** Go through the on-device checklist on the iPad before a
  release that changes
  input, rendering, layout or gestures. Check the open issues too:
  `gh issue list -R Joost-8/FineNotes`.
- **Screenshots and social preview.** The README and the directory listing
  show images from the repo; relative paths such as `./assets/notebook.png` are
  rewritten on the listing page. Take them on the iPad. The repo's social
  preview image is set by hand, in Settings → General.
- **BRAT beta.** Testers add `Joost-8/FineNotes` in the BRAT plugin. Nothing
  more is needed than a GitHub release.
