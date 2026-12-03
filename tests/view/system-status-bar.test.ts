import { describe, expect, it, vi } from "vitest";
import {
  findStatusBar,
  statusBarHidden,
  SystemStatusBar,
  type StatusBarPlugin,
} from "../../src/view/system-status-bar";

describe("statusBarHidden", () => {
  it("hides while the group the user is in shows a notebook full screen", () => {
    expect(statusBarHidden(new Set(["left"]), "left")).toBe(true);
  });

  it("shows when the user is in another group, or in none", () => {
    expect(statusBarHidden(new Set(["left"]), "right")).toBe(false);
    expect(statusBarHidden(new Set(["left"]), null)).toBe(false);
    expect(statusBarHidden(new Set<string>(), "left")).toBe(false);
  });
});

function fakePlugin(): StatusBarPlugin & { calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    hide: vi.fn(() => (calls.push("hide"), Promise.resolve())),
    show: vi.fn(() => (calls.push("show"), Promise.resolve())),
  };
}

describe("SystemStatusBar", () => {
  it("calls the plugin only when the wanted state changes", () => {
    const plugin = fakePlugin();
    const bar = new SystemStatusBar(plugin);
    bar.set(false); // never hidden: nothing to give back
    bar.set(true);
    bar.set(true);
    bar.set(false);
    bar.set(false);
    expect(plugin.calls).toEqual(["hide", "show"]);
  });

  it("gives the bar back on release only if it took it", () => {
    const plugin = fakePlugin();
    const bar = new SystemStatusBar(plugin);
    bar.release();
    expect(plugin.calls).toEqual([]);
    bar.set(true);
    bar.release();
    expect(plugin.calls).toEqual(["hide", "show"]);
  });

  it("does nothing without a plugin", () => {
    expect(() => new SystemStatusBar(null).set(true)).not.toThrow();
  });

  it("logs a refused call instead of throwing", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const bar = new SystemStatusBar({
      hide: () => Promise.reject(new Error("no")),
      show: () => Promise.resolve(),
    });
    bar.set(true);
    await Promise.resolve();
    await Promise.resolve();
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });
});

describe("findStatusBar", () => {
  it("finds Capacitor's StatusBar where the app has it", () => {
    const plugin = fakePlugin();
    const win = {
      Capacitor: {
        isPluginAvailable: (name: string) => name === "StatusBar",
        registerPlugin: () => plugin,
      },
    };
    expect(findStatusBar(win)).toBe(plugin);
  });

  it("finds nothing on the desktop or without the plugin", () => {
    expect(findStatusBar({})).toBeNull();
    expect(findStatusBar(null)).toBeNull();
    expect(
      findStatusBar({
        Capacitor: { isPluginAvailable: () => false, registerPlugin: () => fakePlugin() },
      }),
    ).toBeNull();
    expect(
      findStatusBar({ Capacitor: { isPluginAvailable: () => true, registerPlugin: () => ({}) } }),
    ).toBeNull();
  });
});
