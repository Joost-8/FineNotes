import { describe, expect, it, vi } from "vitest";
import {
  findStatusBar,
  statusBarHidden,
  SystemStatusBar,
  type StatusBarPlugin,
} from "../../src/view/system-status-bar";

describe("statusBarHidden", () => {
  it("hides while any tab group shows a notebook full screen", () => {
    expect(statusBarHidden(new Set(["left"]))).toBe(true);
    expect(statusBarHidden(new Set(["left", "right"]))).toBe(true);
  });

  it("shows when no group does", () => {
    expect(statusBarHidden(new Set<string>())).toBe(false);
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
    bar.set(true);
    bar.set(true);
    bar.set(false);
    bar.set(false);
    expect(plugin.calls).toEqual(["hide", "show"]);
  });

  it("sends the first 'shown': a reload keeps the native bar hidden", () => {
    const plugin = fakePlugin();
    const bar = new SystemStatusBar(plugin);
    bar.set(false);
    bar.set(false);
    expect(plugin.calls).toEqual(["show"]);
  });

  it("gives the bar back on release only if it took it", () => {
    const plugin = fakePlugin();
    const bar = new SystemStatusBar(plugin);
    bar.release();
    expect(plugin.calls).toEqual([]);
    bar.set(true);
    bar.release();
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
  it("takes the StatusBar Obsidian registered, without registering it again", () => {
    const plugin = fakePlugin();
    const registerPlugin = vi.fn();
    const win = {
      Capacitor: {
        isPluginAvailable: (name: string) => name === "StatusBar",
        Plugins: { StatusBar: plugin },
        registerPlugin,
      },
    };
    expect(findStatusBar(win)).toBe(plugin);
    expect(registerPlugin).not.toHaveBeenCalled();
  });

  it("finds nothing on the desktop or without the plugin", () => {
    expect(findStatusBar({})).toBeNull();
    expect(findStatusBar(null)).toBeNull();
    expect(
      findStatusBar({
        Capacitor: { isPluginAvailable: () => false, Plugins: { StatusBar: fakePlugin() } },
      }),
    ).toBeNull();
    expect(
      findStatusBar({ Capacitor: { isPluginAvailable: () => true, Plugins: { StatusBar: {} } } }),
    ).toBeNull();
  });
});
