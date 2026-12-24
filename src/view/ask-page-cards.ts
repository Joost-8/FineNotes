/**
 * The pages an answer rests on, as cards under it: a picture of the page,
 * cut around the spot meant, which a tap opens there. For the open notebook
 * and for any other the answer names (`recognition/ask-page-links.ts`).
 */

import { type App, Notice, type TFile, type WorkspaceLeaf } from "obsidian";
import { DARK_PAPER, LIGHT_PAPER } from "../canvas/backdrop";
import { VIEW_TYPE_INK } from "../constants";
import { t } from "../i18n/translate";
import type GoodObsidianPlugin from "../main";
import type { InkDocument, Page } from "../model/document";
import { nearbyTarget, relinkDocument } from "../model/moved-files";
import { stripInkSuffix } from "../model/new-notebook";
import type { PageLink } from "../recognition/ask-page-links";
import { type Area, NO_LOOK, ToldWords, findSpot, listObjects } from "../recognition/ask-sight";
import { VaultImageCache } from "./image-cache";
import { readClosedNotebook } from "./notebook-transaction";
import { PdfBackdropCache } from "./pdf-backdrop";
import { type PdfExportSources, paintPagePreview } from "./pdf-export";

/** A card's picture, CSS px. */
export const CARD_WIDTH = 148;
export const CARD_HEIGHT = 88;
/** A notebook read for one card serves the others, this long, ms. */
const KEEP_MS = 10_000;

export interface PageCards {
  /** What a card says under its picture. */
  name(link: PageLink): string;
  /** Paint the page around the spot; false when there is no such page. */
  paint(link: PageLink, canvas: HTMLCanvasElement): Promise<boolean>;
  open(link: PageLink): void;
}

/** The part of a page of `width` by `height` a card shows: round `spot`, or the page's top. */
export function cardCrop(
  page: { width: number; height: number },
  spot: Area | null,
): { x: number; y: number; width: number; height: number } {
  const ratio = CARD_HEIGHT / CARD_WIDTH;
  const wide = spot ? Math.max((spot[2] - spot[0]) * 1.5, page.width * 0.45) : page.width;
  const width = Math.min(wide, page.width, page.height / ratio);
  const height = width * ratio;
  if (!spot) return { x: 0, y: 0, width, height };
  const within = (at: number, size: number, all: number): number =>
    Math.max(0, Math.min(at - size / 2, all - size));
  return {
    x: within((spot[0] + spot[2]) / 2, width, page.width),
    // A spot taller than the card shows from its top.
    y: within(Math.min((spot[1] + spot[3]) / 2, spot[1] + height / 2), height, page.height),
    width,
    height,
  };
}

/** The notebook whose chat this is; none on Home. */
export interface OpenNotebook {
  path: () => string;
  /** Page `n`, from 1. */
  page: (n: number) => Page | undefined;
  sources: () => PdfExportSources;
  find: (page: Page, spot: string) => Promise<Area | null>;
  show: (n: number, search?: string) => void;
}

/** The words to light up for a spot; an id lights nothing up. */
const wordsOf = (spot: string | null): { search?: string } =>
  spot && !/^(ink|text|image|shape|table|note|link|comment|print):/.test(spot)
    ? { search: spot }
    : {};

export class AskPageCards implements PageCards {
  private readonly read = new Map<string, { at: number; doc: Promise<InkDocument> }>();

  constructor(
    private readonly app: App,
    private readonly plugin: GoodObsidianPlugin,
    private readonly open_?: OpenNotebook,
  ) {}

  name(link: PageLink): string {
    if (this.isOpen(link)) return t("ai.ask.cardPage", { page: link.page });
    const path = link.notebook ?? "";
    return t("ai.ask.cardPageOf", {
      name: stripInkSuffix(path.slice(path.lastIndexOf("/") + 1)),
      page: link.page,
    });
  }

  async paint(link: PageLink, canvas: HTMLCanvasElement): Promise<boolean> {
    if (this.isOpen(link) && this.open_) {
      const page = this.open_.page(link.page);
      if (!page) return false;
      const spot = link.spot ? await this.open_.find(page, link.spot) : null;
      await this.draw(canvas, page, this.open_.sources(), spot);
      return true;
    }
    const file = this.file(link);
    const page = file && (await this.document(file)).pages[link.page - 1];
    if (!page) return false;
    let spot: Area | null = null;
    if (link.spot) {
      const listed = listObjects(page, NO_LOOK, new Set());
      spot = findSpot({ page, listed, print: [], told: new ToldWords() }, NO_LOOK, link.spot);
    }
    const pdf = page.backdrop.kind === "pdf" ? new PdfBackdropCache(this.app) : null;
    const images = new VaultImageCache(this.app);
    const { settings } = this.plugin;
    try {
      const paper = document.body.hasClass("theme-dark") ? DARK_PAPER : LIGHT_PAPER;
      await this.draw(
        canvas,
        page,
        {
          pdf,
          images,
          paper: settings.pageAppearance === "light" ? LIGHT_PAPER : paper,
          usePressure: settings.pressureWidth,
          highlighterAlpha: settings.highlighterAlpha,
        },
        spot,
      );
    } finally {
      pdf?.destroy();
      images.destroy();
    }
    return true;
  }

