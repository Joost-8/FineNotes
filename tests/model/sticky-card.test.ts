import { describe, expect, it } from "vitest";
import {
  readCard,
  writeCard,
  cardFrame,
  cardRuns,
  splitCardPaste,
} from "../../src/model/sticky-card";
describe("Sticky Cards", () => {
  it("leaves ordinary text, pins and unrelated invisible separators alone", () => {
    for (const text of ["**Title**", "📌 Note", "\u2063ordinary text", ""])
      expect(readCard(text)).toBeNull();
  });
  it("reads existing cards, preserving glosses and whitespace", () => {
    const raw = "\u2063**Orbit: Moon** (Path)\n  **Moon**\n\n==Earth==\n";
    const data = readCard(raw);
    expect(data?.title).toBe("Orbit: Moon (Path)");
    expect(writeCard(data!.title, data!.body)).toBe(raw);
  });
  it("round trips empty and titleless cards", () => {
    for (const body of ["", "Hello\nWorld"])
      expect(readCard(writeCard("", body))).toEqual({ title: "", body });
  });
  it("pastes headings and existing cards without flattening the body", () => {
    expect(splitCardPaste("# Moon\r\n**Earth**\r\nPath")).toEqual({
      title: "Moon",
      body: "**Earth**\nPath",
    });
    expect(splitCardPaste(writeCard("Orbit", "Body"))).toEqual({ title: "Orbit", body: "Body" });
  });
  it("keeps new cards on the page", () => {
    expect(cardFrame({ width: 500, height: 500 }, { x: 491, y: 499 })).toEqual({
      x: 240,
      y: 352,
      w: 260,
      h: 148,
    });
    expect(cardFrame({ width: 140, height: 90 }, { x: -1, y: -1 })).toEqual({
      x: 0,
      y: 0,
      w: 140,
      h: 90,
    });
  });
  it("renders only known inline marks, keeping HTML literal", () => {
    expect(cardRuns("**B** *i* ==hi== <b>").map((run) => run.tag)).toEqual([
      "strong",
      "span",
      "em",
      "span",
      "mark",
      "span",
    ]);
    expect(cardRuns("<img>")).toEqual([{ tag: "span", text: "<img>" }]);
  });
});
