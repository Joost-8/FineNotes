/**
 * One open notebook's side of the extension API (`api/`): what the view
 * tells extensions, and how it describes itself to them. The view only
 * calls in; nothing is measured unless an extension listens, and nothing
 * that reads layout runs inside pen input.
 */

import type { ActiveNotebook, ExtensionHost } from "../api/extension-host";
import { type ApiSurface, type PaperView, strokeOnScreen } from "../api/screen";
import type { PageBox } from "../canvas/page-layout";
import { type Stroke, strokeBounds } from "../model/document";

export interface NotebookApiHost {
  api(): ExtensionHost;
  /** The notebook's path, or null before a file is open. */
  path(): string | null;
  /** The notebook cannot be written in (read-only, or it did not load). */
  readOnly(): boolean;
  /** The surface's snapshot (`InkSurface.apiSurface`), or null before it is built. */
  surface(): ApiSurface | null;
  /** Where the paper is (`InkSurface.apiView`), or null before the surface is built. */
  view(): PaperView | null;
  /** Changes when the view or pen does (`InkSurface.apiViewKey`); null before the surface. */
  viewKey(): string | null;
}

export class NotebookApi {
  /** The view and pen as last told, so an edit that moves nothing tells nothing. */
  private lastKey: string | null = null;

  constructor(private readonly host: NotebookApiHost) {}

  /** This notebook as the API describes the one in front. */
  state(): ActiveNotebook | null {
    const path = this.host.path();
    if (path === null) return null;
    return { path, readOnly: this.host.readOnly(), surface: this.host.surface() };
  }

  /**
   * Something may have moved: scrolled, zoomed, resized, another tool or
   * pen. Told only when the view or pen really changed.
   */
  viewChanged(): void {
    if (!this.host.api().listens("view-changed")) return;
    const key = this.host.viewKey();
    if (key === this.lastKey) return;
    this.lastKey = key;
    this.host.api().viewChanged(this.host.path());
  }

  /** The pen touched a page (true) or left it (false). */
  pen(down: boolean): void {
    const path = this.host.path();
    if (path === null) return;
    if (down) this.host.api().penDown(path);
    else this.host.api().penUp(path);
  }

  /** A stroke was kept on page `box`; where it is on screen is measured at delivery. */
  strokeSaved(box: PageBox, stroke: Stroke): void {
    const path = this.host.path();
    if (path === null || !this.host.api().listens("stroke-saved")) return;
    const bounds = strokeBounds(stroke);
    if (bounds === null) return;
    const { x, y, index } = box;
    this.host.api().strokeSaved(path, index, () => {
      const view = this.host.view();
      return view && strokeOnScreen(bounds, x, y, stroke.size, view);
    });
  }
}
