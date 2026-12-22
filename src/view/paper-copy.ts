/**
 * A notebook's own copy of a template from My templates, beside its other
 * files: one copy however many pages use it (`existingCopy`).
 */

import type { App, TFile } from "obsidian";
import type { Page } from "../model/document";
import { PAPER_COPY_PREFIX, existingCopy, paperName } from "../model/paper-library";
import { attachmentBaseName } from "../canvas/image-raster";
import { saveImageAttachment } from "./image-import";

/** The name, without ".pdf", that a notebook's copy of the template at `path` is saved under. */
export function paperCopyName(path: string): string {
  // With its ".pdf": the name is cut at its last dot ("Planner v1.2" lost its ".2").
  return attachmentBaseName(`${PAPER_COPY_PREFIX}${paperName(path)}.pdf`, new Date());
}

/** The vault path of `source`'s copy for the notebook at `notePath`, made when `pages` show none yet. */
export async function copyPaperFor(
  app: App,
  source: TFile,
  pages: readonly Pick<Page, "backdrop">[],
  notePath: string,
  folder: string | undefined,
): Promise<string> {
  const name = paperCopyName(source.path);
  const shown = [
    ...new Set(pages.flatMap((p) => (p.backdrop.kind === "pdf" ? [p.backdrop.path] : []))),
  ].map((path) => ({ path, size: app.vault.getFileByPath(path)?.stat.size ?? -1 }));
  const kept = existingCopy(shown, name.slice(PAPER_COPY_PREFIX.length), source.stat.size);
  if (kept !== null) return kept;
  const bytes = await app.vault.readBinary(source);
  const file = await saveImageAttachment(
    app,
    { bytes, mime: "application/pdf", ext: "pdf", width: 0, height: 0 },
    `${name}.pdf`,
    notePath,
    folder,
  );
  return file.path;
}
