/**
 * Export without annotations (FineNotes#387): the page as it was before
 * anyone wrote on it.
 */

import { describe, expect, it } from "vitest";
import { type Page, type Stroke, blankPage } from "../../src/model/document";
import { annotationsSwitch, hasAnnotations, withoutAnnotations } from "../../src/model/clean-page";

function stroke(id: string): Stroke {
  return { id, color: "#1a1a1a", size: 3, tool: "pen", pts: [1, 2, 0.5, 3, 4, 0.5] };
}

/** A lecture slide with ink, a highlight, a text box, a picture and the rest on it. */
function annotatedSlide(): Page {
  const page = blankPage("p1");
  page.backdrop = { kind: "pdf", path: "Lectures/Week 1.pdf", page: 4 };
  page.strokes.push(stroke("s1"), { ...stroke("s2"), tool: "highlighter" });
  page.textBoxes.push({ id: "t1", x: 10, y: 20, w: 200, text: "Note", fontSize: 16 } as never);
  page.images.push({ id: "i1", path: "Assets/fig.png", x: 0, y: 0, w: 50, h: 50 });
  page.tables = [{ id: "tb1" } as never];
  page.graphs = [{ id: "g1" } as never];
  page.equations = [{ id: "e1" } as never];
  page.connectors = [{ id: "c1" } as never];
  page.comments = [{ id: "m1" } as never];
  page.links = [{ id: "l1" } as never];
  page.tasks = [{ id: "k1" } as never];
  page.title = "Week 1";
  page.bookmarked = true;
  page.sections = [{ id: "sec1" } as never];
  page.regions = [{ id: "r1" } as never];
  return page;
}

describe("withoutAnnotations", () => {
  it("leaves the PDF page and drops everything written on it", () => {
    const page = annotatedSlide();
    const clean = withoutAnnotations(page);
    expect(clean.backdrop).toBe(page.backdrop);
    expect(clean.geometry).toBe(page.geometry);
    expect(clean.strokes).toEqual([]);
    expect(clean.textBoxes).toEqual([]);
    expect(clean.images).toEqual([]);
    for (const key of [
      "tables",
      "graphs",
      "equations",
      "connectors",
      "comments",
      "links",
      "tasks",
    ] as const) {
      expect(clean[key]).toBeUndefined();
    }
    expect(hasAnnotations(clean)).toBe(false);
  });

  it("keeps what names the page, so the export's outline stays", () => {
    const clean = withoutAnnotations(annotatedSlide());
    expect(clean.id).toBe("p1");
    expect(clean.title).toBe("Week 1");
    expect(clean.bookmarked).toBe(true);
    expect(clean.sections).toHaveLength(1);
    expect(clean.regions).toHaveLength(1);
  });

  it("never changes the page it was given", () => {
    const page = annotatedSlide();
    withoutAnnotations(page);
    expect(page.strokes).toHaveLength(2);
    expect(page.textBoxes).toHaveLength(1);
    expect(page.tables).toHaveLength(1);
  });

  it("hands back an untouched page itself", () => {
    const page = blankPage("p2");
    page.tables = [];
    expect(hasAnnotations(page)).toBe(false);
    expect(withoutAnnotations(page)).toBe(page);
  });

  it("finds any one kind of annotation on its own", () => {
    const kinds: Array<(page: Page) => void> = [
      (p) => p.strokes.push(stroke("s")),
      (p) => p.images.push({ id: "i", path: "a.png", x: 0, y: 0, w: 1, h: 1 }),
      (p) => p.textBoxes.push({ id: "t" } as never),
      (p) => (p.tables = [{ id: "t" } as never]),
      (p) => (p.graphs = [{ id: "g" } as never]),
      (p) => (p.equations = [{ id: "e" } as never]),
      (p) => (p.connectors = [{ id: "c" } as never]),
      (p) => (p.comments = [{ id: "m" } as never]),
      (p) => (p.links = [{ id: "l" } as never]),
      (p) => (p.tasks = [{ id: "k" } as never]),
    ];
    for (const add of kinds) {
      const page = blankPage("p");
      add(page);
      expect(hasAnnotations(page)).toBe(true);
    }
  });
});

describe("annotationsSwitch", () => {
  it("is offered only in a notebook with a PDF page", () => {
    const paper = [blankPage("p1"), blankPage("p2")];
    expect(annotationsSwitch(paper, { on: false })).toEqual({});
    const slide = blankPage("p3");
    slide.backdrop = { kind: "pdf", path: "Lectures/Week 1.pdf", page: 0 };
    const offered = annotationsSwitch([...paper, slide], { on: false });
    expect(offered.withoutAnnotations).toBe(false);
    expect(offered.setWithoutAnnotations).toBeTypeOf("function");
  });

  it("keeps the choice in the dialog's own state, not in settings", () => {
    const slide = blankPage("p1");
    slide.backdrop = { kind: "pdf", path: "Lectures/Week 1.pdf", page: 0 };
    const state = { on: false };
    annotationsSwitch([slide], state).setWithoutAnnotations?.(true);
    expect(state.on).toBe(true);
    // A new dialog starts with a new state: annotations on again.
    expect(annotationsSwitch([slide], { on: false }).withoutAnnotations).toBe(false);
  });
});
