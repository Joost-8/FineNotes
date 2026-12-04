/**
 * The lines of the room around a page that the arrange editor's pull can meet
 * (`model/arrange-snap.ts`): a paper page's pitch and where its first rule
 * falls, read the way `margin-paper.ts` lines the margin up with it; a PDF
 * page has no lines of its own, so the room's paper is ruled at its own pitch
 * from the sheet's corner and the frame's foot.
 *
 * PURE: no DOM.
 */

import type { Backdrop } from "../model/document";
import type { ArrangeLines } from "../model/arrange-snap";
import { marginRuling, type MarginPaperChoice } from "../model/page-margin";
import { ruledArea } from "../model/paper-extras";
import { resolveSpacing } from "./backdrop";
import { followedSpacing } from "./margin-paper";

/**
 * The lines of a page of `backdrop` (without its margins) and `size`, and of
 * the room of `paper` round it; null where there are none to meet: plain
 * margin paper, blank paper, a paper with a layout of its own, or a margin
 * pitch set apart from the page's.
 */
export function pageLinesOf(
  backdrop: Backdrop,
  size: { width: number; height: number },
  paper: MarginPaperChoice,
): ArrangeLines | null {
  const ruling = marginRuling(paper);
  if (!ruling) return null;
  const columns = ruling === "squared" || ruling === "dotted";
  if (backdrop.kind === "pdf") {
    const pitch = backdrop.marginSpacing ?? resolveSpacing(undefined, ruling);
    return {
      pitchY: pitch,
      ...(columns ? { pitchX: pitch } : {}),
      rides: false,
      offsetX: 0,
      offsetY: 0,
    };
  }
  const pitch = followedSpacing({ backdrop } as Parameters<typeof followedSpacing>[0]);
  if (pitch === null) return null;
  const own = backdrop.marginSpacing;
  if (own !== undefined && Math.abs(own - pitch) >= 0.005) return null;
  const area = ruledArea(backdrop, size);
  return {
    pitchY: pitch,
    ...(columns ? { pitchX: pitch } : {}),
    rides: true,
    offsetX: area?.x ?? 0,
    offsetY: area?.y ?? 0,
  };
}
