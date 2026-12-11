/**
 * Grape 3.0 as this build downloads it (`models/grape-3.0.bin`, the file
 * GRAPE_MODEL pins): the reader takes it, it holds the maths signs, and it
 * reads a line of ink. Its first cut was not padded to 4 bytes after the
 * header and could not be read at all (2026-12-11), which a size-and-hash
 * test alone did not catch.
 */

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseBundle } from "../../src/recognition/hwr/bundle";
import { GRAPE_MODEL } from "../../src/recognition/hwr/grape-model";
import { readLine } from "../../src/recognition/hwr/recognizer";

describe("Grape 3.0, the model this build downloads", () => {
  const bytes = readFileSync(`models/${GRAPE_MODEL.files[0].name}`);

  it("is Grape 3.0", () => {
    expect(GRAPE_MODEL.files[0].name).toBe("grape-3.0.bin");
  });

  it("parses, is Apache 2.0, holds the six maths signs and its language model", () => {
    const bundle = parseBundle(bytes);
    expect(bundle.meta.name).toBe("grape-3.0");
    expect(bundle.meta.licence).toMatch(/^Apache-2\.0/);
    expect(bundle.meta.alphabet).toEqual(expect.arrayContaining(["∑", "∫", "≤", "≥", "√", "π"]));
    expect(bundle.lm).not.toBeNull();
  });

  it("parses from a buffer of its own too, as the worker gets it", () => {
    const copy = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
    expect(() => parseBundle(copy)).not.toThrow();
  });

  it("reads a line of ink into text", () => {
    const bundle = parseBundle(bytes);
    const pts: number[] = [];
    for (let i = 0; i <= 60; i++) pts.push(10 + i * 3, 100 + (i % 2 === 0 ? 0 : 12), 0.5);
    const reading = readLine(bundle, [{ pts, t0: 0 }]);
    expect(typeof reading.text).toBe("string");
    expect(reading.frames).toBeGreaterThan(0);
  });
});
