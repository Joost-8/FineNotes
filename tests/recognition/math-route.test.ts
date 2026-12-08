import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { parseBundle } from "../../src/recognition/hwr/bundle";
import { MATH_SIGNS } from "../../src/recognition/hwr/ctc";
import type { PageInk } from "../../src/recognition/hwr/lines";
import {
  MATH_ROUTE_SHARE,
  isMathsLine,
  mathShare,
  routesMaths,
} from "../../src/recognition/hwr/math-route";
import { readPage } from "../../src/recognition/hwr/recognizer";

describe("mathShare", () => {
  // The values route_eval.py's share() gives (research/handwriting-rig, 2026-12-08).
  it("counts digits and signs among the characters that are not spaces", () => {
    expect(mathShare("12/03")).toBe(1);
    expect(mathShare("p. 47")).toBe(0.75);
    expect(mathShare("hello")).toBe(0);
    expect(mathShare("x ≥ 3")).toBeCloseTo(2 / 3, 12);
    expect(mathShare("")).toBe(0);
    expect(mathShare("   ")).toBe(0);
  });
});

describe("isMathsLine", () => {
  it("routes a line at half digits and signs, not below", () => {
    expect(MATH_ROUTE_SHARE).toBe(0.5);
    expect(isMathsLine("a1")).toBe(true);
    expect(isMathsLine("ab1")).toBe(false);
    expect(isMathsLine("√")).toBe(true);
    expect(isMathsLine("")).toBe(false);
  });
});

describe("routesMaths", () => {
  it("is on only for a model that knows the six maths symbols", () => {
    expect(routesMaths(["a", "1", "∑", "∫", "≤", "≥", "√", "π"])).toBe(true);
    expect(routesMaths(["a", "1", "∑", "∫", "≤", "≥", "√"])).toBe(false);
    expect(routesMaths([])).toBe(false);
  });
});

describe("readPage routes maths lines", () => {
  const golden = JSON.parse(readFileSync("tests/recognition/fixtures/hwr-golden.json", "utf8")) as {
    bundle: string;
    pages: { strokes: PageInk[] }[];
  };
  const bundle = parseBundle(new Uint8Array(Buffer.from(golden.bundle, "base64")));

  it("leaves a model without the maths symbols as it was (Grape 2.0)", () => {
    expect(routesMaths(bundle.meta.alphabet)).toBe(false);
    for (const page of golden.pages) {
      const on = readPage(bundle, page.strokes);
      const off = readPage(bundle, page.strokes, { mathRoute: false });
      expect(on.lines.map((l) => l.text)).toEqual(off.lines.map((l) => l.text));
    }
  });

  it("reads a line as maths exactly when its quick reading is mostly maths", () => {
    expect(bundle.lm).not.toBeNull();
    // The same network with six of its characters renamed to the maths symbols: a Grape 3 alphabet.
    const alphabet = [...bundle.meta.alphabet];
    const rare = alphabet
      .map((c, i) => [c, i] as const)
      .filter(([c]) => !MATH_SIGNS.has(c) && !/\s/u.test(c))
      .slice(-6);
    expect(rare).toHaveLength(6);
    ["∑", "∫", "≤", "≥", "√", "π"].forEach((s, k) => (alphabet[rare[k][1]] = s));
    const g3 = { ...bundle, meta: { ...bundle.meta, alphabet } };
    expect(routesMaths(g3.meta.alphabet)).toBe(true);
    let routed = 0;
    let plain = 0;
    for (const page of golden.pages) {
      const on = readPage(g3, page.strokes);
      const off = readPage(g3, page.strokes, { mathRoute: false });
      const maths = readPage(g3, page.strokes, { math: true });
      on.lines.forEach((line, i) => {
        if (isMathsLine(line.greedy)) {
          routed++;
          expect(line.text).toBe(maths.lines[i].text);
        } else {
          plain++;
          expect(line.text).toBe(off.lines[i].text);
        }
      });
    }
    expect(routed).toBeGreaterThan(0); // the fixture's tiny network reads mostly - and .
    expect(routed + plain).toBeGreaterThan(0);
  });
});
