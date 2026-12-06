import { describe, expect, it, vi } from "vitest";
import { asyncTypesetter } from "../../src/canvas/async-typesetter";
import type { MathLayout } from "../../src/canvas/math-layout";

const layout: MathLayout = { w: 1, a: 1, d: 0, ops: [] };
const settle = async () => {
  for (let i = 0; i < 4; i++) await Promise.resolve();
};

describe("asyncTypesetter", () => {
  it("declines a formula it has not set yet, asks once, and gives the answer once it came", async () => {
    const request = vi.fn(() => Promise.resolve(layout));
    const arrived = vi.fn();
    const typeset = asyncTypesetter(request, arrived);
    expect(typeset("x", 20)).toBeNull();
    expect(typeset("x", 20)).toBeNull();
    await settle();
    expect(request).toHaveBeenCalledTimes(1);
    expect(request).toHaveBeenCalledWith("x", 20);
    expect(arrived).toHaveBeenCalledTimes(1);
    expect(typeset("x", 20)).toBe(layout);
  });

  it("asks again for another size", async () => {
    const request = vi.fn(() => Promise.resolve(layout));
    const typeset = asyncTypesetter(request, () => {});
    typeset("x", 20);
    typeset("x", 30);
    await settle();
    expect(request).toHaveBeenCalledTimes(2);
  });

  it("keeps a declined or failed formula declined, without asking again or redrawing", async () => {
    const request = vi.fn((tex: string) =>
      tex === "bad" ? Promise.resolve(null) : Promise.reject(new Error("gone")),
    );
    const arrived = vi.fn();
    const typeset = asyncTypesetter(request, arrived);
    typeset("bad", 20);
    typeset("lost", 20);
    await settle();
    expect(typeset("bad", 20)).toBeNull();
    expect(typeset("lost", 20)).toBeNull();
    expect(request).toHaveBeenCalledTimes(2);
    expect(arrived).not.toHaveBeenCalled();
  });

  it("forgets the oldest answer past its bound", async () => {
    const request = vi.fn(() => Promise.resolve(layout));
    const typeset = asyncTypesetter(request, () => {}, 2);
    for (const tex of ["a", "b", "c"]) typeset(tex, 20);
    await settle();
    expect(typeset("c", 20)).toBe(layout);
    expect(typeset("a", 20)).toBeNull();
    expect(request).toHaveBeenCalledTimes(4);
  });
});
