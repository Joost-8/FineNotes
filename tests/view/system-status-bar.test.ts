import { describe, expect, it, vi } from "vitest";
import {
  findStatusBar,
  hidesStatusBar,
  SystemStatusBar,
  type StatusBarPlugin,
} from "../../src/view/system-status-bar";

function fakePlugin(): StatusBarPlugin & { calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    hide: vi.fn(() => (calls.push("hide"), Promise.resolve())),
    show: vi.fn(() => (calls.push("show"), Promise.resolve())),
  };
}

describe("hidesStatusBar", () => {
  it("hides it everywhere on the iPad, and only in full screen on Android", () => {
    expect(hidesStatusBar(true, true, false)).toBe(true);
    expect(hidesStatusBar(true, true, true)).toBe(true);
    expect(hidesStatusBar(true, false, false)).toBe(false);
    expect(hidesStatusBar(true, false, true)).toBe(true);
  });

  it("hides nothing with the setting off; settings without it count as on", () => {
    expect(hidesStatusBar(false, true, true)).toBe(false);
    expect(hidesStatusBar(false, false, true)).toBe(false);
    expect(hidesStatusBar(undefined, false, true)).toBe(true);
  });
});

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

  it("hides it again on coming back to Obsidian, only while it should be hidden", () => {
    const plugin = fakePlugin();
    const bar = new SystemStatusBar(plugin);
    const doc = Object.assign(new EventTarget(), { visibilityState: "visible" });
    const win = Object.assign(new EventTarget(), { document: doc });
    const stop = bar.hideAgainOnReturn(win as unknown as Window);
    win.dispatchEvent(new Event("focus"));
    expect(plugin.calls).toEqual([]);
    bar.set(true);
    win.dispatchEvent(new Event("focus")); // A swipe had brought it back.
    doc.visibilityState = "hidden";
    doc.dispatchEvent(new Event("visibilitychange"));
    expect(plugin.calls).toEqual(["hide", "hide"]);
    doc.visibilityState = "visible";
    doc.dispatchEvent(new Event("visibilitychange"));
    bar.set(false);
    win.dispatchEvent(new Event("focus"));
    expect(plugin.calls).toEqual(["hide", "hide", "hide", "show"]);
    bar.set(true);
    stop();
    win.dispatchEvent(new Event("focus"));
    expect(plugin.calls).toHaveLength(5);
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
