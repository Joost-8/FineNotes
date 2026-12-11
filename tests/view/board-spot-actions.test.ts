import { describe, expect, it } from "vitest";
import type { Command } from "../../src/model/commands";
import type { InkDocument, Page } from "../../src/model/document";
import { blankPage, emptyDocument } from "../../src/model/document";
import { newBoardPage } from "../../src/model/board";
import type { SpotView } from "../../src/model/board-spots";
import { WRITING_SCALE } from "../../src/model/units";
import {
  type SpotHost,
  boardInView,
  goToSpot,
  spotAction,
  spotBookmarkedHere,
  toggleSpotHere,
} from "../../src/view/board-spot-actions";

/** A notebook of a page and a board, the view on the board at `view`. */
class FakeHost implements SpotHost {
  readonly document: InkDocument;
  currentPage = 1;
  view: SpotView | null = { x: 500, y: 400, zoom: 1 };
  readonly calls: string[] = [];

  constructor() {
    this.document = emptyDocument(1024);
    this.document.pages = [blankPage("p1"), newBoardPage("p2", undefined, true)];
  }

  get board(): Page {
    return this.document.pages[1];
  }

  boardSpot(): SpotView | null {
    return this.currentPage === 1 ? this.view : null;
  }

  visiblePageRect(): { x: number; y: number; w: number; h: number } {
    return { x: 0, y: 0, w: 1000 / WRITING_SCALE, h: 800 / WRITING_SCALE };
  }

  applyCommand(command: Command): void {
    command.apply(this.document);
    this.calls.push(`apply ${command.label}`);
  }

  goToPage(index: number): void {
    this.currentPage = index;
    this.calls.push(`page ${index}`);
  }

  showBoardSpot(spot: SpotView): void {
    this.view = { ...spot };
    this.calls.push(`spot ${spot.x},${spot.y},${spot.zoom}`);
  }
}

describe("the bookmark on a board", () => {
  it("bookmarks the spot in view, and then reads as bookmarked", () => {
    const host = new FakeHost();
    expect(spotBookmarkedHere(host)).toBe(false);
    expect(toggleSpotHere(host)).toBe(true);
    expect(host.board.spots).toEqual([{ id: "bs1", x: 500, y: 400, zoom: 1 }]);
    expect(spotBookmarkedHere(host)).toBe(true);
  });

  it("takes off the spot in view, a little moved, and keeps the others", () => {
    const host = new FakeHost();
    toggleSpotHere(host);
    host.view = { x: 3000, y: 3000, zoom: 2 };
    toggleSpotHere(host);
    expect(host.board.spots).toHaveLength(2);
    host.view = { x: 510, y: 395, zoom: 1.05 };
    toggleSpotHere(host);
    expect(host.board.spots?.map((s) => s.id)).toEqual(["bs2"]);
  });

  it("does nothing off a board", () => {
    const host = new FakeHost();
    host.currentPage = 0;
    expect(boardInView(host)).toBeNull();
    expect(toggleSpotHere(host)).toBe(false);
    expect(host.calls).toEqual([]);
  });

  it("goes to a spot: to its board, then the spot", () => {
    const host = new FakeHost();
    host.currentPage = 0;
    goToSpot(host, 1, { x: 10, y: 20, zoom: 2 });
    expect(host.calls).toEqual(["page 1", "spot 10,20,2"]);
    goToSpot(host, 0, { x: 1, y: 1, zoom: 1 });
    expect(host.calls).toHaveLength(2);
  });

  it("a sidebar tap goes there or takes the spot off, once", () => {
    const host = new FakeHost();
    toggleSpotHere(host);
    const spot = host.board.spots?.[0];
    if (!spot) throw new Error("no spot");
    host.calls.length = 0;
    spotAction(host, "go", 1, spot);
    expect(host.calls).toEqual(["page 1", "spot 500,400,1"]);
    spotAction(host, "remove", 1, spot);
    expect(host.board.spots).toBeUndefined();
    const applied = host.calls.length;
    spotAction(host, "remove", 1, spot);
    expect(host.calls).toHaveLength(applied);
  });
});
