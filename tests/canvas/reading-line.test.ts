/**
 * The Contents tab's reading line (`src/canvas/reading-line.ts`): on a board a
 * heading the pane has just been taken to is the one marked as being read.
 */

import { describe, expect, it } from "vitest";
import { boardScrollToCentre } from "../../src/canvas/page-layout";
import { BOARD_READING_SLACK_PX, readingPointY } from "../../src/canvas/reading-line";
import { type ContentsEntry, currentContentsEntry } from "../../src/model/contents";
import type { PageSection } from "../../src/model/document";

function heading(title: string, y: number): ContentsEntry {
  const section = { id: `c-${title}`, x: 100, y, title } as PageSection;
  return { index: 0, title, section, level: 2 };
}

describe("readingPointY", () => {
  it("is a third of the way down on a page", () => {
    expect(readingPointY({ y: 300, h: 900 }, false, 1)).toBe(600);
  });

  it("is the middle of what shows on a board, with a little slack", () => {
    expect(readingPointY({ y: 300, h: 900 }, true, 1)).toBe(750 + BOARD_READING_SLACK_PX);
    expect(readingPointY({ y: 300, h: 900 }, true, 2)).toBe(750 + BOARD_READING_SLACK_PX / 2);
  });

  it("copes with a scale of nothing", () => {
    expect(Number.isFinite(readingPointY({ y: 0, h: 100 }, true, 0))).toBe(true);
  });
});

describe("going to a heading on a board", () => {
  const entries = [heading("Test again", 100), heading("What is up", 1500)];
  const scale = 0.8;
  const pane = { w: 1500, h: 1100 };

  /** The page y of the pane's top and its height, after centring on `y`. */
  function seenAfterGoingTo(y: number): { y: number; h: number } {
    const at = boardScrollToCentre({ x: 400, y }, scale, pane.w, pane.h);
    return { y: at.y / scale, h: pane.h / scale };
  }

  it("marks the heading it went to, for each heading in turn", () => {
    for (const [i, entry] of entries.entries()) {
      const seen = seenAfterGoingTo(entry.section?.y ?? 0);
      const reading = readingPointY(seen, true, scale);
      expect(currentContentsEntry(entries, 0, reading)).toBe(i);
    }
  });

  it("did not, with the page's third-down line (what the Contents tab showed)", () => {
    const seen = seenAfterGoingTo(1500);
    const old = seen.y + seen.h / 3;
    expect(currentContentsEntry(entries, 0, old)).toBe(0);
  });

  it("does not mark a heading that is still well below the middle", () => {
    const seen = seenAfterGoingTo(100);
    const reading = readingPointY(seen, true, scale);
    expect(currentContentsEntry(entries, 0, reading)).toBe(0);
    expect(reading).toBeLessThan(1500);
  });
});
