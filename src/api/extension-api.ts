/**
 * FineNotes' extension API: what another Obsidian plugin may hear from and
 * ask of FineNotes. PURE: types and constants only.
 *
 * This file is the contract (`contracts/extension-api.md`). An extension
 * copies it into its own source and reaches the API at
 * `app.plugins.plugins.finenotes.api`. Changing a shape here that an
 * extension may rely on is a new major version; adding is a minor one.
 *
 * What it promises:
 * - Read-only: every value handed out is a frozen copy. Nothing here writes
 *   to a notebook.
 * - Never in FineNotes' own work: events are delivered after the frame is
 *   drawn, outside FineNotes' handling of the input, and there is no event
 *   per pen sample. They can arrive while the pen is still writing, so a
 *   listener stays short.
 * - Safe: an extension's listener that throws is logged and skipped;
 *   FineNotes carries on.
 * - Tidy: a listener or settings section given an `owner` (the extension's
 *   own plugin, or any Obsidian `Component`) goes when the owner unloads.
 */

/**
 * The workspace event FineNotes triggers, with the API, each time it is ready
 * (`app.workspace.on(API_READY_EVENT, …)`): after it loads, and again after it
 * is updated or switched off and on.
 */
export const API_READY_EVENT = "finenotes:api-ready";

/** The version of this API: major.minor.patch. */
export const API_VERSION = "1.0.0";

/** Everything version 1 offers, for {@link FineNotesApi.supports}. */
export const API_FEATURES = [
  "pen-down",
  "pen-up",
  "stroke-saved",
  "view-changed",
  "unload",
  "active-notebook",
  "settings",
] as const;

export type ApiFeature = (typeof API_FEATURES)[number];

/**
 * A rectangle on screen in CSS px, in the window's client coordinates (as
 * `getBoundingClientRect` gives them): what a `PointerEvent`'s `clientX`
 * and `clientY` are measured in. Multiply by `devicePixelRatio` for device px.
 */
export interface ScreenRect {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

/** The pen a press on the page would write with now. */
export interface ApiPen {
  /** "pen" or "highlighter". */
  readonly tool: "pen" | "highlighter";
  /** The ink colour, `#rrggbb`. */
  readonly color: string;
  /** The stroke's base width on screen, CSS px, at the zoom in view. */
  readonly width: number;
}

/** The notebook in the active pane, as it is on screen now. */
export interface NotebookState {
  /** The notebook's path in the vault. */
  readonly path: string;
  /** The drawing area, on screen. */
  readonly pane: ScreenRect;
  /** The pages that show in the pane, on screen; a board is the whole pane. */
  readonly pages: readonly ScreenRect[];
  /** CSS px on screen per page px. */
  readonly zoom: number;
  /** The pen a press would write with; null where a press would not write (another tool, a text box open). */
  readonly pen: ApiPen | null;
  /** The notebook cannot be written in (read-only, or it did not load). */
  readonly readOnly: boolean;
}

/** What each event carries. Every payload is frozen. */
export interface ApiEventMap {
  /** A pen (or mouse) touched a page of `notebook` (its path). */
  "pen-down": { readonly notebook: string };
  /** It lifted, or the press was cancelled. */
  "pen-up": { readonly notebook: string };
  /** A stroke was saved and drawn: `page` (0-based) and where it is on screen, its width included. */
  "stroke-saved": { readonly notebook: string; readonly page: number; readonly rect: ScreenRect };
  /**
   * The view may look different: scrolled, zoomed, another tool or pen,
   * another notebook in front (`notebook` null for none). Read
   * {@link FineNotesApi.activeNotebook} again.
   */
  "view-changed": { readonly notebook: string | null };
  /** FineNotes is unloading: the API stops. Delivered at once. */
  unload: Readonly<Record<string, never>>;
}

export type ApiEvent = keyof ApiEventMap;

/** Undo a subscription or a registration. Calling it twice does nothing. */
export type Unsubscribe = () => void;

/** Anything that runs a callback when it unloads: an Obsidian `Plugin` or `Component`. */
export interface ApiOwner {
  register(callback: () => void): void;
}

/** A section an extension adds to FineNotes' settings, under General. */
export interface ExtensionSettings {
  /** The extension's name, the section's heading. */
  readonly name: string;
  /** Draw the section's rows into `el` (Obsidian's `Setting` works here). Called each time it shows. */
  display(el: HTMLElement): void;
}

export interface FineNotesApi {
  /** {@link API_VERSION} of the FineNotes that is running. */
  readonly version: string;
  /** Whether this FineNotes offers `feature`: check before relying on one added after 1.0. */
  supports(feature: string): boolean;
  /** Hear `event`. With an `owner`, the listener goes when the owner unloads. */
  on<E extends ApiEvent>(
    event: E,
    listener: (payload: ApiEventMap[E]) => void,
    owner?: ApiOwner,
  ): Unsubscribe;
  /** The notebook in the active pane, or null when none is in front. */
  activeNotebook(): NotebookState | null;
  /** Add a section to FineNotes' settings. With an `owner`, it goes when the owner unloads. */
  addSettings(section: ExtensionSettings, owner?: ApiOwner): Unsubscribe;
}
