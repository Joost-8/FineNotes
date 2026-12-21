/**
 * A notebook's own copy of a template from My templates, beside its other
 * files: one copy however many pages use it (`existingCopy`).
 */

import type { App, TFile } from "obsidian";
import type { Page } from "../model/document";
import { PAPER_COPY_PREFIX, existingCopy, paperName } from "../model/paper-library";
import { saveImageAttachment } from "./image-import";

/** The vault path of `source`'s copy for the notebook at `notePath`, made when `pages` show none yet. */
export async function copyPaperFor(
  app: App,
  source: TFile,
  pages: readonly Pick<Page, "backdrop">[],
  notePath: string,
  folder: string | undefined,
): Promise<string> {
  const name = paperName(source.path);
  const shown = [
    ...new Set(pages.flatMap((p) => (p.backdrop.kind === "pdf" ? [p.backdrop.path] : []))),
  ].map((path) => ({ path, size: app.vault.getFileByPath(path)?.stat.size ?? -1 }));
  const kept = existingCopy(shown, name, source.stat.size);
  if (kept !== null) return kept;
  const bytes = await app.vault.readBinary(source);
  const file = await saveImageAttachment(
    app,
    { bytes, mime: "application/pdf", ext: "pdf", width: 0, height: 0 },
    `${PAPER_COPY_PREFIX}${name}`,
    notePath,
    folder,
  );
  return file.path;
}
