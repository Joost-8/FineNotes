import { describe, expect, it } from "vitest";
import {
  SCRIBBLE_MAX_PREVIEW_MS,
  SCRIBBLE_PREVIEW_MS,
  SCRIBBLE_WARNING_BLUE,
  SCRIBBLE_WARNING_RED,
  ScribblePreviewGate,
  SCRIBBLE_WARNING_EINK_BLACK,
  SCRIBBLE_WARNING_EINK_GREY,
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

  describe("on an e-ink screen", () => {
    it("is grey for dark ink: black, near-black, navy", () => {
      for (const ink of ["#000000", "#1e1e1e", "#343a40", "#1a237e"]) {
        expect(scribbleWarningColor(ink, true), ink).toBe(SCRIBBLE_WARNING_EINK_GREY);
      }
    });

    it("is black for ink the panel shows as a grey or lighter: blue, red, grey, yellow, white", () => {
      for (const ink of ["#1971c2", "#e03131", "#888888", "#fab005", "#ffffff"]) {
        expect(scribbleWarningColor(ink, true), ink).toBe(SCRIBBLE_WARNING_EINK_BLACK);
      }
    });

    it("is grey for a colour it cannot read", () => {
      expect(scribbleWarningColor("not a colour", true)).toBe(SCRIBBLE_WARNING_EINK_GREY);
    });

    it("is one of the panel's 16 greys, so it is never dithered", () => {
      for (const grey of [SCRIBBLE_WARNING_EINK_GREY, SCRIBBLE_WARNING_EINK_BLACK]) {
        const level = Number.parseInt(grey.slice(1, 3), 16);
        expect(level % 0x11).toBe(0);
        expect(grey).toBe(`#${grey.slice(1, 3).repeat(3)}`);
      }
    });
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
