/**
 * A tablet's status bar (clock, battery). Obsidian's iOS and Android apps
 * carry Capacitor's StatusBar plugin and hide the bar only in their own
 * phone-only full screen. `hidesStatusBar` says when FineNotes hides it.
 *
 * Android's navigation bar (back, home) stays: Obsidian 1.16.2 is built on
 * Capacitor 7, which has no `SystemBars` plugin (that came with 8), and its
 * WebView ends the web's own `requestFullscreen` at once.
 *
 * `SystemStatusBar` is the thin wrapper that calls the plugin, and only
 * when the wanted state changes.
 */

/**
 * Whether the bar is hidden, while the setting "Hide the status bar" is on
 * (the default). On the iPad everywhere in Obsidian; on Android only while a
 * notebook shows full screen. Never by focus: that would move a split's
 * whole layout by the bar's height under the pen's first stroke into a
 * notebook (Obsidian activates a leaf on `pointerdown`).
 */
export function hidesStatusBar(
  setting: boolean | undefined,
  isIos: boolean,
  notebookFullScreen: boolean,
): boolean {
  return setting !== false && (isIos || notebookFullScreen);
}

/** What we call of Capacitor's StatusBar plugin. */
export interface StatusBarPlugin {
  hide(): Promise<unknown>;
  show(): Promise<unknown>;
}

interface CapacitorHost {
  Capacitor?: {
    isPluginAvailable?: (name: string) => boolean;
    Plugins?: Record<string, unknown>;
  };
}

/**
 * The StatusBar plugin Obsidian registered in this window, or null where
 * there is none. Read from `Capacitor.Plugins`: registering it again only
 * logs "already registered".
 */
export function findStatusBar(win: unknown): StatusBarPlugin | null {
  const cap = (win as CapacitorHost | null)?.Capacitor;
  if (!cap?.isPluginAvailable?.("StatusBar")) return null;
  const plugin = cap.Plugins?.StatusBar as Partial<StatusBarPlugin> | undefined;
  return typeof plugin?.hide === "function" && typeof plugin.show === "function"
    ? (plugin as StatusBarPlugin)
    : null;
}

export class SystemStatusBar {
  /**
   * What we last asked for; null until we have asked. The first "shown" is
   * sent too: the native bar keeps its state across a page reload (Obsidian
   * reloads to open another vault without unloading plugins).
   */
  private hidden: boolean | null = null;

  constructor(private readonly plugin: StatusBarPlugin | null) {}

  set(hidden: boolean): void {
    if (!this.plugin || hidden === this.hidden) return;
    this.hidden = hidden;
    const call = hidden ? this.plugin.hide() : this.plugin.show();
    call.catch((error: unknown) => console.warn("FineNotes: status bar:", error));
  }

  /**
   * Hide the bar again when the user comes back to Obsidian. On Android a
   * swipe from the top brings it back for good, and the app is not told.
   * Returns the way to stop.
   */
  hideAgainOnReturn(win: Window): () => void {
    const doc = win.document;
    const again = (): void => {
      if (!this.hidden || doc.visibilityState !== "visible") return;
      this.hidden = null;
      this.set(true);
    };
    win.addEventListener("focus", again); // The notification shade closed.
    doc.addEventListener("visibilitychange", again); // Back from another app.
    return () => {
      win.removeEventListener("focus", again);
      doc.removeEventListener("visibilitychange", again);
    };
  }

  /** Give the bar back if we took it (unload, the page going away). */
  release(): void {
    if (this.hidden) this.set(false);
  }
}
