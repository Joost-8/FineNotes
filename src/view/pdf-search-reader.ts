/**
 * Coordinates reading a notebook's PDF pages into its in-memory search text
 * map (`pdfSearchText`) and device store (`search-store.ts`).
 *
 * Only one full-book pass runs at a time per notebook: opening Search while
 * the background pass (`indexPdfText`) is already running upgrades that pass
 * to active pacing and attaches `onProgress` instead of starting a duplicate
 * loop; closing Search detaches `onProgress` and drops back to the gentle
 * background gap so moving through pages afterwards is never starved.
 *
 * Even in active mode, each page yields to the event loop and waits while the
 * pen is down, so taps on results, scrolling, and writing stay responsive.
 */

import type { Page, PdfBackdrop } from "../model/document";
import { type KeptPrinted, getPrinted, printedKey, savePrinted } from "./search-store";

export interface PdfSearchReaderHost {
  /** Current text cache; identity changes when the notebook reloads or closes. */
  cache(): {
    readSearchText(backdrop: PdfBackdrop, geometry: Page["geometry"]): Promise<string>;
  } | null;
  vaultKey(): string;
  pdfStamp(path: string): string | null;
  penIsDown(): boolean;
  /** The notebook's in-memory search text map, keyed by `path:page`. */
  readonly text: Map<string, string>;
  /** Pages read between progress notifications and IndexedDB writes. */
  batchSize: number;
  /** Gentle pause between pages while search is closed, ms. */
  backgroundGapMs: number;
  /** Delay helper (injectable for deterministic tests). */
  wait?: (ms: number) => Promise<void>;
}

const defaultWait = (ms: number): Promise<void> =>
  new Promise<void>((resolve) => window.setTimeout(resolve, ms));

export class PdfSearchReader {
  private running: Promise<void> | null = null;
  private onProgress: (() => void) | null = null;
  private gapMs = 0;

  constructor(private readonly host: PdfSearchReaderHost) {}

  /**
   * Ensure every PDF page in `pages` is in `host.text`.
   *
   * If a pass is already running, adopts the faster gap and replaces the
   * progress listener (firing it once immediately if pages were already
   * restored) instead of launching a second concurrent loop.
   */
  async read(
    pages: readonly Page[],
    onProgress?: () => void,
    gap = 0,
    restore = true,
  ): Promise<void> {
    const cache = this.host.cache();
    if (!cache) return;
    if (onProgress) this.onProgress = onProgress;
    if (this.running) {
      this.gapMs = Math.min(this.gapMs, gap);
      // Already restored or partway through: tell the newly opened search list
      // about what is already in memory right away.
      if (onProgress) onProgress();
      await this.running;
      // If `restore` is false (forced single-page OCR refresh), still read
      // those specific pages after the active pass finishes.
      if (restore) return;
    }
    this.gapMs = gap;
    const run = this.runPass(cache, pages, restore);
    this.running = run;
    try {
      await run;
    } finally {
      if (this.running === run) this.running = null;
    }
  }

  /**
   * Search UI closed: stop notifying it and drop any in-flight pass back to
   * gentle background pacing so scrolling/rendering pages stays fast.
   */
  deactivate(): void {
    this.onProgress = null;
    this.gapMs = this.host.backgroundGapMs;
  }

  private async runPass(
    cache: NonNullable<ReturnType<PdfSearchReaderHost["cache"]>>,
    pages: readonly Page[],
    restore: boolean,
  ): Promise<void> {
    const vault = this.host.vaultKey();
    const wait = this.host.wait ?? defaultWait;
    if (restore) await this.restorePrinted(vault, pages);
    if (this.host.cache() !== cache) return;
    let fresh = 0;
    const kept = new Map<string, KeptPrinted>();
    for (const page of pages) {
      const backdrop = page.backdrop;
      if (backdrop.kind !== "pdf") continue;
      const key = `${backdrop.path}:${backdrop.page}`;
      if (this.host.text.has(key)) continue;
      // Always yield at least one turn, and pause while the pen writes.
      do await wait(this.gapMs);
      while (this.host.penIsDown() && this.host.cache() === cache);
      if (this.host.cache() !== cache) return;
      const text = await cache.readSearchText(backdrop, page.geometry);
      if (this.host.cache() !== cache) return;
      this.host.text.set(key, text);
      const stamp = this.host.pdfStamp(backdrop.path);
      if (stamp) kept.set(printedKey(backdrop.path, backdrop.page), { stamp, text });
      if (++fresh % this.host.batchSize === 0) {
        this.onProgress?.();
        savePrinted(vault, kept);
        kept.clear();
      }
    }
    savePrinted(vault, kept);
    // Also when nothing needed reading: text restored from this device's
    // store joins an open results list too (#112).
    if (fresh === 0 || fresh % this.host.batchSize !== 0) this.onProgress?.();
  }

  /** PDF pages' text kept on this device from an earlier read, while the PDF is unchanged. */
  private async restorePrinted(vault: string, pages: readonly Page[]): Promise<void> {
    const wanted = new Map<string, string>();
    for (const page of pages) {
      const backdrop = page.backdrop;
      if (backdrop.kind !== "pdf") continue;
      const key = `${backdrop.path}:${backdrop.page}`;
      if (!this.host.text.has(key)) wanted.set(printedKey(backdrop.path, backdrop.page), key);
    }
    if (wanted.size === 0) return;
    const found = await getPrinted(vault, [...wanted.keys()]);
    for (const [stored, kept] of found) {
      const key = wanted.get(stored);
      const path = stored.slice(0, stored.lastIndexOf("\n"));
      if (key && kept.stamp === this.host.pdfStamp(path) && !this.host.text.has(key)) {
        this.host.text.set(key, kept.text);
      }
    }
  }
}
