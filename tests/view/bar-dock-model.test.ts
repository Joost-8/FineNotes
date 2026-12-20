import { describe, expect, it } from "vitest";
import {
  type BarDock,
  type Box,
  DEFAULT_BAR_DOCK,
  barMenuSide,
  dockCandidate,
  isBarUpright,
  onCaretStrip,
  menuPlace,
  menuRoom,
  menuAnchor,
  pageArea,
  parseBarDock,
  pillAfterBarMove,
  sideLift,
  uprightButtonSize,
} from "../../src/view/bar-dock-model";
import { PILL_DOCKS, dockPlace } from "../../src/view/pill-dock-model";

/** An iPad in landscape: the view 1180 wide, its page body ending at 760. */
const view = { left: 0, right: 1180, bottom: 760 };
/** The bar at each edge, as styles.css lays it out: 57 px thick. */
const BARS: Record<BarDock, Box> = {
  top: { left: 0, top: 0, right: 1180, bottom: 57 },
  bottom: { left: 0, top: 703, right: 1180, bottom: 760 },
  left: { left: 0, top: 0, right: 57, bottom: 760 },
  right: { left: 1123, top: 0, right: 1180, bottom: 760 },
};

const overlaps = (a: Box, b: Box): boolean =>
  a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

describe("reading a stored place", () => {
  it("keeps a known place and reads anything else as the top", () => {
    for (const dock of PILL_DOCKS) expect(parseBarDock(dock)).toBe(dock);
    expect(DEFAULT_BAR_DOCK).toBe("top");
    for (const raw of [undefined, null, "", "middle", 3, { dock: "left" }, "toString"]) {
      expect(parseBarDock(raw)).toBe("top");
    }
  });
});

