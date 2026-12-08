/**
 * The label in front of a notebook's payload, `v2:` in `v2:<base64>`, and
 * the features it can name.
 *
 * A feature is something an older FineNotes would lose if it opened and saved
 * the notebook: its reader keeps only what it knows and writes the rest away.
 * A notebook that uses one is labelled `v2+<feature>:` (several are joined by
 * `+`, in {@link FORMAT_FEATURES} order). Every reader since 2.0 requires the
 * part after `v` to be a number, so an older build refuses such a payload,
 * and the view's protected load (`view/load-guard.ts`) then holds the note
 * read-only and saves it back unchanged. This reader refuses a feature it
 * does not know in the same way. A notebook without any feature keeps the
 * plain `v2:` label, so older builds still open it.
 *
 * The stored JSON names the features too (`requires`, before `view`), so
 * whoever holds only the JSON (the save worker) labels it the same.
 *
 * Pure: no DOM, no Obsidian.
 */

import { SCHEMA_VERSION } from "../constants";

/**
 * Every feature this build reads, in the order a label lists them.
 * - `sticky`: sticky notes, paper with ink of its own (`model/sticky-notes`).
 * - `connectors`: arrows joining two shapes, routed from them as they are
 *   (`model/connectors`); an older reader would drop them on its next save.
 * - `tilt`: brush strokes that keep the Pencil's tilt (`Stroke.tilt`); an
 *   older build would save them back at the nib's width.
 * - `tape`: cover tapes (`model/cover-tape`), strokes an older build would
 *   read as pen ink and save back as a plain thick line.
 * - `side-space`: a page with a margin keeps its PDF or paper in a frame
 *   (`Backdrop.frame`); an older build would re-fit the PDF to the wider
 *   page, away from the ink written over it, and save it so.
 * - `shape-content`: what a shape holds and how it is drawn since 2.9: the
 *   text typed in it (`TextBoxElement.onShape`), a filled shape without its
 *   line (`Stroke.noLine`), and a connector's own line style; an older build
 *   would drop each on its next save.
 * - `text-turn`: a turned text box (`TextBoxElement.rotation`); an older
 *   build would save it back upright.
 * - `boards`: a board file holding more than one endless board, or a
 *   notebook with a board among its pages (`Page.board`) (discussion #160,
 *   `model/board.ts`); an older build would read them as pages metres long
 *   and drop the board flags on its save.
 * - `pdf-tabs`: PDFs kept beside the notes as tabs, with the ink written on
 *   them (`InkDocument.beside`) or a snippet that remembers its slide (`ImageElement.slide`)
 *   (`model/beside-pdfs`); an older build would drop the tabs and their ink
 *   on its next save.
 * - `device-pages`: the notebook keeps its pages in one file per page per
 *   device (`model/device-pages`, FineNotes#274); the payload is only the
 *   notebook as it was when it moved there. Even a build that knows the
 *   feature never decodes it as the whole notebook: a save from it would put
 *   the old pages back over every page written since. It carries the
 *   notebook's id, `device-pages=<id>`, which names its page folder: the id
 *   lives in the label, not the frontmatter, because two devices moving one
 *   notebook at once make the same edit, and Obsidian Sync's merge applies
 *   an edit both sides made twice. Twice in a label is harmless (the first
 *   id counts); twice in the frontmatter breaks Obsidian's reading of it.
 * - `page-turn`: a rotated page (`Backdrop.turn`, Rotate page); an older
 *   build would draw its PDF or paper unturned under the turned ink, and
 *   save it so.
 * - `sheet-layout`: a page laid out by Arrange (`model/page-arrange`): its
 *   sheet flag (`Backdrop.sheet`, the page's own size is the sheet's), a top
 *   margin (`Backdrop.frame.y` above 0), which 3.0 builds would count as
 *   something else, or a PDF frame scaled away from the PDF's own size. An
 *   older build would take the page's size for the PDF's plus margins and
 *   make a new page that shape. Last, so the labels of notebooks without it
 *   do not change.
 * - `spots`: bookmarked places on a board (`Page.spots`, FineNotes#440,
 *   `model/board-spots`); an older build saving the whole notebook would drop
 *   them. Not named in the per-device layout ({@link LAYOUT_KEEPS}).
 */
export const FORMAT_FEATURES = [
  "sticky",
  "connectors",
  "tilt",
  "tape",
  "side-space",
  "shape-content",
  "text-turn",
  "boards",
  "pdf-tabs",
  "device-pages",
  "page-turn",
  "sheet-layout",
  "spots",
] as const;

