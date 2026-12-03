/**
 * The iPad's status bar (clock, battery) under Full screen. Obsidian's iOS
 * app carries Capacitor's StatusBar plugin and hides the bar only in its own
 * phone-only full screen; a notebook shown full screen hides it too, and
 * gives it back the moment the user is anywhere else.
 *
 * `statusBarHidden` is PURE; `SystemStatusBar` is the thin wrapper that
 * calls the plugin, and only when the wanted state changes.
 */

/**
 * Hide the bar only while the tab group the user is in shows a notebook
 * full screen. A split with a note in the active group keeps the bar.
 */
export function statusBarHidden<G>(groups: ReadonlySet<G>, active: G | null): boolean {
  return active !== null && groups.has(active);
}

/** What we call of Capacitor's StatusBar plugin. */
export interface StatusBarPlugin {
  hide(): Promise<unknown>;
  show(): Promise<unknown>;
}

interface CapacitorHost {
  Capacitor?: {
    isPluginAvailable?: (name: string) => boolean;
    registerPlugin?: (name: string) => unknown;
  };
}

/** The StatusBar plugin of the app this window runs in, or null where there is none. */
export function findStatusBar(win: unknown): StatusBarPlugin | null {
  const cap = (win as CapacitorHost | null)?.Capacitor;
  if (!cap?.registerPlugin || !cap.isPluginAvailable?.("StatusBar")) return null;
  const plugin = cap.registerPlugin("StatusBar") as Partial<StatusBarPlugin> | undefined;
  return typeof plugin?.hide === "function" && typeof plugin.show === "function"
    ? (plugin as StatusBarPlugin)
    : null;
}

export class SystemStatusBar {
  /** What we last asked for; null until we have asked, so the first "shown" calls nothing. */
  private hidden: boolean | null = null;

  constructor(private readonly plugin: StatusBarPlugin | null) {}

  set(hidden: boolean): void {
    if (!this.plugin) return;
    if (hidden === (this.hidden ?? false)) return;
    this.hidden = hidden;
    const call = hidden ? this.plugin.hide() : this.plugin.show();
    call.catch((error: unknown) => console.warn("FineNotes: status bar:", error));
  }

  /** Give the bar back if we took it (unload). */
  release(): void {
    this.set(false);
  }
}
