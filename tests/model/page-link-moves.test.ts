/** Links that name a page by number follow the page (src/model/page-link-moves.ts, discussion #530). */
import { describe, expect, it } from "vitest";
import { AddPage, RemovePage } from "../../src/model/commands";
import type { InkDocument, Page } from "../../src/model/document";
import { blankPage, emptyDocument } from "../../src/model/document";
import { History } from "../../src/model/history";
import { MovePage } from "../../src/model/page-commands";
import {
  LinkedOrder,
  followPages,
  movePageLinks,
  movedPageTarget,
  pageMoves,
} from "../../src/model/page-link-moves";

const own = (path: string): boolean => path === "" || path === "Physics.notebook";
/** A cover put in front of three pages. */
const cover = pageMoves(["a", "b", "c"], ["x", "a", "b", "c"]);

describe("which pages moved", () => {
  it("is every page whose number changed, and no page that went", () => {
    expect([...cover]).toEqual([
      [1, 2],
      [2, 3],
      [3, 4],
    ]);
    expect([...pageMoves(["a", "b", "c"], ["a", "c"])]).toEqual([[3, 2]]);
    expect(pageMoves(["a", "b"], ["a", "b", "c"]).size).toBe(0);
  });
});

describe("a link's target", () => {
  it.each([
    ["#page=3", "#page=4"],
    ["#Page 3", "#Page 4"],
    ["#p3", "#p4"],
    ["Physics.notebook#page=3", "Physics.notebook#page=4"],
    ["Physics.notebook#Page%203", "Physics.notebook#Page%204"],
  ])("%s becomes %s", (from, to) => expect(movedPageTarget(from, cover, own)).toBe(to));

  it.each(["#page=9", "#Krebs cycle", "Maths.notebook#page=3", "Physics.notebook", "#id=hw-3"])(
    "%s stays",
    (target) => expect(movedPageTarget(target, cover, own)).toBeNull(),
  );

  it("is left when it is a web address", () => {
    expect(movedPageTarget("https://x.org/a.pdf#page=3", cover, () => true)).toBeNull();
  });
});

describe("links in text", () => {
  it("move with the number their shown text ends in, as Copy link to page writes it", () => {
    expect(movePageLinks("See [[Physics.notebook#page=3|Physics, page 3]].", cover, own)).toBe(
      "See [[Physics.notebook#page=4|Physics, page 4]].",
    );
    expect(movePageLinks("[Physics, page 3](Physics.notebook#page=3)", cover, own)).toBe(
      "[Physics, page 4](Physics.notebook#page=4)",
    );
    expect(movePageLinks("[x](<Physics.notebook#Page 3>)", cover, own)).toBe(
      "[x](<Physics.notebook#Page 4>)",
    );
  });

  it("keep their own words, an embed's size, and everything that is no link", () => {
    expect(movePageLinks("![[Physics.notebook#page=1|300]]", cover, own)).toBe(
      "![[Physics.notebook#page=2|300]]",
    );
    expect(movePageLinks("[[#page=1|chapter 1]] page 1 #page=1", cover, own)).toBe(
      "[[#page=2|chapter 1]] page 1 #page=1",
    );
  });

  it("swap in one pass", () => {
    const swap = pageMoves(["a", "b"], ["b", "a"]);
    expect(movePageLinks("[[#page=1]] [[#page=2]]", swap, own)).toBe("[[#page=2]] [[#page=1]]");
  });
});

function notebook(): { doc: InkDocument; history: History; texts: () => string[] } {
  const doc = emptyDocument();
  doc.pages = ["a", "b", "c"].map((id): Page => ({ ...blankPage(id), id }));
  doc.pages[0].textBoxes.push({
    id: "t1",
    x: 0,
    y: 0,
    w: 100,
    text: "[[#page=3]]",
    color: "#000",
    fontSize: 16,
  });
  doc.pages[1].links = [{ id: "l1", strokes: ["s1"], target: "#page=1" }];
  const history = new History();
  history.follow = (before, after) => followPages(before, after, own);
  const all = (): Page[] => [...doc.pages].sort((x, y) => x.id.localeCompare(y.id));
  return {
    doc,
    history,
    texts: () =>
      all().flatMap((p) => [
        ...p.textBoxes.map((b) => b.text),
        ...(p.links ?? []).map((l) => l.target),
      ]),
  };
}

describe("a notebook's own links", () => {
  it("follow a cover put in front, and come back with one undo", () => {
    const { doc, history, texts } = notebook();
    history.push(doc, new AddPage(0, { ...blankPage("x"), id: "x" }));
    expect(texts()).toEqual(["[[#page=4]]", "#page=2"]);
    history.undo(doc);
    expect(texts()).toEqual(["[[#page=3]]", "#page=1"]);
    expect(history.canUndo()).toBe(false);
    history.redo(doc);
    expect(texts()).toEqual(["[[#page=4]]", "#page=2"]);
  });

  it("follow a page moved or one removed before it; a link to the removed page stays", () => {
    const { doc, history, texts } = notebook();
    history.push(doc, new MovePage(2, 0));
    expect(texts()).toEqual(["[[#page=1]]", "#page=2"]);
    history.undo(doc);
    history.push(doc, new RemovePage(2));
    expect(texts()).toEqual(["[[#page=3]]", "#page=1"]);
  });
});

describe("links in other notes", () => {
  const pages = (...ids: string[]): Page[] => ids.map((id) => ({ ...blankPage(id), id }));

  it("are offered what moved since they were last right", () => {
    const order = new LinkedOrder();
    order.reset(pages("a", "b"));
    const now = pages("x", "a", "b");
    expect(order.moves(now).size).toBe(2);
    order.settle(now, true);
    expect(order.moves(now).size).toBe(0);
    // Taken up: an undo moves them back.
    expect([...order.moves(pages("a", "b"))]).toEqual([
      [2, 1],
      [3, 2],
    ]);
  });

  it("are right again when a change they did not follow is undone", () => {
    const order = new LinkedOrder();
    order.reset(pages("a", "b"));
    order.settle(pages("x", "a", "b"), false);
    expect(order.holds(pages("x", "a", "b"))).toBe(true);
    // What was offered no longer holds, and nothing new is to be offered.
    expect(order.holds(pages("a", "b"))).toBe(false);
    expect(order.moves(pages("a", "b")).size).toBe(0);
  });
});
