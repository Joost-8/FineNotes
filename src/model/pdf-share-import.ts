/**
 * When a PDF is shared straight into Obsidian (the iOS/iPadOS share sheet's
 * "Import into vault", or any app that hands the vault a file) it lands as a
 * plain PDF. FineNotes then offers to turn it into a notebook in a folder the
 * person picks: the rules for which PDFs get that offer live here.
 *
 * A PDF is offered only when it was opened a moment after it appeared, which a
 * file that merely arrives (a sync, a restore, a download into the vault) is
 * not: nothing opens those. PURE: no DOM, no Obsidian.
 */

import { INBOX_FOLDER } from "./inbox";
import { inkFileSuffix, stripInkSuffix } from "./ink-suffix";
import { normalizeFolder } from "./new-notebook";

/** How long after the PDF appeared opening it still counts as "just shared". */
export const SHARED_PDF_FRESH_MS = 60_000;

/** Wait this long before asking: Obsidian opens the file while it is still being written. */
export const SHARED_PDF_DEBOUNCE_MS = 550;

/** An ink file of the same name made this recently means FineNotes imported the PDF itself. */
const NOTEBOOK_SAME_TIME_MS = 15_000;
const NOTEBOOK_JUST_MADE_MS = 10_000;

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
  if (/^\.[\\/]/.test(attachmentFolder.trim())) {
    return path.startsWith(`${folder}/`) || path.includes(`/${folder}/`);
  }
  return path.startsWith(`${folder}/`);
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

/** Whether a PDF that was just opened should get the "which folder?" offer. */
export function shouldOfferSharedPdf(facts: SharedPdfFacts): boolean {
  if (!facts.enabled || facts.handled) return false;
  if (!isCandidateSharedPdfPath(facts.path, facts.attachmentFolder, facts.configDir)) return false;
  if (!isFreshSharedPdf(facts.ctime, facts.mtime, facts.now)) return false;
  const name = facts.path.slice(facts.path.lastIndexOf("/") + 1).replace(/\.pdf$/i, "");
  return !hasRecentMatchingNotebook(name, facts.mtime, facts.notebooks, facts.now);
}
