/**
 * The iPad's status bar (clock, battery). Obsidian's iOS app carries
 * Capacitor's StatusBar plugin and hides the bar only in its own phone-only
 * full screen. FineNotes hides it whenever Obsidian is open, while the
 * setting "Hide the status bar" is on (the default): everywhere, not by the
 * tab in front, since following focus would move a split's whole layout by
 * the bar's height under the pen's first stroke into a notebook (Obsidian
 * activates a leaf on `pointerdown`).
 *
 * `SystemStatusBar` is the thin wrapper that calls the plugin, and only
 * when the wanted state changes.
 */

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

  /** Give the bar back if we took it (unload, the page going away). */
  release(): void {
    if (this.hidden) this.set(false);
  }
}
