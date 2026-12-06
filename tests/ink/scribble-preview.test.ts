import { describe, expect, it } from "vitest";
import {
  SCRIBBLE_PREVIEW_MS,
  SCRIBBLE_WARNING_BLUE,
  SCRIBBLE_WARNING_RED,
  ScribblePreviewGate,
  scribbleWarningColor,
} from "../../src/ink/scribble-preview";

describe("scribbleWarningColor", () => {
  it("is red for a pen that is not red", () => {
    expect(scribbleWarningColor("#ffffff")).toBe(SCRIBBLE_WARNING_RED);
    expect(scribbleWarningColor("#1971c2")).toBe(SCRIBBLE_WARNING_RED);
  });
  it("is blue for a red pen", () => {
    expect(scribbleWarningColor("#e03131")).toBe(SCRIBBLE_WARNING_BLUE);
  });
  it("is red for a colour it cannot read", () => {
    expect(scribbleWarningColor("not a colour")).toBe(SCRIBBLE_WARNING_RED);
  });
});

describe("ScribblePreviewGate", () => {
  it("checks at most every SCRIBBLE_PREVIEW_MS and keeps the last answer between", () => {
    const gate = new ScribblePreviewGate();
    let calls = 0;
    const check = (answer: boolean) => () => {
      calls++;
      return answer;
    };
    expect(gate.ask(1000, check(true))).toBe(true);
    expect(gate.ask(1000 + SCRIBBLE_PREVIEW_MS - 1, check(false))).toBe(true);
    expect(calls).toBe(1);
    expect(gate.ask(1000 + SCRIBBLE_PREVIEW_MS, check(false))).toBe(false);
    expect(calls).toBe(2);
  });
  it("checks afresh after a reset", () => {
    const gate = new ScribblePreviewGate();
    gate.ask(0, () => true);
    gate.reset();
    expect(gate.ask(1, () => false)).toBe(false);
  });
});
