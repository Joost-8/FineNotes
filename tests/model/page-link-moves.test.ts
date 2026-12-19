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
    const brackets = (path: string): boolean => path === "Lecture (1).notebook";
    expect(movePageLinks("([x](Lecture%20(1).notebook#page=3))", cover, brackets)).toBe(
      "([x](Lecture%20(1).notebook#page=4))",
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

describe("text typed after the pages moved", () => {
  it("keeps its words when the move is undone", () => {
    const { doc, history } = notebook();
    const box = doc.pages[0].textBoxes[0];
    history.push(doc, new AddPage(0, { ...blankPage("x"), id: "x" }));
    box.text += " and more, [[#page=2]]";
    history.undo(doc);
    expect(box.text).toBe("[[#page=3]] and more, [[#page=1]]");
    history.redo(doc);
    expect(box.text).toBe("[[#page=4]] and more, [[#page=2]]");
  });

  it("a link to a removed page is as it was after the undo", () => {
    const { doc, history, texts } = notebook();
    history.push(doc, new RemovePage(1));
    expect(texts()).toEqual(["[[#page=2]]"]);
    history.undo(doc);
    expect(texts()).toEqual(["[[#page=3]]", "#page=1"]);
  });
});

describe("a link to a page that was removed", () => {
  it("is its page's again after the undo, whatever was typed beside it", () => {
    const { doc, history } = notebook();
    const box = doc.pages[0].textBoxes[0];
    box.text = "[[#page=2]] [[#page=3]]";
    history.push(doc, new RemovePage(1));
    expect(box.text).toBe("[[#page=2]] [[#page=2]]");
    box.text += " typed";
    history.undo(doc);
    expect(box.text).toBe("[[#page=2]] [[#page=3]] typed");
  });
});

describe("links in other notes", () => {
  const pages = (...ids: string[]): Page[] => ids.map((id) => ({ ...blankPage(id), id }));
  const link = (text: string) => ({ note: "Lecture.md", text: `[[Physics.notebook${text}]]`, own });
  const texts = (moved: Map<{ text: string }, string>): string[] => [...moved.values()];

  it("are offered their page's new number, and are right once updated", () => {
    const order = new LinkedOrder();
    order.reset(pages("a", "b"));
    const first = [link("#page=1"), link("#page=2"), link("")];
    const moved = order.look(pages("x", "a", "b"), first);
    expect(texts(moved)).toEqual(["[[Physics.notebook#page=2]]", "[[Physics.notebook#page=3]]"]);
    order.updated(moved.keys());
    expect(order.holds(pages("x", "a", "b"))).toBe(true);
    // An undo of the pages moves them back.
    const back = order.look(pages("a", "b"), [link("#page=2"), link("#page=3")]);
    expect(texts(back)).toEqual(["[[Physics.notebook#page=1]]", "[[Physics.notebook#page=2]]"]);
  });

  it("still follow their page when pages move again before they are updated", () => {
    const order = new LinkedOrder();
    order.reset(pages("a", "b", "c"));
    const links = [link("#page=3")];
    order.look(pages("x", "a", "b", "c"), links);
    const second = order.look(pages("y", "x", "a", "b", "c"), links);
    expect(texts(second)).toEqual(["[[Physics.notebook#page=5]]"]);
    const undone = order.look(pages("x", "a", "b", "c"), links);
    expect(texts(undone)).toEqual(["[[Physics.notebook#page=4]]"]);
    expect(order.look(pages("a", "b", "c"), links).size).toBe(0);
  });

  it("to a removed page are right again after its undo, also when waiting", () => {
    const order = new LinkedOrder();
    order.reset(pages("a", "b", "c"));
    const links = [link("#page=2"), link("#page=3")];
    expect(texts(order.look(pages("a", "c"), links))).toEqual(["[[Physics.notebook#page=2]]"]);
    expect(order.look(pages("a", "b", "c"), links).size).toBe(0);
    order.look(pages("x", "a", "b", "c"), [links[0]]);
    expect(order.look(pages("x", "a", "c"), [links[0]]).size).toBe(0);
    expect(texts(order.look(pages("x", "a", "b", "c"), [links[0]]))).toEqual([
      "[[Physics.notebook#page=3]]",
    ]);
  });

  it("written meanwhile are right for the pages as they were then", () => {
    const order = new LinkedOrder();
    order.reset(pages("a", "b", "c"));
    order.look(pages("x", "a", "b", "c"), [link("#page=3")]);
    const both = order.look(pages("y", "x", "a", "b", "c"), [link("#page=3"), link("#page=2")]);
    expect(texts(both)).toEqual(["[[Physics.notebook#page=5]]", "[[Physics.notebook#page=3]]"]);
  });

  it("keep waiting when the notebook is read again, not when another is shown", () => {
    const order = new LinkedOrder();
    order.reset(pages("a"));
    const links = [link("#page=1")];
    order.look(pages("x", "a"), links);
    order.reset(pages("x", "a"), false);
    expect(texts(order.look(pages("y", "x", "a"), links))).toEqual(["[[Physics.notebook#page=3]]"]);
    order.reset(pages("a"));
    expect(order.look(pages("a"), links).size).toBe(0);
  });
});
