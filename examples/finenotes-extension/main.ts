/**
 * A FineNotes extension in one file: it counts the strokes written this
 * session and shows the count under Settings › FineNotes › General.
 *
 * Start your own from here (README.md beside this file). In your plugin,
 * copy `src/api/extension-api.ts` from FineNotes next to this file and
 * import it as "./extension-api".
 */

import { type Events, Plugin, Setting } from "obsidian";
import { API_READY_EVENT, type FineNotesApi } from "../../src/api/extension-api";

/** FineNotes' API, when FineNotes is installed and on; null otherwise. */
function fineNotes(plugin: Plugin): FineNotesApi | null {
  const app = plugin.app as unknown as {
    plugins?: { plugins?: Record<string, { api?: FineNotesApi } | undefined> };
  };
  return app.plugins?.plugins?.["finenotes"]?.api ?? null;
}

export default class StrokeCounter extends Plugin {
  private strokes = 0;
  private connected: FineNotesApi | null = null;

  override onload(): void {
    // FineNotes may load after this plugin: look for it once Obsidian is ready,
    // and connect again whenever FineNotes is ready anew (an update, a restart).
    this.app.workspace.onLayoutReady(() => this.connect(fineNotes(this)));
    this.registerEvent(
      (this.app.workspace as Events).on(API_READY_EVENT, (api: unknown) =>
        this.connect(api as FineNotesApi),
      ),
    );
  }

  private connect(api: FineNotesApi | null): void {
    if (api === this.connected) return;
    this.connected = api;
    // Check for each feature you use: an older FineNotes may not have it.
    if (api === null || !api.supports("stroke-saved") || !api.supports("settings")) return;
    // Passing `this` as the owner: everything here goes when this plugin unloads.
    api.on("stroke-saved", () => this.strokes++, this);
    api.addSettings(
      {
        name: "Stroke counter",
        display: (el) => {
          new Setting(el).setName("Strokes written this session").setDesc(String(this.strokes));
        },
      },
      this,
    );
  }
}
