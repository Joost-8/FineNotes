/**
 * Grape's download card when a new Grape replaces one the writer used: it
 * says a more accurate model is out and, for a writer who taught the older
 * Grape, offers "Download and learn my handwriting" (grape-news.ts decides).
 * Also runs, at start-up, the one-time "learn again" card for a writer who
 * already has the new Grape (`offerNewGrape`).
 */

import { normalizePath } from "obsidian";
import { grapeNews, grapeNewsText, olderGrapeFiles } from "../recognition/hwr/grape-news";
import type { GrapeFiles } from "./grape-files";
import { type LearningHost, offerNewGrape } from "./handwriting-learning";
import type { CardNews } from "./model-downloads";

async function olderGrapeHere(host: LearningHost): Promise<boolean> {
  const adapter = host.app.vault.adapter;
  for (const file of olderGrapeFiles(host.baseId)) {
    if (await adapter.exists(normalizePath(`${host.pluginDir}/${file}`))) return true;
  }
  return false;
}

/** The download card's news for this Grape, or undefined for a first download. */
export async function grapeCardNews(
  host: LearningHost,
  learn: () => void,
): Promise<CardNews | undefined> {
  const news = grapeNews(host.settings, host.baseId, await olderGrapeHere(host));
  if (!news) return undefined;
  return {
    words: (size, where) => grapeNewsText(host.baseId, size, where),
    // Download and learn: once learned, nothing else offers it again.
    learn: news.learn ? learn : undefined,
    // A plain Download: offer learning as soon as the new Grape is here, not at the next start.
    downloaded: news.learn ? () => void offerNewGrape(host, learn) : undefined,
  };
}

/** At layout-ready: Grape's card news from now on, and the start-up offer once. */
export function wireGrapeNews(grape: GrapeFiles, host: LearningHost, learn: () => void): void {
  grape.news = () => grapeCardNews(host, learn);
  void offerNewGrape(host, learn);
}
