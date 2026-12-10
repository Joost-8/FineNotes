/**
 * The "still syncing" mark (FineNotes#450): a small cloud at the top-right
 * corner of each page whose file another device wrote has not arrived yet
 * (`model/device-pages-hold`). The page itself stays editable; the mark goes
 * once the file arrives and the notebook is read again. In the paper, so it
 * scrolls and zooms with the page; it takes no presses, so the pen writes
 * under it. Only the live view has it: exports and previews never do.
 */

import { setIcon } from "obsidian";
import type { PageBox } from "../canvas/page-layout";
import { t } from "../i18n/translate";

/** How far inside the page's top-right corner the mark's centre sits, CSS px. */
const MARK_INSET_PX = 22;

/** Where each mark goes, in the paper's CSS px: one per arriving page shown. */
export function arrivingSpots(
  boxes: readonly PageBox[],
  pageIdAt: (index: number) => string | null,
  arriving: ReadonlySet<string>,
  scale: number,
): { left: number; top: number }[] {
  if (arriving.size === 0 || !(scale > 0)) return [];
  const spots: { left: number; top: number }[] = [];
  for (const box of boxes) {
    const id = pageIdAt(box.index);
    if (id === null || !arriving.has(id)) continue;
    spots.push({
      left: (box.x + box.width) * scale - MARK_INSET_PX,
      top: box.y * scale + MARK_INSET_PX,
    });
  }
  return spots;
}

/** The marks themselves: a pool of badges in the paper. */
export class ArrivingMarks {
  private readonly el: HTMLElement;
  private readonly marks: HTMLElement[] = [];
  private arriving: ReadonlySet<string> = new Set();

  constructor(parent: HTMLElement) {
    // The locked picture's badge, the one mark of a state on the page: the same look.
    this.el = parent.createDiv({
      cls: "goodobsidian-lock-badges goodobsidian-arriving-marks is-hidden",
    });
  }

  /** The pages to mark, by id; true when that changed (the caller syncs). */
  set(ids: readonly string[]): boolean {
    const next = new Set(ids);
    const same = next.size === this.arriving.size && ids.every((id) => this.arriving.has(id));
    this.arriving = next;
    return !same;
  }

  sync(boxes: readonly PageBox[], pageIdAt: (index: number) => string | null, scale: number): void {
    const spots = arrivingSpots(boxes, pageIdAt, this.arriving, scale);
    spots.forEach((spot, i) => {
      let mark = this.marks[i];
      if (!mark) {
        mark = this.el.createDiv({ cls: "goodobsidian-lock-badge goodobsidian-arriving-mark" });
        mark.setAttribute("role", "img");
        mark.setAttribute("aria-label", t("view.arrivingPage"));
        setIcon(mark, "cloud-download");
        this.marks.push(mark);
      }
      mark.removeClass("is-hidden");
      mark.setCssStyles({ left: `${spot.left}px`, top: `${spot.top}px` });
    });
    for (let i = spots.length; i < this.marks.length; i++) this.marks[i].addClass("is-hidden");
    this.el.toggleClass("is-hidden", spots.length === 0);
  }
}
