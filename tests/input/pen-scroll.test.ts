import { describe, expect, it } from "vitest";
import { PenContact } from "../../src/input/pen-scroll";

const PEN = 7;
const FINGER = 8;

describe("a pen over paper that a finger scrolls (#644)", () => {
  it("cancels the pen's touches on the paper, so the stroke is never taken for a scroll", () => {
    const contact = new PenContact();
    contact.down(PEN, "pen");
    expect(contact.cancels("touchstart", 1, "paper")).toBe(true);
    expect(contact.cancels("touchmove", 1, "paper")).toBe(true);
    expect(contact.cancels("touchend", 1, "paper")).toBe(false);
  });

  it("cancels every stroke of a quick row, each with a new pointer", () => {
    const contact = new PenContact();
    for (const id of [1, 2, 3]) {
      contact.down(id, "pen");
      expect(contact.cancels("touchstart", 1, "paper")).toBe(true);
      contact.end(id);
    }
  });

  it("leaves a finger alone, before a pen and after it", () => {
    const contact = new PenContact();
    contact.down(FINGER, "touch");
    expect(contact.cancels("touchstart", 1, "paper")).toBe(false);
    expect(contact.cancels("touchmove", 1, "paper")).toBe(false);
    contact.end(FINGER);
    contact.down(PEN, "pen");
    contact.end(PEN);
    contact.down(FINGER, "touch");
    expect(contact.cancels("touchstart", 1, "paper")).toBe(false);
    expect(contact.cancels("touchmove", 1, "paper")).toBe(false);
  });

  it("holds the note still under a hand that lands while the pen writes", () => {
    const contact = new PenContact();
    contact.down(PEN, "pen");
    contact.down(FINGER, "touch");
    expect(contact.cancels("touchstart", 2, "paper")).toBe(true);
    contact.end(FINGER);
    // The pen writes on: its own moves are still cancelled.
    expect(contact.cancels("touchmove", 1, "paper")).toBe(true);
  });

  it("forgets a pen whose lift was never heard once a finger lands alone", () => {
    const contact = new PenContact();
    contact.down(PEN, "pen");
    contact.down(FINGER, "touch");
    expect(contact.cancels("touchstart", 1, "paper")).toBe(false);
    expect(contact.cancels("touchmove", 1, "paper")).toBe(false);
  });

  it("lets the pen tap a control and scroll a menu, but not scroll the note from a control", () => {
    const contact = new PenContact();
    contact.down(PEN, "pen");
    expect(contact.cancels("touchstart", 1, "control")).toBe(false);
    expect(contact.cancels("touchmove", 1, "control")).toBe(true);
    expect(contact.cancels("touchstart", 1, "scroller")).toBe(false);
    expect(contact.cancels("touchmove", 1, "scroller")).toBe(false);
  });
});
