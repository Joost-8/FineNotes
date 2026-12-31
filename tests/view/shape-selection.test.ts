import { describe, expect, it, vi } from "vitest";
import { emptyDocument, type Stroke } from "../../src/model/document";
import { History } from "../../src/model/history";

vi.mock("obsidian", () => import("./fake-obsidian"));
const { InkSurface } = await import("../../src/view/ink-surface");

/** `on`: the lasso's "Shapes move with their content" (FineNotes#643). */
function fixture(on = false) {
  const doc = emptyDocument();
  const page = doc.pages[0];
  const rect: Stroke = {
    id: "s1",
    tool: "pen",
    size: 2,
    color: "#000000",
    shape: "rect",
    pts: [0, 0, 0.5, 300, 0, 0.5, 300, 200, 0.5, 0, 200, 0.5, 0, 0, 0.5],
  };
  const ink: Stroke = {
    id: "s2",
    tool: "pen",
    size: 2,
    color: "#000000",
    pts: [40, 40, 0.5, 80, 60, 0.5],
  };
  const inner = {
    ...rect,
    id: "s3",
    pts: [90, 90, 0.5, 130, 90, 0.5, 130, 120, 0.5, 90, 120, 0.5, 90, 90, 0.5],
  };
  const text = { id: "t1", x: 80, y: 50, w: 80, text: "Loose", color: "#000000", fontSize: 14 };
  const label = { ...text, id: "t2", text: "Label", onShape: rect.id };
  page.strokes.push(ink, rect, inner);
  page.textBoxes.push(text, label);
  const selection = { pageId: page.id, strokes: [rect], images: [], textBoxes: [] };
  const history = new History();
  let strokeId = 3;
  let textId = 2;
  const s = Object.assign(Object.create(InkSurface.prototype) as object, {
    doc,
    history,
    callbacks: {},
    strokeIndex: {
      near: () => new Set(page.strokes.map((stroke) => stroke.id)),
      get: (id: string) => page.strokes.find((stroke) => stroke.id === id),
      refreshPages: vi.fn(),
    },
    selection,
    toolState: {
      tool: "select",
      lassoMode: "rect",
      lassoFilter: { handwriting: on, textBoxes: on, shapeContent: on },
    },
    select: (pageId: string, elements: object): void => {
      Object.assign(s, { selection: { pageId, ...elements } });
    },
    tapParkedText: () => false,
    tapWithHeldText: () => false,
    tapConnector: () => false,
    deselectImage: vi.fn(),
    groupBounds: () => ({ minX: 0, minY: 0, maxX: 300, maxY: 200 }),
    boxForPage: () => null,
    boardLayers: { editable: () => true },
    textBoxInputs: new Map(),
    textBoxCoverOf: (_page: string, box: { x: number; y: number; w: number }) => ({
      ...box,
      h: 20,
    }),
    startPress: vi.fn(),
    clearSelection: (): void => {
      Object.assign(s, { selection: null });
    },
    changed: vi.fn(),
    renderDry: vi.fn(),
    syncTextBoxes: vi.fn(),
    strokeIds: { next: () => `s${++strokeId}` },
    textBoxIds: { next: () => `t${++textId}` },
  });
  const run = (method: string, ...args: unknown[]): unknown =>
    (s as Record<string, (...args: unknown[]) => unknown>)[method].apply(s, args);
  return { s, run, doc, page, history, selection, ink, rect, inner, text, label };
}

describe("a shape selected on its own, its content left behind", () => {
  it("drags only the outline and its attached label with One item", () => {
    const { s, run, rect, label } = fixture();
    s.toolState.lassoMode = "single";
    run("pickStart", { index: 0 }, { x: 0, y: 40 });
    expect(s).toMatchObject({ groupDrag: { selection: { strokes: [rect], textBoxes: [label] } } });
  });
  it("leaves enclosed writing, nested shapes and loose text in place on delete and undo", () => {
    const { run, doc, page, history, ink, rect, inner, text, label } = fixture();
    run("tapSelect", { index: 0 }, { x: 0, y: 40 }, 4);
    expect(run("removeSelection", "Delete")).toBe(true);
    expect(page.strokes).toEqual([ink, inner]);
    expect(page.textBoxes).toEqual([text]);
    history.undo(doc);
    expect(page.strokes).toContain(rect);
    expect(page.textBoxes).toContain(label);
  });
  it("ties only the copied label to the copied outline", () => {
    const { run, page, selection } = fixture();
    run("copyInPlace", selection);
    expect(page.strokes).toHaveLength(4);
    expect(page.textBoxes).toHaveLength(3);
    expect(page.textBoxes[2].onShape).toBe(page.strokes[3].id);
  });
  it("keeps explicitly lassoed handwriting and text", () => {
    const { run, page, selection, ink, text, inner } = fixture();
    run("copyInPlace", { ...selection, strokes: [...selection.strokes, ink], textBoxes: [text] });
    expect(page.strokes).toHaveLength(5);
    expect(page.strokes[4].pts).toEqual(ink.pts);
    expect(page.strokes).toContain(inner);
    expect(page.textBoxes[2].text).toBe(text.text);
  });
});

describe("a shape selected on its own, its content with it", () => {
  it("drags what is written in it, and stays the one thing selected", () => {
    const { s, run, rect, ink, inner, text, label } = fixture(true);
    s.toolState.lassoMode = "single";
    run("pickStart", { index: 0 }, { x: 0, y: 40 });
    expect(s).toMatchObject({
      groupDrag: {
        own: { strokes: [rect], textBoxes: [] },
        selection: { strokes: [ink, rect, inner], textBoxes: [text, label] },
      },
    });
  });
  it("is deleted with its content, and one undo brings all of it back in its place", () => {
    const { run, doc, page, history } = fixture(true);
    const before = structuredClone(page);
    run("tapSelect", { index: 0 }, { x: 0, y: 40 }, 4);
    expect(run("removeSelection", "Delete")).toBe(true);
    expect(page.strokes).toEqual([]);
    expect(page.textBoxes).toEqual([]);
    history.undo(doc);
    expect(page).toEqual(before);
    expect(history.canUndo()).toBe(false);
  });
  it("is copied with its content, which the copy carries and the original keeps", () => {
    const { run, page, selection } = fixture(true);
    const copy = run("copyInPlace", selection) as Record<"own" | "all", typeof selection>;
    expect(page.strokes).toHaveLength(6);
    expect(page.textBoxes).toHaveLength(4);
    expect(copy.own.strokes).toEqual([page.strokes[4]]);
    expect(copy.own.textBoxes).toEqual([]);
    expect(copy.all.strokes).toEqual(page.strokes.slice(3));
    expect(copy.all.textBoxes).toEqual(page.textBoxes.slice(2));
    const ids = (sel: unknown): string[] =>
      (run("withContent", sel) as typeof selection).strokes.map((stroke) => stroke.id);
    expect(ids(copy.own).sort()).toEqual(copy.all.strokes.map((stroke) => stroke.id).sort());
    expect(ids(selection).sort()).toEqual(["s1", "s2", "s3"]);
  });
  it("takes all of a lasso round everything, once", () => {
    const { run, page, selection } = fixture(true);
    const all = { ...selection, strokes: [...page.strokes], textBoxes: [...page.textBoxes] };
    run("copyInPlace", all);
    expect(page.strokes).toHaveLength(6);
    expect(page.textBoxes).toHaveLength(4);
  });
});
