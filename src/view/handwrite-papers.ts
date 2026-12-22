/**
 * Choosing the paper of a Handwrite here block (discussion #572): the
 * notebooks' template picker with My templates first, opened from the block's
 * Paper button and, before a block is made, by "Handwrite here (choose
 * paper…)". What is chosen is remembered for the next block.
 */

import type GoodObsidianPlugin from "../main";
import {
  type Backdrop,
  DEFAULT_PAGE_GEOMETRY,
  type PageGeometry,
  type SyntheticBackdrop,
} from "../model/document";
import { type BlockPaper, isCopyNamed, parseBlockTemplate } from "../model/handwrite-paper";
import { renderPageThumbnail } from "../canvas/renderer";
import { templateFolderFor } from "../model/vault-folders";
import { VaultBackdropRenderer } from "./backdrop-renderer";
import { thumbnailRasterScale } from "./page-sidebar";
import { VaultPaperLibrary } from "./paper-library-host";
import { PdfBackdropCache } from "./pdf-backdrop";
import { acquirePdfWorker, releasePdfWorker } from "./pdf-worker";
import { paperCopyName } from "./paper-copy";
import { TemplatePickerModal, type TemplatePickerOptions } from "./template-picker";

const TRANSPARENT: SyntheticBackdrop = { kind: "blank", paperColor: "transparent" };

/** The paper chosen last: a new block's. A template since deleted gives way to the plain paper before it. */
export function lastBlockPaper(plugin: GoodObsidianPlugin): BlockPaper {
  const template = parseBlockTemplate(plugin.settings.inlineLastTemplate);
  if (template && plugin.app.vault.getFileByPath(template.path)) {
    return { kind: "template", template };
  }
  return { kind: "plain", backdrop: plugin.settings.inlineLastBackdrop ?? TRANSPARENT };
}

/** The next block starts on `paper`. */
export function rememberBlockPaper(plugin: GoodObsidianPlugin, paper: BlockPaper): void {
  if (paper.kind === "template") plugin.settings.inlineLastTemplate = { ...paper.template };
  else {
    plugin.settings.inlineLastTemplate = null;
    plugin.settings.inlineLastBackdrop = structuredClone(paper.backdrop);
  }
  void plugin.saveSettings();
}

/** A PDF cache in the shared worker, for a block's page or a picker's previews, until {@link destroy}. */
export class BlockPdfs {
  readonly cache: PdfBackdropCache;
  private alive = true;

  constructor(plugin: GoodObsidianPlugin) {
    this.cache = new PdfBackdropCache(plugin.app);
    void acquirePdfWorker().then((worker) => {
      if (worker && this.alive) this.cache.setWorker(worker);
    });
  }

  destroy(): void {
    if (!this.alive) return;
    this.alive = false;
    this.cache.destroy();
    releasePdfWorker();
  }
}

/**
 * Open the picker, `current` chosen: a block's backdrop, or the paper a new
 * block would take. `onDone` hears the choice, or null when it was cancelled
 * or a block's template was left as it is.
 */
export function openBlockPaperPicker(
  plugin: GoodObsidianPlugin,
  mode: "add" | "change",
  current: Backdrop | BlockPaper,
  onDone: (paper: BlockPaper | null) => void,
): void {
  const pdfs = new BlockPdfs(plugin);
  const painter = new VaultBackdropRenderer(pdfs.cache);
  painter.setDeviceScale(thumbnailRasterScale(window.devicePixelRatio || 1));
  const paint = (
    canvas: HTMLCanvasElement,
    backdrop: Backdrop,
    geometry: PageGeometry,
    cssWidth: number,
  ): void => {
    const lists = { strokes: [], images: [], textBoxes: [] };
    const page = { id: "paper", kind: "ink" as const, geometry, backdrop, ...lists };
    renderPageThumbnail(canvas, page, painter, cssWidth, window.devicePixelRatio || 1, {
      usePressure: false,
      highlighterAlpha: plugin.settings.highlighterAlpha,
    });
  };
  let initial: SyntheticBackdrop = TRANSPARENT;
  let initialPaper: TemplatePickerOptions["initialPaper"];
  if (current.kind === "plain") initial = current.backdrop;
  else if (current.kind === "template") {
    const { path, page } = current.template;
    initialPaper = {
      is: (entry) => entry.path === path && entry.page === page,
      keep: () => onDone(current),
    };
  } else if (current.kind !== "pdf") initial = current;
  else {
    initialPaper = {
      is: (entry) => isCopyNamed(current, paperCopyName(entry.path), entry.page),
      keep: () => onDone(null),
    };
  }

  const picker = new TemplatePickerModal(plugin.app, {
    mode,
    initial,
    geometry: DEFAULT_PAGE_GEOMETRY,
    allowTransparent: true,
    hideSizeControls: true,
    papers: new VaultPaperLibrary(
      plugin.app,
      () => templateFolderFor(plugin.settings),
      paint,
      () => plugin.openTemplateGallery(),
      (path) => void plugin.openShareTemplate(path),
    ),
    ...(initialPaper ? { initialPaper } : {}),
    onApply: ({ backdrop }) => onDone({ kind: "plain", backdrop }),
    onApplyPaper: ({ path, page, width, height }) =>
      onDone({ kind: "template", template: { path, page, width, height } }),
    onCancel: () => onDone(null),
    onClosed: () => pdfs.destroy(),
  });
  pdfs.cache.onReady = (path) => picker.paperReady(path);
  picker.open();
}
