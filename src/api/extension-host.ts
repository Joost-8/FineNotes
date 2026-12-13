/**
 * FineNotes' side of the extension API: the object at
 * `app.plugins.plugins.finenotes.api` (`extension-api.ts`). PURE: the plugin
 * hands in where the active notebook is, when to deliver, and where errors go.
 */

import { ApiEvents, deepFreeze } from "./api-events";
import {
  API_FEATURES,
  API_VERSION,
  type ApiEvent,
  type ApiEventMap,
  type ApiOwner,
  type ExtensionSettings,
  type FineNotesApi,
  type NotebookState,
  type ScreenRect,
  type Unsubscribe,
} from "./extension-api";
import { type ApiSurface, notebookState } from "./screen";

/** The notebook in front, as the plugin sees it. */
export interface ActiveNotebook {
  readonly path: string;
  readonly readOnly: boolean;
  /** Null while its surface is not built (loading, failed). */
  readonly surface: ApiSurface | null;
}

export interface ExtensionHostDeps {
  /** The notebook in the active pane, or null. */
  active(): ActiveNotebook | null;
  /** Run `deliver` after the frame being drawn now. */
  later(deliver: () => void): void;
  /** Report an extension's error. */
  log(message: string, error: unknown): void;
  /** The extensions' settings sections changed: draw the settings again. */
  settingsChanged(): void;
}

/** What the host is left with once FineNotes unloads: it holds on to nothing. */
const UNLOADED: ExtensionHostDeps = {
  active: () => null,
  later: () => undefined,
  log: () => undefined,
  settingsChanged: () => undefined,
};

/** Call `run` the first time only. */
function once(run: () => void): () => void {
  let done = false;
  return () => {
    if (done) return;
    done = true;
    run();
  };
}

export class ExtensionHost implements FineNotesApi {
  readonly version = API_VERSION;
  private readonly events: ApiEvents;
  private readonly sections: ExtensionSettings[] = [];
  private unloaded = false;

  /**
   * Extensions keep the functions `on` and `addSettings` return; through
   * them, `deps` would keep the unloaded plugin alive, so it is let go.
   */
  constructor(private deps: ExtensionHostDeps) {
    this.events = new ApiEvents({
      later: (deliver) => this.deps.later(deliver),
      onError: (event, error) =>
        this.deps.log(`FineNotes: an extension's "${event}" listener threw`, error),
    });
  }

  supports(feature: string): boolean {
    return !this.unloaded && (API_FEATURES as readonly string[]).includes(feature);
  }

  on<E extends ApiEvent>(
    event: E,
    listener: (payload: ApiEventMap[E]) => void,
    owner?: ApiOwner,
  ): Unsubscribe {
    const off = once(this.events.on(event, listener));
    owner?.register(off);
    return off;
  }

  activeNotebook(): NotebookState | null {
    if (this.unloaded) return null;
    const active = this.deps.active();
    if (active === null || active.surface === null) return null;
    return deepFreeze(notebookState(active.path, active.readOnly, active.surface));
  }

  addSettings(section: ExtensionSettings, owner?: ApiOwner): Unsubscribe {
    if (this.unloaded) return () => undefined;
    this.sections.push(section);
    this.deps.settingsChanged();
    const off = once(() => {
      const at = this.sections.indexOf(section);
      if (at >= 0) this.sections.splice(at, 1);
      this.deps.settingsChanged();
    });
    owner?.register(off);
    return off;
  }

  // --- FineNotes' own calls ---------------------------------------------------

  /** The sections extensions added, for Settings › General. */
  settingsSections(): readonly ExtensionSettings[] {
    return [...this.sections];
  }

  /** Whether anyone listens for `event`: work to build a payload is skipped otherwise. */
  listens(event: ApiEvent): boolean {
    return this.events.count(event) > 0;
  }

  penDown(notebook: string): void {
    this.events.emit("pen-down", { notebook });
  }

  penUp(notebook: string): void {
    this.events.emit("pen-up", { notebook });
  }

  /** `rect` is measured at delivery, where the stroke is then (null: gone from view). */
  strokeSaved(notebook: string, page: number, rect: () => ScreenRect | null): void {
    this.events.emitBuilt("stroke-saved", () => {
      const at = rect();
      return at && { notebook, page, rect: at };
    });
  }

  viewChanged(notebook: string | null): void {
    this.events.emitLatest("view-changed", { notebook });
  }

  /** FineNotes unloads: tell the extensions at once, then nothing more. */
  unload(): void {
    if (this.unloaded) return;
    this.events.emitNowAndStop("unload", {});
    this.unloaded = true;
    this.sections.length = 0;
    this.deps = UNLOADED;
  }
}
