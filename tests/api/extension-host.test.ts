import { describe, expect, it } from "vitest";
import { type ActiveNotebook, ExtensionHost } from "../../src/api/extension-host";
import {
  API_FEATURES,
  API_READY_EVENT,
  API_VERSION,
  type ApiOwner,
} from "../../src/api/extension-api";

function setup(active: ActiveNotebook | null = null) {
  const queue: (() => void)[] = [];
  const logged: string[] = [];
  let redraws = 0;
  const api = new ExtensionHost({
    active: () => active,
    later: (deliver) => queue.push(deliver),
    log: (message) => logged.push(message),
    settingsChanged: () => redraws++,
  });
  const flush = () => {
    while (queue.length > 0) queue.shift()!();
  };
  return { api, flush, logged, redraws: () => redraws };
}

/** An owner that unloads when told: an Obsidian Component in small. */
function owner(): ApiOwner & { unload(): void } {
  const callbacks: (() => void)[] = [];
  return {
    register: (callback) => callbacks.push(callback),
    unload: () => callbacks.splice(0).forEach((callback) => callback()),
  };
}

const notebook: ActiveNotebook = {
  path: "Notes/n.md",
  readOnly: false,
  surface: {
    view: { pane: { left: 0, top: 0, width: 800, height: 600 }, scale: 1, offsetX: 0, scrollY: 0 },
    boxes: [{ x: 0, y: 0, width: 600, height: 800 }],
    board: false,
    pen: { tool: "pen", color: "#000000", size: 2 },
  },
};

describe("the extension API", () => {
  it("says its version and what it offers", () => {
    const { api } = setup();
    expect(api.version).toBe(API_VERSION);
    for (const feature of API_FEATURES) expect(api.supports(feature)).toBe(true);
    expect(api.supports("write-strokes")).toBe(false);
  });

  it("passes the pen, saved strokes and view changes on, later", () => {
    const { api, flush } = setup();
    const heard: string[] = [];
    api.on("pen-down", (p) => heard.push(`down ${p.notebook}`));
    api.on("pen-up", (p) => heard.push(`up ${p.notebook}`));
    api.on("stroke-saved", (p) => heard.push(`stroke ${p.page} ${p.rect.width}`));
    api.on("view-changed", (p) => heard.push(`view ${p.notebook}`));
    api.penDown("n.md");
    api.strokeSaved("n.md", 2, () => ({ left: 0, top: 0, width: 5, height: 5 }));
    api.penUp("n.md");
    api.viewChanged("n.md");
    expect(heard).toEqual([]);
    flush();
    expect(heard).toEqual(["down n.md", "stroke 2 5", "up n.md", "view n.md"]);
  });

  it("says whether anyone listens, so FineNotes can skip building a payload", () => {
    const { api } = setup();
    expect(api.listens("stroke-saved")).toBe(false);
    const off = api.on("stroke-saved", () => undefined);
    expect(api.listens("stroke-saved")).toBe(true);
    off();
    expect(api.listens("stroke-saved")).toBe(false);
  });

  it("drops an owner's listeners and settings when the owner unloads", () => {
    const { api, flush, redraws } = setup();
    const plugin = owner();
    const heard: number[] = [];
    api.on("pen-down", () => heard.push(1), plugin);
    api.addSettings({ name: "Viwoods", display: () => undefined }, plugin);
    expect(api.settingsSections().map((s) => s.name)).toEqual(["Viwoods"]);
    expect(redraws()).toBe(1);
    plugin.unload();
    api.penDown("n.md");
    flush();
    expect(heard).toEqual([]);
    expect(api.settingsSections()).toEqual([]);
    expect(redraws()).toBe(2);
  });

  it("logs a listener that throws, and keeps the ink's events flowing", () => {
    const { api, flush, logged } = setup();
    const heard: number[] = [];
    api.on("pen-down", () => {
      throw new Error("extension bug");
    });
    api.on("pen-down", () => heard.push(1));
    api.penDown("n.md");
    flush();
    expect(heard).toEqual([1]);
    expect(logged).toEqual([`FineNotes: an extension's "pen-down" listener threw`]);
  });

  it("describes the notebook in front, frozen; none when no notebook is in front", () => {
    expect(setup().api.activeNotebook()).toBeNull();
    expect(setup({ ...notebook, surface: null }).api.activeNotebook()).toBeNull();
    const state = setup(notebook).api.activeNotebook()!;
    expect(state.path).toBe("Notes/n.md");
    expect(state.pages).toHaveLength(1);
    expect(state.pen).toEqual({ tool: "pen", color: "#000000", width: 2 });
    expect(Object.isFrozen(state)).toBe(true);
    expect(Object.isFrozen(state.pages[0])).toBe(true);
  });

  it("tells every extension it unloads, at once, and then offers nothing", () => {
    const { api, flush } = setup(notebook);
    const heard: string[] = [];
    api.on("unload", () => heard.push("unload"));
    api.on("pen-down", () => heard.push("pen"));
    api.addSettings({ name: "X", display: () => undefined });
    api.unload();
    api.unload();
    expect(heard).toEqual(["unload"]);
    api.penDown("n.md");
    flush();
    expect(heard).toEqual(["unload"]);
    expect(api.activeNotebook()).toBeNull();
    expect(api.supports("pen-down")).toBe(false);
    expect(api.settingsSections()).toEqual([]);
  });
});

