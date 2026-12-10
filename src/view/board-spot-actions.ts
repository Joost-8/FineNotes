/**
 * The bookmark on a board (FineNotes#440): Bookmark keeps the spot in view,
 * Remove bookmark takes off the spot in view, and a spot in the page sidebar
 * goes back to it. Works through the surface's public view of a board
 * (`boardSpot`, `visiblePageRect`, `showBoardSpot`), so the surface itself
 * only gains wiring. No DOM.
 */

import type { Command } from "../model/commands";
import type { BoardSpotMark, InkDocument } from "../model/document";
import { isBoardPage } from "../model/board";
import { SetBoardSpot, type SpotView, nextSpotId, spotInView } from "../model/board-spots";

/** What of the notebook surface the board's bookmark needs. */
export interface SpotHost {
  readonly document: InkDocument;
  readonly currentPage: number;
  /** The page point in the middle of the view and the zoom, on a board; else null. */
  boardSpot(): SpotView | null;
  /** The part of page `index` on screen, page px, or null. */
  visiblePageRect(index?: number): { x: number; y: number; w: number; h: number } | null;
  applyCommand(command: Command): void;
  goToPage(index: number, animate?: boolean): void;
  showBoardSpot(spot: SpotView): void;
}

/** The board in view and its spot in view, if any; null when no board is shown. */
export function boardInView(
  host: SpotHost,
): { index: number; view: SpotView; spot: BoardSpotMark | undefined } | null {
  const index = host.currentPage;
  const page = host.document.pages[index];
  const view = host.boardSpot();
  if (!page || !view || !isBoardPage(host.document, page)) return null;
  const visible = host.visiblePageRect(index) ?? { x: 0, y: 0, w: 0, h: 0 };
  return { index, view, spot: spotInView(page.spots, view, visible) };
}

/** Whether the view shows a bookmarked spot (the ⋯ row then reads Remove bookmark). */
export function spotBookmarkedHere(host: SpotHost): boolean {
  return boardInView(host)?.spot !== undefined;
}

/**
 * Bookmark the spot in view, or take off the bookmarked spot the view shows:
 * one undo step either way. False when no board is shown.
 */
export function toggleSpotHere(host: SpotHost): boolean {
  const here = boardInView(host);
  const page = here ? host.document.pages[here.index] : undefined;
  if (!here || !page) return false;
  host.applyCommand(
    here.spot
      ? new SetBoardSpot(page, here.spot.id, null)
      : new SetBoardSpot(page, nextSpotId(host.document), here.view),
  );
  return true;
}

/** Go to board `index` and show `spot` in the middle of the view, at its zoom. */
export function goToSpot(host: SpotHost, index: number, spot: SpotView): void {
  const page = host.document.pages[index];
  if (!page || !isBoardPage(host.document, page)) return;
  host.goToPage(index);
  host.showBoardSpot(spot);
}

/** A tap on a spot in the page sidebar: its picture goes there, its ribbon takes it off. */
export function spotAction(
  host: SpotHost,
  action: "go" | "remove",
  index: number,
  spot: BoardSpotMark,
): void {
  if (action === "go") {
    goToSpot(host, index, spot);
    return;
  }
  const page = host.document.pages[index];
  if (page?.spots?.some((s) => s.id === spot.id)) {
    host.applyCommand(new SetBoardSpot(page, spot.id, null));
  }
}
