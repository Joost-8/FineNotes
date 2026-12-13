/**
 * One open notebook's side of the extension API (`api/`): what the view
 * tells extensions, and how it describes itself to them. The view only
 * calls in; payloads are built only when an extension listens.
 */

import type { ActiveNotebook, ExtensionHost } from "../api/extension-host";
import { type ApiSurface, strokeOnScreen } from "../api/screen";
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
}

export class NotebookApi {
  constructor(private readonly host: NotebookApiHost) {}

  /** This notebook as the API describes the one in front. */
  state(): ActiveNotebook | null {
    const path = this.host.path();
    if (path === null) return null;
    return { path, readOnly: this.host.readOnly(), surface: this.host.surface() };
  }

  /** Scrolled, zoomed, another tool or pen. */
  viewChanged(): void {
    if (this.host.api().listens("view-changed")) this.host.api().viewChanged(this.host.path());
  }

  /** The pen touched a page (true) or left it (false). */
  pen(down: boolean): void {
    const path = this.host.path();
    if (path === null) return;
    if (down) this.host.api().penDown(path);
    else this.host.api().penUp(path);
  }

  /** A stroke was kept on page `box` and painted. */
  strokeSaved(box: PageBox, stroke: Stroke): void {
    if (!this.host.api().listens("stroke-saved")) return;
    const path = this.host.path();
    const bounds = strokeBounds(stroke);
    const surface = this.host.surface();
    if (path === null || bounds === null || surface === null) return;
    const rect = strokeOnScreen(bounds, box.x, box.y, stroke.size, surface.view);
    this.host.api().strokeSaved(path, box.index, rect);
  }
}
