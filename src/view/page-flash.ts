/**
 * The accent ring that pulses round a page (or the ink drawn on it) after
 * "Open in notebook" jumps there from a Handwrite here block, or round the
 * spot a link leads to (`model/spot-link`). Where it goes
 * is `flashRing` (inline-surface-model.ts, pure); this draws it and takes
 * it away after a moment.
 */

import type { Bounds } from "../model/document";
import type { PageBox } from "../canvas/page-layout";
import { flashRing } from "./inline-surface-model";

/** How long the ring shows, ms. */
const FLASH_MS = 1500;

/** Pulse a ring on `host` round `drawn` (page px; `null`: the whole page) of the page at `box`. */
export function flashPageRing(
  host: HTMLElement,
  win: Window,
  box: PageBox,
  drawn: Bounds | null,
  scale: number,
): void {
  if (!(scale > 0)) return;
  const at = flashRing(box, drawn, scale);
  const ring = host.createDiv({ cls: "goodobsidian-page-flash" });
  ring.setCssProps({
    left: `${at.left}px`,
    top: `${at.top}px`,
    width: `${at.width}px`,
    height: `${at.height}px`,
  });
  win.setTimeout(() => ring.remove(), FLASH_MS);
}