describe("the extension API's contract (contracts/extension-api.md)", () => {
  // A failure here means an extension written against 1.x may break: either
  // undo the change, or raise API_VERSION's major and update the contract.
  it("is version 1 with these features", () => {
    expect(API_VERSION.split(".")[0]).toBe("1");
    expect([...API_FEATURES]).toEqual([
      "pen-down",
      "pen-up",
      "stroke-saved",
      "view-changed",
      "unload",
      "active-notebook",
      "settings",
    ]);
  });

  it("describes a notebook with these fields", () => {
    const state = setup(notebook).api.activeNotebook()!;
    expect(Object.keys(state).sort()).toEqual(
      ["pages", "pane", "path", "pen", "readOnly", "zoom"].sort(),
    );
    expect(Object.keys(state.pen!).sort()).toEqual(["color", "tool", "width"]);
    expect(Object.keys(state.pane).sort()).toEqual(["height", "left", "top", "width"]);
  });

  it("sends events with these fields", () => {
    const { api, flush } = setup();
    const seen: Record<string, string[]> = {};
    const keep = (name: string) => (p: object) => (seen[name] = Object.keys(p).sort());
    api.on("pen-down", keep("pen-down"));
    api.on("pen-up", keep("pen-up"));
    api.on("stroke-saved", keep("stroke-saved"));
    api.on("view-changed", keep("view-changed"));
    api.penDown("n");
    api.penUp("n");
    api.strokeSaved("n", 0, () => ({ left: 0, top: 0, width: 1, height: 1 }));
    api.viewChanged("n");
    flush();
    expect(seen).toEqual({
      "pen-down": ["notebook"],
      "pen-up": ["notebook"],
      "stroke-saved": ["notebook", "page", "rect"],
      "view-changed": ["notebook"],
    });
  });
});

describe("after FineNotes unloads", () => {
  it("lets go of the plugin: a kept unsubscribe reaches nothing of it", () => {
    let redraws = 0;
    const api = new ExtensionHost({
      active: () => null,
      later: (deliver) => deliver(),
      log: () => undefined,
      settingsChanged: () => redraws++,
    });
    const off = api.addSettings({ name: "x", display: () => undefined });
    expect(redraws).toBe(1);
    api.unload();
    off();
    expect(redraws).toBe(1);
  });
});

describe("the ready event", () => {
  it("keeps its name: extensions listen for it by name", () => {
    expect(API_READY_EVENT).toBe("finenotes:api-ready");
  });
});
