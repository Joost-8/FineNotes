/**
 * `src/view/pdf-search-reader.ts` — deduplicated, cancellable PDF search-text
 * indexing that yields to the pen and drops back to background pacing when
 * Search closes (#400).
 */

import { describe, expect, it, vi } from "vitest";
import type { Page } from "../../src/model/document";
import { PdfSearchReader } from "../../src/view/pdf-search-reader";

function pdfPages(count: number, path = "book.pdf"): Page[] {
  return Array.from({ length: count }, (_, i) => ({
    id: `p${i}`,
    kind: "ink" as const,
    geometry: { width: 600, height: 800 },
    backdrop: { kind: "pdf" as const, path, page: i },
    strokes: [],
    images: [],
    textBoxes: [],
  }));
}

describe("PdfSearchReader", () => {
  it("deduplicates concurrent reads and upgrades a background pass when Search opens", async () => {
    const pages = pdfPages(4);
    const readCalls: number[] = [];
    const gaps: number[] = [];
    const pendingWaits: Array<() => void> = [];
    const text = new Map<string, string>();
    const cache = {
      readSearchText: vi.fn(async (backdrop: { page: number }) => {
        readCalls.push(backdrop.page);
        return `page-${backdrop.page}`;
      }),
    };
    const reader = new PdfSearchReader({
      cache: () => cache,
      vaultKey: () => "test-vault",
      pdfStamp: () => "1:100",
      penIsDown: () => false,
      text,
      batchSize: 2,
      backgroundGapMs: 120,
      wait: (ms) => {
        gaps.push(ms);
        return new Promise<void>((resolve) => pendingWaits.push(resolve));
      },
    });

    // Background indexing starts with 120 ms gap.
    const bg = reader.read(pages, undefined, 120);
    await new Promise((r) => setTimeout(r, 0));
    expect(gaps).toEqual([120]);

    // Search opens while background indexing is mid-pass: upgrades to gap 0
    // and attaches onProgress without launching a second loop.
    const onProgress = vi.fn();
    const fg = reader.read(pages, onProgress, 0);
    expect(onProgress).toHaveBeenCalledTimes(1);

    // Let every page finish.
    while (pendingWaits.length > 0) {
      pendingWaits.shift()!();
      await new Promise((r) => setTimeout(r, 0));
    }
    await Promise.all([bg, fg]);

    // Each page read exactly once (no duplicate loop), and after upgrade gap dropped to 0.
    expect(readCalls).toEqual([0, 1, 2, 3]);
    expect(gaps).toEqual([120, 0, 0, 0]);
    expect(text.size).toBe(4);
    expect(onProgress.mock.calls.length).toBeGreaterThanOrEqual(2);
  });

  it("drops back to background pacing and stops notifying onProgress on deactivate()", async () => {
    const pages = pdfPages(4);
    const gaps: number[] = [];
    const pendingWaits: Array<() => void> = [];
    const text = new Map<string, string>();
    const cache = {
      readSearchText: vi.fn(async (backdrop: { page: number }) => `page-${backdrop.page}`),
    };
    const reader = new PdfSearchReader({
      cache: () => cache,
      vaultKey: () => "test-vault",
      pdfStamp: () => "1:100",
      penIsDown: () => false,
      text,
      batchSize: 2,
      backgroundGapMs: 120,
      wait: (ms) => {
        gaps.push(ms);
        return new Promise<void>((resolve) => pendingWaits.push(resolve));
      },
    });

    const onProgress = vi.fn();
    const run = reader.read(pages, onProgress, 0);
    await new Promise((r) => setTimeout(r, 0));
    expect(gaps).toEqual([0]);

    // Close Search right after the first page starts waiting.
    reader.deactivate();

    while (pendingWaits.length > 0) {
      pendingWaits.shift()!();
      await new Promise((r) => setTimeout(r, 0));
    }
    await run;

    // Subsequent pages used backgroundGapMs and never notified the closed search UI.
    expect(gaps).toEqual([0, 120, 120, 120]);
    expect(onProgress).not.toHaveBeenCalled();
  });

  it("pauses while the pen is down even in active mode", async () => {
    const pages = pdfPages(1);
    let penDown = true;
    const pendingWaits: Array<() => void> = [];
    const cache = {
      readSearchText: vi.fn(async () => "hello"),
    };
    const reader = new PdfSearchReader({
      cache: () => cache,
      vaultKey: () => "test-vault",
      pdfStamp: () => "1:100",
      penIsDown: () => penDown,
      text: new Map(),
      batchSize: 8,
      backgroundGapMs: 120,
      wait: () => new Promise<void>((resolve) => pendingWaits.push(resolve)),
    });

    const run = reader.read(pages, undefined, 0);
    await new Promise((r) => setTimeout(r, 0));
    expect(cache.readSearchText).not.toHaveBeenCalled();

    // First wait finishes while pen is still down: must wait again.
    pendingWaits.shift()!();
    await new Promise((r) => setTimeout(r, 0));
    expect(cache.readSearchText).not.toHaveBeenCalled();

    // Pen lifts: next wait lets the page read proceed.
    penDown = false;
    pendingWaits.shift()!();
    await run;
    expect(cache.readSearchText).toHaveBeenCalledTimes(1);
  });

  it("still calls onProgress when all pages are already in memory (fresh === 0)", async () => {
    const pages = pdfPages(2);
    const text = new Map<string, string>([
      ["book.pdf:0", "alpha"],
      ["book.pdf:1", "beta"],
    ]);
    const cache = { readSearchText: vi.fn(async () => "unused") };
    const reader = new PdfSearchReader({
      cache: () => cache,
      vaultKey: () => "test-vault",
      pdfStamp: () => "1:100",
      penIsDown: () => false,
      text,
      batchSize: 8,
      backgroundGapMs: 120,
      wait: async () => undefined,
    });

    const onProgress = vi.fn();
    await reader.read(pages, onProgress, 0);
    expect(cache.readSearchText).not.toHaveBeenCalled();
    expect(onProgress).toHaveBeenCalledTimes(1);
  });
});
