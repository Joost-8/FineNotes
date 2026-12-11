/**
 * Grape's download card when a new Grape replaces one (grape-news-card.ts):
 * "Download and learn" learns and is not followed by the learn-again card; a
 * plain Download is followed by it at once, so learning is never one restart away.
 */

import { describe, expect, it, vi } from "vitest";

vi.mock("obsidian", () => import("./fake-obsidian"));

const { notices } = await import("./fake-obsidian");
const { grapeCardNews } = await import("../../src/view/grape-news-card");

// The learn-again card is built with Obsidian's createFragment.
const el = (): Record<string, unknown> => ({
  createDiv: () => el(),
  createEl: () => el(),
  addEventListener: () => undefined,
});
vi.stubGlobal("createFragment", (build: (f: unknown) => void) => {
  const fragment = el();
  build(fragment);
  return fragment;
});

const record = { learnedAt: "2026-11-01T10:00:00Z", lines: 40, tested: 10, before: 9, after: 6 };

function host(settings: Record<string, unknown>, files: string[] = []) {
  return {
    app: { vault: { adapter: { exists: async (path: string) => files.includes(path) } } },
    pluginDir: "plug",
    settings,
    baseId: "grape-3",
    saveSettings: async () => undefined,
    baseHere: async () => true,
  } as never;
}

describe("grapeCardNews", () => {
  it("has no news for a first download", async () => {
    expect(await grapeCardNews(host({}), () => undefined)).toBeUndefined();
  });

  it("says a new Grape is out when the old file is here, with no learn button", async () => {
    const news = await grapeCardNews(
      host({}, ["plug/handwriting/grape-2/grape-2.0.bin"]),
      () => undefined,
    );
    expect(news?.words("5.7 MB", "github.com").title.length).toBeGreaterThan(0);
    expect(news?.learn).toBeUndefined();
  });

  it("Download and learn learns, and marks the learn-again card as offered", async () => {
    const settings: Record<string, unknown> = { grape2Model: record };
    const learn = vi.fn();
    const news = await grapeCardNews(host(settings), learn);
    news?.learn?.();
    expect(learn).toHaveBeenCalledOnce();
    expect(settings.newGrapeOffered).toBe("grape-3");
  });

  it("a plain Download shows the learn-again card as soon as it is done", async () => {
    const settings: Record<string, unknown> = { grape2Model: record };
    const news = await grapeCardNews(host(settings), () => undefined);
    const before = notices.length;
    news?.downloaded?.();
    await vi.waitFor(() => expect(notices.length).toBe(before + 1));
    expect(settings.newGrapeOffered).toBe("grape-3");
  });
});
