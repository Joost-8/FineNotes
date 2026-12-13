# Design rules

How FineNotes decides what a surface shows. Every pull request that changes
something a user sees is held to this. When in doubt, open a discussion or a
draft pull request with screenshots before building more.

## Clear first, then minimal

A surface is clear when it shows the least that still tells the user where
they are, what they can do, and why. When clarity and minimalism disagree,
clarity wins.

- **A symbol before a word.** A control is an icon from Obsidian's Lucide set
  (`setIcon`) with its name in `aria-label`, which Obsidian shows as the
  tooltip. Words stay where a symbol would be guessed at: what deletes or
  overwrites, numbers, and names the user gave.
- **One line where the effect is not visible.** A control whose effect the
  user cannot see from the control itself gets one short line: a slider
  whose ends mean something, the choices in a first-use dialog, anything
  blocked or failing. Say why; never fail silently. One line, not a
  paragraph or a tour.
- **State is a mark, not a sentence.** Selected, on, busy, unsaved: an accent
  fill, a dot, a check, a ring. No status line repeating what the mark shows.
- **One pattern, everywhere.** A symbol means one thing in every surface. A
  gesture or layout people already know (Obsidian's, Goodnotes') beats a new
  one. Reuse an existing control before adding one.
- **Opinionated defaults get an off switch.** A default that hides or removes
  something comes with a way back. A setting with one right answer is not a
  setting, but only when nobody has a reason to want the other answer.
- **Too hidden is a bug too.** Rarely used choices go behind the ⋯ menu or
  into settings, but if people report something as missing, it needs a
  visible way in.
- **Do not remove what others rely on.** Do not strip an existing line, label
  or control to make a surface smaller unless the change is about removing
  it.

## Settings

- The sections are a list, each with its current state; the chosen section
  shows as Obsidian's grouped cards.
- A row is a drawing (or an icon tile), a name, one line of at most 70
  characters (`SETTINGS_LINE_MAX` in `src/settings-data.ts`, pinned by
  `tests/settings/settings-tab.test.ts`) and its control. A setting whose
  effect you can see has a small drawing without words, so it works in every
  language.
- Two switches that answer one question are one control. A warning is a
  one-line callout shown only while it is true.
- A tool's own options live in that tool's popover, not in Obsidian's
  settings. A notebook's own options live in its ⋯ panel as a check mark.

## Behaviour

- **Goodnotes is the default** wherever FineNotes copies a Goodnotes feature.
  Show (a recording, a link) how Goodnotes does it in the pull request.
- **A behaviour people already have changes only after it is agreed.** Link
  the issue or discussion where it was agreed, or open the pull request as a
  draft and ask.
- **Nothing that costs money is on by default** (API calls). Nothing is
  downloaded by itself: a file a feature needs is offered when the feature
  is used.
- **Mobile is not optional.** Everything works with a pen and a hand resting
  on the glass, on iPad and Android, not only with a mouse.

## Words

- Text a user reads has no technical wording: no internal names, no
  mechanism, no file formats unless the user picks one.
- Name things by what the user sees ("Joined pages", "New board").
- Every English string is in `src/i18n/`; the other 42 languages are filled
  from it. Check that a button still fits in the language with the longest
  words.

## Look

- Icons are Obsidian's Lucide set only; no icon pack of our own.
- Use Obsidian's CSS variables, so themes and light and dark mode work.
  Custom buttons carry `clickable-icon`.
- In the pull request, show screenshots in light and dark, and say how many
  controls and visible words the change added or removed.
