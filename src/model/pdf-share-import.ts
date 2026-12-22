/**
 * When a PDF is shared straight into Obsidian (the iOS/iPadOS share sheet's
 * "Import into vault", or any app that hands the vault a file) it lands as a
 * plain PDF. FineNotes then offers to turn it into a notebook in a folder the
 * person picks: the rules for which PDFs get that offer live here.
 *
 * An open is the strongest signal. Mobile can also import without opening.
 * Obsidian doesn't identify the source of a creation, so a single fresh PDF
 * synced in the foreground can look like an import. PURE: no DOM, no Obsidian.
 */

import { INBOX_FOLDER } from "./inbox";
import { inkFileSuffix, stripInkSuffix } from "./ink-suffix";
import { normalizeFolder } from "./new-notebook";

/** How long after the PDF appeared it still counts as "just shared". */
export const SHARED_PDF_FRESH_MS = 60_000;

/** Wait this long before asking: Obsidian opens the file while it is still being written. */
export const SHARED_PDF_DEBOUNCE_MS = 550;

/** An ink file of the same name made this recently means FineNotes imported the PDF itself. */
const NOTEBOOK_SAME_TIME_MS = 15_000;
const NOTEBOOK_JUST_MADE_MS = 10_000;

/** The PDFs FineNotes itself saved this session: a scan or a PDF put on a page was not shared. */
const ownPdfs = new Set<string>();

/** Say so before `path` is written: the vault tells of a new file while it still is. */
export function noteOwnPdf(path: string): void {
  if (/\.pdf$/i.test(path)) ownPdfs.add(path);
}

export function isOwnPdf(path: string): boolean {
  return ownPdfs.has(path);
}

export interface NotebookTiming {
  name: string;
  mtime: number;
}

export interface SharedPdfFacts {
  /** The setting is on and this device is one the prompt is for. */
  enabled: boolean;
  path: string;
  /** Obsidian's folder for new attachments; empty for the vault root. */
  attachmentFolder: string;
  /** Obsidian's configuration folder (`Vault#configDir`): it is not always `.obsidian`. */
  configDir: string;
  ctime: number;
  mtime: number;
  now: number;
  /** Already asked about, or already imported, in this session. */
  handled: boolean;
  /** Every notebook in the vault, by file name. */
  notebooks: readonly NotebookTiming[];
}

/** Whether `path` lies in a folder that never gets the offer: Obsidian's config, FineNotes' inbox. */
export function isExcludedSharedPdfPath(path: string, configDir: string): boolean {
  const lower = normalizeFolder(path).toLowerCase();
  const config = normalizeFolder(configDir).toLowerCase();
  const inbox = INBOX_FOLDER.toLowerCase();
  const inside = (folder: string): boolean =>
    folder !== "" && (lower === folder || lower.startsWith(`${folder}/`));
  return inside(config) || inside(inbox);
}

/** Direct destinations to check at startup, without walking the vault. */
export function sharedPdfFolders(attachmentFolder: string, activePath: string): string[] {
  const folder = normalizeFolder(attachmentFolder);
  if (!folder) return [""];
  const folders = ["", folder];
  const slash = activePath.lastIndexOf("/");
  if (isRelativeFolder(attachmentFolder) && slash > 0) {
    folders.push(`${activePath.slice(0, slash)}/${folder}`);
  }
  return folders;
}

function isRelativeFolder(folder: string): boolean {
  return /^\.[\\/]/.test(folder.trim());
}

/**
 * Whether `path` is a PDF at the vault's root or inside the attachment folder:
 * the two places a PDF handed to the vault is written.
 */
export function isCandidateSharedPdfPath(
  path: string,
  attachmentFolder: string,
  configDir: string,
): boolean {
  if (!/\.pdf$/i.test(path) || isExcludedSharedPdfPath(path, configDir)) return false;
  if (!path.includes("/")) return true;
  const folder = normalizeFolder(attachmentFolder);
  if (folder === "") return false;
  return (
    path.startsWith(`${folder}/`) ||
    (isRelativeFolder(attachmentFolder) && path.includes(`/${folder}/`))
  );
}

/** Whether the PDF appeared (was created or last written) within {@link SHARED_PDF_FRESH_MS}. */
export function isFreshSharedPdf(ctime: number, mtime: number, now: number): boolean {
  const newest = Math.max(ctime, mtime);
  return newest > 0 && now - newest <= SHARED_PDF_FRESH_MS;
}

/** Whether a notebook named like the PDF was made just now: FineNotes imported it already. */
export function hasRecentMatchingNotebook(
  pdfBasename: string,
  pdfMtime: number,
  notebooks: readonly NotebookTiming[],
  now: number,
): boolean {
  const target = pdfBasename.trim().toLowerCase();
  if (!target) return false;
  return notebooks.some((notebook) => {
    if (!inkFileSuffix(notebook.name)) return false;
    if (stripInkSuffix(notebook.name).trim().toLowerCase() !== target) return false;
    return (
      Math.abs(notebook.mtime - pdfMtime) < NOTEBOOK_SAME_TIME_MS ||
      (notebook.mtime > 0 && now - notebook.mtime < NOTEBOOK_JUST_MADE_MS)
    );
  });
}

/** A queue delay ages the notebook check, but must not age the share itself. */
export function shouldOfferSharedPdf(facts: SharedPdfFacts, seenAt = facts.now): boolean {
  if (!facts.enabled || facts.handled) return false;
  if (!isCandidateSharedPdfPath(facts.path, facts.attachmentFolder, facts.configDir)) return false;
  if (!isFreshSharedPdf(facts.ctime, facts.mtime, seenAt)) return false;
  const name = facts.path.slice(facts.path.lastIndexOf("/") + 1).replace(/\.pdf$/i, "");
  return !hasRecentMatchingNotebook(name, facts.mtime, facts.notebooks, facts.now);
}