export type FormatFeature = (typeof FORMAT_FEATURES)[number];

/**
 * Features the per-device layout (`device-pages`) keeps without naming them
 * in its files' labels: an element list another device's file holds, which an
 * older build of the layout neither writes nor erases, so it never loses one.
 * Naming them would only stop that build reading the notebook at all.
 */
export const LAYOUT_KEEPS: readonly FormatFeature[] = ["spots"];

/** `features` without those the per-device layout keeps on its own ({@link LAYOUT_KEEPS}). */
export function layoutLabelFeatures(features: readonly FormatFeature[]): FormatFeature[] {
  return features.filter((feature) => !LAYOUT_KEEPS.includes(feature));
}

/** A payload label, read. */
export interface PayloadLabel {
  version: number;
  features: FormatFeature[];
  /** The id `device-pages=<id>` names, the first one when it is there twice. */
  pagesId?: string;
}

/** What an id in a label may be made of: it names a folder. */
const PAGES_ID = /^[A-Za-z0-9_-]{1,64}$/;

/** Why a label cannot be read: malformed, or naming a feature this build lacks. */
export type LabelProblem = { kind: "malformed" } | { kind: "unknown-feature"; feature: string };

function isFeature(name: string): name is FormatFeature {
  return (FORMAT_FEATURES as readonly string[]).includes(name);
}

/** Known features, deduplicated, in label order. */
function ordered(features: Iterable<string>): FormatFeature[] {
  const wanted = new Set(features);
  return FORMAT_FEATURES.filter((feature) => wanted.has(feature));
}

/**
 * The label, colon excluded, for a notebook that uses `features`; with
 * `pagesId`, `device-pages` carries it (`device-pages=<id>`).
 */
export function payloadLabel(features: Iterable<string> = [], pagesId?: string): string {
  return [`v${SCHEMA_VERSION}`, ...ordered(features)]
    .map((name) => (name === "device-pages" && pagesId !== undefined ? `${name}=${pagesId}` : name))
    .join("+");
}

/**
 * Read a label (the payload up to its first colon, colon excluded). The
 * version is any number, as it always was: the reader goes by the data's
 * shape. Each feature after it must be one this build reads.
 */
export function readPayloadLabel(label: string): PayloadLabel | LabelProblem {
  if (!label.startsWith("v")) return { kind: "malformed" };
  const whole = Number(label.slice(1));
  if (Number.isFinite(whole)) return { version: whole, features: [] };
  const [first, ...rest] = label.slice(1).split("+");
  // Exactly the test every reader since 2.0 made of the whole label (`v:` reads as 0).
  const version = Number(first);
  if (!Number.isFinite(version)) return { kind: "malformed" };
  const features: FormatFeature[] = [];
  let pagesId: string | undefined;
  for (const name of rest) {
    const eq = name.indexOf("=");
    if (eq >= 0) {
      // Only `device-pages` carries a value; an unsafe id is a label this build cannot read.
      const id = name.slice(eq + 1);
      if (name.slice(0, eq) !== "device-pages" || !PAGES_ID.test(id)) {
        return { kind: "unknown-feature", feature: name };
      }
      pagesId ??= id;
      if (!features.includes("device-pages")) features.push("device-pages");
      continue;
    }
    if (!isFeature(name)) return { kind: "unknown-feature", feature: name };
    if (!features.includes(name)) features.push(name);
  }
  return pagesId === undefined ? { version, features } : { version, features, pagesId };
}

/** Whether {@link readPayloadLabel}'s answer is a problem. */
export function isLabelProblem(read: PayloadLabel | LabelProblem): read is LabelProblem {
  return "kind" in read;
}

/**
 * The features the stored JSON's head names (`requires`), given the head as
 * the encoder hands it out: the document's JSON up to the `[` that opens its
 * pages. Anything unreadable names none.
 */
export function featuresOfHead(head: string): FormatFeature[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(`${head}]}`);
  } catch {
    return [];
  }
  if (typeof parsed !== "object" || parsed === null) return [];
  const requires = (parsed as { requires?: unknown }).requires;
  if (!Array.isArray(requires)) return [];
  return ordered(requires.filter((name): name is string => typeof name === "string"));
}

/**
 * Whether a payload names a feature this build cannot read: a notebook from a
 * newer FineNotes, rather than one cut short by a sync.
 */
export function needsNewerReader(payload: string): boolean {
  const text = payload.trim();
  const colon = text.indexOf(":");
  if (colon < 0) return false;
  const read = readPayloadLabel(text.slice(0, colon));
  return isLabelProblem(read) && read.kind === "unknown-feature";
}