describe("the page area", () => {
  it("is the view less the bar's side, a gap clear of the bar", () => {
    expect(pageArea("top", BARS.top, view, 8, 0, 300)).toEqual({
      left: 0,
      top: 65,
      right: 1180,
      bottom: 760,
    });
    expect(pageArea("bottom", BARS.bottom, view, 8, 0, 300)).toEqual({
      left: 0,
      top: 8,
      right: 1180,
      bottom: 703,
    });
    expect(pageArea("left", BARS.left, view, 8, 0, 300)).toEqual({
      left: 57,
      top: 8,
      right: 1180,
      bottom: 760,
    });
    expect(pageArea("right", BARS.right, view, 8, 0, 300)).toEqual({
      left: 0,
      top: 8,
      right: 1123,
      bottom: 760,
    });
  });

  it("ends above the keyboard, which covers a bar along the bottom", () => {
    const keyboard = { left: 0, right: 1180, bottom: 420 };
    expect(pageArea("bottom", BARS.bottom, keyboard, 8, 0, 300).bottom).toBe(420);
    expect(pageArea("top", BARS.top, keyboard, 8, 0, 300).bottom).toBe(420);
  });

  it("runs inside the view's padding, as the page does", () => {
    const padded = { left: 12, right: 1168, bottom: 760 };
    expect(pageArea("top", BARS.top, padded, 8, 0, 300)).toEqual({
      left: 12,
      top: 65,
      right: 1168,
      bottom: 760,
    });
    expect(pageArea("left", BARS.left, padded, 8, 0, 300).right).toBe(1168);
    expect(pageArea("right", BARS.right, padded, 8, 0, 300).left).toBe(12);
  });

  it("starts below the PDF tab strip, wherever the bar is", () => {
    // The strip under a top bar (57 px) ends at 101; at a side or under a
    // bottom bar it is the view's first row, ending at 44.
    expect(pageArea("top", BARS.top, { ...view, top: 101 }, 8, 0, 300).top).toBe(109);
    expect(pageArea("bottom", BARS.bottom, { ...view, top: 44 }, 8, 0, 300).top).toBe(52);
    expect(pageArea("left", BARS.left, { ...view, top: 44 }, 8, 0, 300).top).toBe(52);
    expect(pageArea("right", BARS.right, { ...view, top: 44 }, 8, 0, 300).top).toBe(52);
    // Folded away (no height): as if it were not there.
    expect(pageArea("top", BARS.top, { ...view, top: 0 }, 8, 0, 300).top).toBe(65);
  });

  it("keeps clear of a panel docked at the page's left, beside a bar at the left too", () => {
    expect(pageArea("top", BARS.top, view, 8, 320, 300).left).toBe(320);
    expect(pageArea("left", BARS.left, view, 8, 320, 300).left).toBe(377);
    // A pill that would not fit beside the panel may cover it, never the bar.
    expect(
      pageArea("left", BARS.left, { left: 0, right: 600, bottom: 760 }, 8, 320, 400).left,
    ).toBe(200);
    expect(
      pageArea("left", BARS.left, { left: 0, right: 400, bottom: 760 }, 8, 320, 400).left,
    ).toBe(57);
  });

  it("keeps clear of a panel docked at the page's right (search sidebar), and both sides together", () => {
    const rightOnly = pageArea("top", BARS.top, view, 8, 0, 420, 320);
    expect(rightOnly.left).toBe(0);
    expect(rightOnly.right).toBe(860);
    const placed = dockPlace("top", rightOnly, 420, 46, 8);
    expect(placed.left + 420).toBeLessThanOrEqual(860);
    // Beside a bar at the right edge too.
    expect(pageArea("right", BARS.right, view, 8, 0, 300, 320).right).toBe(803);
    // Both left and right sidebars open with enough room.
    const both = pageArea("top", BARS.top, view, 8, 300, 420, 320);
    expect(both.left).toBe(300);
    expect(both.right).toBe(860);
    // When both sidebars would squeeze the pill narrower than pillWidth, scale both evenly.
    const tight = pageArea("top", BARS.top, { left: 0, right: 800, bottom: 760 }, 8, 300, 500, 300);
    expect(tight.right - tight.left).toBeCloseTo(500, 5);
    expect(tight.left).toBeCloseTo(150, 5);
    expect(tight.right).toBeCloseTo(650, 5);
  });

  it("never lets the pill rest on the bar, in any of the sixteen pairs", () => {
    const pills = { horizontal: { width: 420, height: 46 }, upright: { width: 46, height: 420 } };
    for (const bar of PILL_DOCKS) {
      for (const pill of PILL_DOCKS) {
        const size = pill === "left" || pill === "right" ? pills.upright : pills.horizontal;
        const area = pageArea(bar, BARS[bar], view, 8, 0, size.width);
        const at = dockPlace(pill, area, size.width, size.height, 8);
        const box = { ...at, right: at.left + size.width, bottom: at.top + size.height };
        expect(overlaps(box, BARS[bar]), `bar ${bar}, pill ${pill}`).toBe(false);
        // …and stays inside the view.
        expect(box.left).toBeGreaterThanOrEqual(0);
        expect(box.right).toBeLessThanOrEqual(view.right);
        expect(box.top).toBeGreaterThanOrEqual(0);
        expect(box.bottom).toBeLessThanOrEqual(view.bottom);
      }
    }
  });

  it("puts a pill at the bar's own edge right beside the bar", () => {
    const below = dockPlace("top", pageArea("top", BARS.top, view, 8, 0, 420), 420, 46, 8);
    expect(below.top).toBe(65);
    const above = dockPlace("bottom", pageArea("bottom", BARS.bottom, view, 8, 0, 420), 420, 46, 8);
    expect(above.top + 46).toBe(695);
    const beside = dockPlace("left", pageArea("left", BARS.left, view, 8, 0, 46), 46, 420, 8);
    expect(beside.left).toBe(65);
    const besideRight = dockPlace(
      "right",
      pageArea("right", BARS.right, view, 8, 0, 46),
      46,
      420,
      8,
    );
    expect(besideRight.left + 46).toBe(1115);
  });
});

describe("the pill when the bar moves", () => {
  it("goes with the bar when it rested by it", () => {
    expect(pillAfterBarMove("top", "top", "left")).toBe("left");
    expect(pillAfterBarMove("bottom", "bottom", "top")).toBe("top");
  });

  it("stays where the user put it otherwise, beside the bar should the bar come there", () => {
    expect(pillAfterBarMove("bottom", "top", "left")).toBe("bottom");
    expect(pillAfterBarMove("left", "top", "left")).toBe("left");
  });

  it("does not move when the bar comes back to its own edge", () => {
    for (const pill of PILL_DOCKS) expect(pillAfterBarMove(pill, "top", "top")).toBe(pill);
  });
});

describe("the bar at each edge", () => {
  it("stands upright only at the sides", () => {
    expect(PILL_DOCKS.filter(isBarUpright)).toEqual(["left", "right"]);
  });

  it("opens its menus toward the page", () => {
    expect(barMenuSide("top")).toBe("down");
    expect(barMenuSide("bottom")).toBe("up");
    expect(barMenuSide("left")).toBe("right");
    expect(barMenuSide("right")).toBe("left");
  });
});

