/** Ctrl+F stays Obsidian's when the user gave it to a command there that runs (discussion #400). */

import { describe, expect, it } from "vitest";
import { type FindKeyHost, findKeyHost, findKeyIsHosts } from "../../src/view/find-key";
import { shortcutTable, withShortcut } from "../../src/model/shortcut-bindings";

const press = (over: Partial<Parameters<typeof findKeyIsHosts>[0]> = {}) => ({
  key: "f",
  ctrlKey: true,
  metaKey: false,
  altKey: false,
  shiftKey: false,
  ...over,
});
const own = { "some-plugin:go": [{ modifiers: ["Mod"], key: "F" }] };
const host = (custom: unknown, over: Partial<FindKeyHost> = {}): FindKeyHost => ({
  custom,
  runs: () => true,
  keptHere: false,
  ...over,
});

describe("findKeyIsHosts", () => {
  it("leaves the key to a command the user put it on", () => {
    expect(findKeyIsHosts(press(), host(own))).toBe(true);
    expect(findKeyIsHosts(press({ ctrlKey: false, metaKey: true }), host(own))).toBe(true);
    const ctrl = { a: [{ modifiers: ["Ctrl"], key: "f" }] };
    expect(findKeyIsHosts(press(), host(ctrl))).toBe(true);
    expect(findKeyIsHosts(press({ ctrlKey: false, metaKey: true }), host(ctrl))).toBe(false);
    expect(findKeyIsHosts(press(), host({ a: [{ modifiers: ["Mod"], code: "KeyF" }] }))).toBe(true);
  });

  it("takes it otherwise, Obsidian's own find and a cleared command included", () => {
    expect(findKeyIsHosts(press(), host({}))).toBe(false);
    expect(findKeyIsHosts(press(), host(undefined))).toBe(false);
    expect(findKeyIsHosts(press(), host("odd"))).toBe(false);
    expect(findKeyIsHosts(press(), host({ a: [], b: null, c: [null, {}] }))).toBe(false);
    expect(
      findKeyIsHosts(press(), host({ "editor:open-search": [{ modifiers: ["Mod"], key: "F" }] })),
    ).toBe(false);
    expect(findKeyIsHosts(press(), host({ a: [{ modifiers: ["Mod", "Shift"], key: "F" }] }))).toBe(
      false,
    );
  });

  it("takes it when that command would not run here, or the user kept it under Shortcuts", () => {
    expect(findKeyIsHosts(press(), host(own, { runs: () => false }))).toBe(false);
    expect(findKeyIsHosts(press(), host(own, { keptHere: true }))).toBe(false);
  });

  it("is about Ctrl+F only", () => {
    for (const other of [
      { key: "g" },
      { shiftKey: true },
      { altKey: true },
      { ctrlKey: false },
    ] as const) {
      expect(findKeyIsHosts(press(other), host(own))).toBe(false);
    }
  });
});

describe("findKeyHost", () => {
  const commands = {
    "a:go": { callback: () => undefined },
    "a:editor": { editorCallback: () => undefined },
    "a:check-no": { checkCallback: () => false },
    "a:check-yes": { checkCallback: () => true },
    "a:throws": {
      checkCallback: () => {
        throw new Error("x");
      },
    },
  } as Record<string, object>;
  const app = {
    hotkeyManager: { customKeys: own },
    commands: { findCommand: (id: string) => commands[id] },
  };

  it("reads what Obsidian keeps and which commands run with a notebook open", () => {
    const found = findKeyHost(app, shortcutTable());
    expect(found.custom).toBe(own);
    expect(
      ["a:go", "a:editor", "a:check-no", "a:check-yes", "a:throws", "gone"].map(found.runs),
    ).toEqual([true, false, false, true, false, false]);
    expect(found.keptHere).toBe(false);
    expect(findKeyHost({}, shortcutTable()).custom).toBeUndefined();
  });

  it("knows the user recorded Ctrl/⌘+F under Shortcuts", () => {
    const mine = withShortcut({}, "view.search", { type: "key", key: "f", mods: ["Mod"] }, "press");
    expect(findKeyHost(app, shortcutTable(mine)).keptHere).toBe(true);
  });
});
