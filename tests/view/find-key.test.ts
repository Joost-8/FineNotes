/** Ctrl+F stays Obsidian's when the user gave it to a command there (discussion #400). */

import { describe, expect, it } from "vitest";
import { customHotkeys, findKeyIsHosts } from "../../src/view/find-key";

const press = (over: Partial<Parameters<typeof findKeyIsHosts>[0]> = {}) => ({
  key: "f",
  ctrlKey: true,
  metaKey: false,
  altKey: false,
  shiftKey: false,
  ...over,
});
const own = { "some-plugin:go": [{ modifiers: ["Mod"], key: "F" }] };

describe("findKeyIsHosts", () => {
  it("leaves the key to a command the user put it on", () => {
    expect(findKeyIsHosts(press(), own)).toBe(true);
    expect(findKeyIsHosts(press({ ctrlKey: false, metaKey: true }), own)).toBe(true);
    const ctrl = { a: [{ modifiers: ["Ctrl"], key: "f" }] };
    expect(findKeyIsHosts(press(), ctrl)).toBe(true);
    expect(findKeyIsHosts(press({ ctrlKey: false, metaKey: true }), ctrl)).toBe(false);
  });

  it("takes it otherwise, Obsidian's own find and a cleared command included", () => {
    expect(findKeyIsHosts(press(), {})).toBe(false);
    expect(findKeyIsHosts(press(), undefined)).toBe(false);
    expect(findKeyIsHosts(press(), "odd")).toBe(false);
    expect(findKeyIsHosts(press(), { a: [], b: null, c: [null, {}] })).toBe(false);
    expect(
      findKeyIsHosts(press(), { "editor:open-search": [{ modifiers: ["Mod"], key: "F" }] }),
    ).toBe(false);
    expect(findKeyIsHosts(press(), { a: [{ modifiers: ["Mod", "Shift"], key: "F" }] })).toBe(false);
  });

  it("is about Ctrl+F only", () => {
    for (const other of [
      { key: "g" },
      { shiftKey: true },
      { altKey: true },
      { ctrlKey: false },
    ] as const) {
      expect(findKeyIsHosts(press(other), own)).toBe(false);
    }
  });
});

describe("customHotkeys", () => {
  it("reads what Obsidian keeps, or nothing", () => {
    expect(customHotkeys({ hotkeyManager: { customKeys: own } })).toBe(own);
    expect(customHotkeys({})).toBeUndefined();
  });
});
