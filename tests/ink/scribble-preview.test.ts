import { describe, expect, it } from "vitest";
import {
  SCRIBBLE_MAX_PREVIEW_MS,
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
  it("backs off on slow devices while keeping 80 ms on fast devices", () => {
    const gate = new ScribblePreviewGate();
    let t = 0;
    const clock = () => t;
    let calls = 0;
    // Fast check (0.5 ms): keeps SCRIBBLE_PREVIEW_MS
    gate.ask(
      1000,
      () => {
        calls++;
        t += 0.5;
        return false;
      },
      clock,
    );
    gate.ask(
      1000 + SCRIBBLE_PREVIEW_MS,
      () => {
        calls++;
        t += 10; // slow check: 10 ms -> interval 200 ms
        return true;
      },
      clock,
    );
    expect(calls).toBe(2);
    // At +80 ms after the slow check, it stays backed off.
    expect(
      gate.ask(
        1000 + SCRIBBLE_PREVIEW_MS + SCRIBBLE_PREVIEW_MS,
        () => {
          calls++;
          return false;
        },
        clock,
      ),
    ).toBe(true);
    expect(calls).toBe(2);
    // At +200 ms, it runs again (and caps at SCRIBBLE_MAX_PREVIEW_MS).
    gate.ask(
      1000 + SCRIBBLE_PREVIEW_MS + 200,
      () => {
        calls++;
        t += 50;
        return false;
      },
      clock,
    );
    expect(calls).toBe(3);
    gate.ask(
      1000 + SCRIBBLE_PREVIEW_MS + 200 + SCRIBBLE_MAX_PREVIEW_MS - 1,
      () => {
        calls++;
        return true;
      },
      clock,
    );
    expect(calls).toBe(3);
    gate.ask(
      1000 + SCRIBBLE_PREVIEW_MS + 200 + SCRIBBLE_MAX_PREVIEW_MS,
      () => {
        calls++;
        return true;
      },
      clock,
    );
    expect(calls).toBe(4);
  });
});
