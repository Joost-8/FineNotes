/**
 * The lines of a page that the room around it can continue, for the arrange
 * editor's pull (`snapArrangement`): a paper page's pitch and where its first
 * rule falls, read the way `marginPaper` lines the margin up with it.
 *
 * PURE: no DOM.
 */

import type { Backdrop } from "../model/document";
import { marginRuling, type MarginPaperChoice } from "../model/page-margin";
import type { PageLines } from "../model/page-arrange";
import { ruledArea } from "../model/paper-extras";
import { followedSpacing } from "./margin-paper";

/**
 * The lines of a page of `backdrop` (without its margins) and `size` that a
 * margin of `paper` continues; null where there are none to follow: a PDF,
 * blank paper, plain margin paper, or a margin pitch set apart from the page's.
 */
export function pageLinesOf(
  backdrop: Backdrop,
  size: { width: number; height: number },
  paper: MarginPaperChoice,
): PageLines | null {
  if (paper === "plain" || backdrop.kind === "pdf") return null;
  const pitch = followedSpacing({ backdrop } as Parameters<typeof followedSpacing>[0]);
  if (pitch === null) return null;
  const own = backdrop.marginSpacing;
  if (own !== undefined && Math.abs(own - pitch) >= 0.005) return null;
  const area = ruledArea(backdrop, size);
  const ruling = marginRuling(paper);
  const columns = ruling === "squared" || ruling === "dotted";
  return {
    pitchY: pitch,
    phaseY: area?.y ?? 0,
    ...(columns ? { pitchX: pitch, phaseX: area?.x ?? 0 } : {}),
  };
}