  open(link: PageLink): void {
    const search = wordsOf(link.spot);
    if (this.isOpen(link) && this.open_) {
      if (this.open_.page(link.page)) this.open_.show(link.page, search.search);
      else new Notice(t("ai.ask.cardGone"));
      return;
    }
    const file = this.file(link);
    if (!file) {
      new Notice(t("ai.ask.cardGone"));
      return;
    }
    const at = { pageIndex: link.page - 1, ...search, highlightPage: true };
    const { workspace } = this.app;
    const leaf = workspace
      .getLeavesOfType(VIEW_TYPE_INK)
      .find((l: WorkspaceLeaf) => (l.view as { file?: TFile | null }).file?.path === file.path);
    if (leaf) {
      void workspace.revealLeaf(leaf);
      leaf.setEphemeralState(at);
    } else void workspace.getLeaf("tab").openFile(file, { eState: at });
  }

  private isOpen(link: PageLink): boolean {
    return this.open_ !== undefined && (!link.notebook || link.notebook === this.open_.path());
  }

  private file(link: PageLink): TFile | null {
    const file = link.notebook ? this.app.vault.getFileByPath(link.notebook) : null;
    return file && this.plugin.isInkFile(file) ? file : null;
  }

  private document(file: TFile): Promise<InkDocument> {
    const kept = this.read.get(file.path);
    if (kept && Date.now() - kept.at < KEEP_MS) return kept.doc;
    const { vault } = this.app;
    const exists = (path: string): boolean => vault.getAbstractFileByPath(path) !== null;
    const doc = readClosedNotebook(this.app, file, this.plugin.settings.paperWidth).then((read) => {
      // Just moved with its files: its pages may still name the PDF where it was. Only for the picture.
      relinkDocument(read, (path) => nearbyTarget(file.path, exists, path));
      return read;
    });
    this.read.set(file.path, { at: Date.now(), doc });
    window.setTimeout(() => {
      if (this.read.get(file.path)?.doc === doc) this.read.delete(file.path);
    }, KEEP_MS);
    return doc;
  }

  private async draw(
    canvas: HTMLCanvasElement,
    page: Page,
    sources: PdfExportSources,
    spot: Area | null,
  ): Promise<void> {
    const crop = cardCrop(page.geometry, spot);
    const dpr = Math.max(2, window.devicePixelRatio || 1);
    await paintPagePreview(canvas, page, sources, CARD_WIDTH, dpr, crop);
    const ctx = spot && canvas.getContext("2d");
    if (!ctx) return;
    const scale = canvas.width / crop.width;
    const pad = 3;
    ctx.save();
    ctx.setTransform(scale, 0, 0, scale, -crop.x * scale, -crop.y * scale);
    ctx.globalCompositeOperation = "multiply";
    ctx.fillStyle = "rgba(255, 208, 64, 0.45)";
    ctx.fillRect(
      spot[0] - pad,
      spot[1] - pad,
      spot[2] - spot[0] + 2 * pad,
      spot[3] - spot[1] + 2 * pad,
    );
    ctx.restore();
  }
}

/** Draw `links` as cards at the end of `parent`; one whose page is not there leaves. */
export function showPageCards(
  parent: HTMLElement,
  links: readonly PageLink[],
  pages: PageCards,
): void {
  if (links.length === 0) return;
  const row = parent.createDiv({ cls: "goodobsidian-chat-page-cards" });
  for (const link of links) {
    const name = pages.name(link);
    const card = row.createEl("button", {
      cls: "goodobsidian-chat-page-card clickable-icon",
      attr: { type: "button", "aria-label": link.label ? `${link.label}, ${name}` : name },
    });
    const canvas = card.createEl("canvas");
    if (link.label) card.createSpan({ cls: "goodobsidian-chat-page-card-label", text: link.label });
    card.createSpan({ cls: "goodobsidian-chat-page-card-name", text: name });
    card.addEventListener("click", () => pages.open(link));
    pages.paint(link, canvas).then(
      (there) => {
        if (!there) card.remove();
      },
      () => card.remove(),
    );
  }
}
