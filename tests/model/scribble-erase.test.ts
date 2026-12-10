/**
 * `src/model/scribble-erase.ts` — Scribble to erase undoes in two steps, as
 * in Goodnotes (FineNotes#485): first the erased ink comes back with the
 * scribble left as ink, then the scribble goes.
 */

import { describe, expect, it } from "vitest";
import { type InkDocument, type Stroke, blankPage, emptyDocument } from "../../src/model/document";
import { History } from "../../src/model/history";
import { scribbleEraseSteps } from "../../src/model/scribble-erase";

function stroke(id: string): Stroke {
  return { id, color: "#000", size: 2, tool: "pen", pts: [0, 0, 0.5, 10, 0, 0.5] };
}

function docWith(...strokes: Stroke[]): InkDocument {
  const doc = emptyDocument();
  doc.pages = [{ ...blankPage("p1"), strokes }];
  return doc;
}

const ids = (doc: InkDocument): string[] => doc.pages[0].strokes.map((s) => s.id);

function scribbleOver(doc: InkDocument, history: History, erased: string[]): Stroke {
  const scribble = stroke("s");
  const steps = scribbleEraseSteps(
    doc.pages[0],
    scribble,
    new Set(erased),
    null,
    "Scribble to erase",
  );
  for (const step of steps) history.push(doc, step);
  return scribble;
}

describe("scribbleEraseSteps", () => {
  it("erases what it covers and leaves no scribble on the page", () => {
    const doc = docWith(stroke("a"), stroke("b"), stroke("c"));
    scribbleOver(doc, new History(), ["a", "c"]);
    expect(ids(doc)).toEqual(["b"]);
  });

  it("first Undo restores the erased ink and keeps the scribble as ink", () => {
    const doc = docWith(stroke("a"), stroke("b"));
    const history = new History();
    const scribble = scribbleOver(doc, history, ["a"]);

    history.undo(doc);
    expect(ids(doc)).toEqual(["a", "b", "s"]);
    expect(doc.pages[0].strokes[2]).toBe(scribble);
  });

  it("second Undo removes the scribble, back to before it was drawn", () => {
    const doc = docWith(stroke("a"), stroke("b"));
    const history = new History();
    scribbleOver(doc, history, ["a"]);

    history.undo(doc);
    history.undo(doc);
    expect(ids(doc)).toEqual(["a", "b"]);
    expect(history.canUndo()).toBe(false);
  });

  it("redoes in the same two steps", () => {
    const doc = docWith(stroke("a"), stroke("b"));
    const history = new History();
    scribbleOver(doc, history, ["a"]);
    history.undo(doc);
    history.undo(doc);

    history.redo(doc);
    expect(ids(doc)).toEqual(["a", "b", "s"]);
    history.redo(doc);
    expect(ids(doc)).toEqual(["b"]);
  });

  it("names the erase step, so Undo says what it takes back", () => {
    const doc = docWith(stroke("a"));
    const [, erase] = scribbleEraseSteps(
      doc.pages[0],
      stroke("s"),
      new Set(["a"]),
      null,
      "Scribble to erase",
    );
    expect(erase.label).toBe("Scribble to erase");
  });

  it("does not change the set of erased ids it was given", () => {
    const doc = docWith(stroke("a"));
    const erased = new Set(["a"]);
    scribbleEraseSteps(doc.pages[0], stroke("s"), erased, null, "x");
    expect([...erased]).toEqual(["a"]);
  });
});