describe("a menu opened from a bar button", () => {
  const room = { width: 1180, height: 820 };
  const size = { width: 300, height: 400 };
  const button = (left: number, top: number): Box => ({
    left,
    top,
    right: left + 44,
    bottom: top + 44,
  });

  it("hangs below a button on the top bar, along either edge", () => {
    expect(menuPlace("down", button(100, 10), size, room, "start", 6, 8)).toEqual({
      left: 100,
      top: 60,
    });
    expect(menuPlace("down", button(1100, 10), size, room, "end", 6, 8)).toEqual({
      left: 844,
      top: 60,
    });
  });

  it("rises above a button on the bottom bar", () => {
    expect(menuPlace("up", button(100, 760), size, room, "start", 6, 8)).toEqual({
      left: 100,
      top: 354,
    });
  });

  it("opens beside a button on an upright bar, level with it", () => {
    expect(menuPlace("right", button(6, 100), size, room, "start", 6, 8)).toEqual({
      left: 56,
      top: 100,
    });
    expect(menuPlace("left", button(1130, 100), size, room, "end", 6, 8)).toEqual({
      left: 824,
      top: 100,
    });
  });

  it("slides up beside a low button, to stay on screen", () => {
    expect(menuPlace("right", button(6, 700), size, room, "start", 6, 8).top).toBe(412);
  });

  it("turns to the other side only when its own has no room", () => {
    // Below a bottom-bar button there is no room either: it stays above.
    expect(
      menuPlace("up", button(100, 760), { width: 300, height: 900 }, room, "start", 6, 8).top,
    ).toBe(8);
    // A top-bar button low in a short window: above, where there is room.
    expect(menuPlace("down", button(100, 600), size, room, "start", 6, 8).top).toBe(194);
    // An upright bar at the left of a narrow window: the menu goes where it fits.
    expect(menuPlace("left", button(6, 100), size, room, "start", 6, 8).left).toBe(56);
  });

  it("is never off the window's edges", () => {
    const narrow = { width: 280, height: 300 };
    const at = menuPlace("right", button(6, 100), size, narrow, "start", 6, 8);
    expect(at).toEqual({ left: 8, top: 8 });
  });

  it("has room to the window's edge on its side, or the whole window beside", () => {
    expect(menuRoom("down", button(100, 10), room, 6, 8)).toBe(752);
    expect(menuRoom("up", button(100, 760), room, 6, 8)).toBe(746);
    expect(menuRoom("right", button(6, 400), room, 6, 8)).toBe(804);
    expect(menuRoom("left", button(1130, 400), room, 6, 8)).toBe(804);
  });
});

describe("which way a menu opens from a button", () => {
  const button = { left: 1133, top: 700, right: 1177, bottom: 744 };
  const inBar = (dock: string | null, bar: Box) => ({
    getBoundingClientRect: () => button,
    closest: (selector: string) =>
      selector === ".goodobsidian-toolbar"
        ? { getAttribute: () => dock, getBoundingClientRect: () => bar }
        : null,
  });

  it("opens toward the page from a bar button, from the bar's own edge", () => {
    expect(menuAnchor(inBar("right", BARS.right))).toEqual({
      side: "left",
      box: { ...button, left: 1123 },
    });
    expect(menuAnchor(inBar("bottom", BARS.bottom))).toEqual({
      side: "up",
      box: { ...button, top: 703 },
    });
    expect(menuAnchor(inBar("left", BARS.left))).toEqual({
      side: "right",
      box: { ...button, right: 57 },
    });
  });

  it("hangs from the button itself under the bar along the top", () => {
    expect(menuAnchor(inBar("top", BARS.top))).toEqual({ side: "down", box: button });
    expect(menuAnchor(inBar(null, BARS.top))).toEqual({ side: "down", box: button });
  });

  it("opens down from anything else, a page sidebar button say", () => {
    expect(menuAnchor({ getBoundingClientRect: () => button, closest: () => null })).toEqual({
      side: "down",
      box: button,
    });
  });
});

describe("an upright bar too tall for its room", () => {
  it("keeps full-size buttons while they fit", () => {
    expect(uprightButtonSize(700, 640, 100)).toBe(48);
    expect(uprightButtonSize(700, 700, 100)).toBe(48);
  });

  it("shrinks only the buttons, in proportion, so they fit", () => {
    // 20 buttons of 48 and 100 px of gaps and padding in a 960 px bar.
    const size = uprightButtonSize(960, 1060, 100);
    expect(size).toBe(43);
    expect(20 * size + 100).toBeLessThanOrEqual(960);
  });

  it("stops at the smallest size, where the bar scrolls instead", () => {
    expect(uprightButtonSize(400, 980, 100)).toBe(40);
    expect(uprightButtonSize(50, 980, 100)).toBe(40);
    expect(uprightButtonSize(50, 90, 100)).toBe(40);
  });
});

