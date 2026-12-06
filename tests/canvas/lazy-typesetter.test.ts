import { describe, expect, it, vi } from "vitest";
import { lazyTypesetter } from "../../src/canvas/lazy-typesetter";
import type { EquationTypesetter } from "../../src/canvas/equation-paint";

describe("lazyTypesetter", () => {
  it("loads nothing until the first formula", () => {
    const load = vi.fn(() => Promise.resolve<EquationTypesetter>(() => null));
    lazyTypesetter(load, () => {});
    expect(load).not.toHaveBeenCalled();
  });

  it("declines while loading, loads once, and installs what it loaded", async () => {
    const real: EquationTypesetter = () => null;
    const load = vi.fn(() => Promise.resolve(real));
    const install = vi.fn();
    const lazy = lazyTypesetter(load, install);
    expect(lazy("x", 16)).toBeNull();
    expect(lazy("y", 16)).toBeNull();
    await Promise.resolve();
    await Promise.resolve();
    expect(load).toHaveBeenCalledTimes(1);
    expect(install).toHaveBeenCalledWith(real);
  });

  it("reports a failed load and never retries it", async () => {
    const load = vi.fn(() => Promise.reject(new Error("no")));
    const install = vi.fn();
    const failed = vi.fn();
    const lazy = lazyTypesetter(load, install, failed);
    lazy("x", 16);
    await Promise.resolve();
    await Promise.resolve();
    lazy("x", 16);
    expect(load).toHaveBeenCalledTimes(1);
    expect(install).not.toHaveBeenCalled();
    expect(failed).toHaveBeenCalledTimes(1);
  });
});
