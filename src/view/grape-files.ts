/**
 * Grape (the handwriting recognizer model), downloaded on first use into
 * `<plugin>/handwriting/` (registered with the shared ModelRegistry,
 * model-downloads.ts).
 *
 * While a release still bundles Grape (`BUNDLE_GRAPE`, esbuild.config.mjs),
 * the bundled copy is written there in the background (`bridge`), verified
 * like a download: people who update then have the file before the release
 * that stops bundling it, and vault sync carries it to their other devices.
 * Only a fresh install of a release without the bundle sees the download card.
 *
 */

import { bundleFormatOf } from "../recognition/hwr/bundle";
import { GRAPE_MODEL } from "../recognition/hwr/grape-model";
import type { AssetStore } from "../downloads/model-store";
import type { CardNews, ModelRegistry } from "./model-downloads";
import { GRAPE_BUNDLED, bundledGrape } from "./grape-bundle";

/** How long a "not here" answer is trusted before the folder is looked at again (vault sync). */
const RECHECK_MS = 30_000;

export class GrapeFiles {
  /** Grape, registered at start-up. */
  private readonly store: AssetStore;
  private lastCheck = 0;
  private bridging: Promise<boolean> | null = null;
  /** What the download card says when this Grape replaces an older one (grape-news-card.ts). */
  news: () => Promise<CardNews | undefined> = () => Promise.resolve(undefined);

  constructor(private readonly registry: ModelRegistry) {
    this.store = registry.register(GRAPE_MODEL, { formatOf: bundleFormatOf });
  }

  get model(): AssetStore {
    return this.store;
  }

  /** Look at the folder again when the last look found nothing usable a while ago. */
  private async fresh(): Promise<void> {
    const stale = this.model.state.kind !== "ready" && Date.now() - this.lastCheck > RECHECK_MS;
    if (stale) this.lastCheck = Date.now();
    await this.model.check(stale);
  }

  /**
   * Write the bundled copy to the folder when no verified file is there (a
   * build that bundles Grape only). True when Grape is on disk afterwards.
   * The bundle is decoded only when the file is missing: this runs at every
   * start-up, and Grape is nearly always there already.
   */
  bridge(): Promise<boolean> {
    if (!GRAPE_BUNDLED) return Promise.resolve(false);
    this.bridging ??= this.store.adopt(GRAPE_MODEL.files[0].name, bundledGrape).finally(() => {
      this.bridging = null;
    });
    return this.bridging;
  }

  /**
   * The model to load, or null after offering the download (`how`: "auto"
   * for features that run by themselves, which stay quiet after Not now).
   */
  async source(
    how: "auto" | "ask" = "auto",
  ): Promise<{ key: string; read: () => Promise<ArrayBuffer> } | null> {
    await this.fresh();
    const model = this.model;
    let file = await model.file();
    // Asked for before the background bridge ran: write the bundled copy now.
    if (!file && (await this.bridge())) file = await model.file();
    if (!file) {
      this.registry.offer(model.asset.id, how, await this.news());
      return null;
    }
    return {
      key: `${model.asset.id}:${file}`,
      read: async () => {
        const bytes = await model.bytes();
        if (bytes) return bytes;
        // Gone since it was found: look again next time.
        await model.check(true);
        throw new Error(`${model.asset.label} is not on this device`);
      },
    };
  }

  /** Offer the download (the settings switches call this with "ask"). */
  offer(how: "auto" | "ask"): void {
    void this.news().then((news) => this.registry.offer(this.model.asset.id, how, news));
  }

  /** Grape's id: a learned model is used only with its own base. */
  get id(): string {
    return this.model.asset.id;
  }
}