describe("a popover beside an upright pill", () => {
  it("hangs centred on its button when there is room", () => {
    expect(sideLift(300, 200, 8, 700)).toBe(0);
    expect(sideLift(100, 180, 8, 400, 60)).toBe(50);
    expect(sideLift(100, 330, 8, 367, 60)).toBe(102);
    expect(sideLift(100, 400, 8, 367, 60)).toBe(108);
  });

  it("comes down to the page area's top rather than leave the view (Joost's iPad)", () => {
    // The text style list, 332 tall, beside a button 39 px from the view's top.
    expect(sideLift(39, 332, 8, 700)).toBe(135);
    expect(39 + 135 - 332 / 2).toBe(8);
  });

  it("goes up to clear the bottom, and keeps its top inside when it is taller than the room", () => {
    expect(sideLift(650, 200, 8, 700)).toBe(-50);
    expect(sideLift(300, 900, 8, 700)).toBe(158);
  });
});

describe("a popover under the pill in a narrow pane (FineNotes#210)", () => {
  // iPad Split View: a pane 375 wide, the pen's ⌄ 60 px from its left edge,
  // the pen settings page 320 wide. The same sum slides it sideways.
  it("slides right until its left edge is inside the pane", () => {
    const shift = sideLift(60, 320, 8, 375 - 8);
    expect(60 + shift - 320 / 2).toBe(8);
  });

  it("gives the same answer when run again, whatever slide it had before", () => {
    // Worked out from where it rests (centred on its button), never from
    // where an earlier slide left it, so the menu's second page lands alike.
    expect(sideLift(60, 320, 8, 367)).toBe(sideLift(60, 320, 8, 367));
    expect(sideLift(60, 240, 8, 367)).toBe(68);
    expect(sideLift(60, 320, 8, 367)).toBe(108);
  });

  it("keeps a popover wider than the pane against its left edge", () => {
    expect(60 + sideLift(60, 400, 8, 367) - 400 / 2).toBe(8);
  });
});

describe("dockCandidate", () => {
  const host = { left: 0, top: 0, right: 1000, bottom: 800 };

  it("stays on the current edge for small movements along the middle of the bar", () => {
    expect(dockCandidate(525, 40, host, "top", 500, 40)).toBe("top");
    expect(dockCandidate(440, 40, host, "top", 500, 40)).toBe("top");
    expect(dockCandidate(560, 760, host, "bottom", 500, 760)).toBe("bottom");
    expect(dockCandidate(40, 460, host, "left", 40, 400)).toBe("left");
  });

  it("picks left or right only when dragged near those edges from top or bottom", () => {
    expect(dockCandidate(120, 40, host, "top", 500, 40)).toBe("left");
    expect(dockCandidate(880, 40, host, "top", 500, 40)).toBe("right");
    expect(dockCandidate(120, 760, host, "bottom", 500, 760)).toBe("left");
    expect(dockCandidate(880, 760, host, "bottom", 500, 760)).toBe("right");
  });

  it("picks opposite edge when dragged across the pane", () => {
    expect(dockCandidate(500, 720, host, "top", 500, 40)).toBe("bottom");
    expect(dockCandidate(500, 80, host, "bottom", 500, 760)).toBe("top");
    expect(dockCandidate(900, 400, host, "left", 40, 400)).toBe("right");
    expect(dockCandidate(100, 400, host, "right", 960, 400)).toBe("left");
  });

  it("picks top or bottom when dragged near those edges from left or right", () => {
    expect(dockCandidate(40, 120, host, "left", 40, 400)).toBe("top");
    expect(dockCandidate(40, 680, host, "left", 40, 400)).toBe("bottom");
    expect(dockCandidate(960, 120, host, "right", 960, 400)).toBe("top");
    expect(dockCandidate(960, 680, host, "right", 960, 400)).toBe("bottom");
  });
});

describe("onCaretStrip", () => {
  const box = { right: 58, bottom: 58 };
  it("is the right edge on a level bar and the bottom edge on an upright one", () => {
    expect(onCaretStrip("top", box, 52, 20, 22)).toBe(true);
    expect(onCaretStrip("top", box, 20, 52, 22)).toBe(false);
    expect(onCaretStrip("left", box, 20, 52, 22)).toBe(true);
    expect(onCaretStrip("right", box, 52, 20, 22)).toBe(false);
  });
});
