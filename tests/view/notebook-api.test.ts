import { describe, expect, it } from "vitest";
import { ExtensionHost } from "../../src/api/extension-host";
import type { ApiSurface } from "../../src/api/screen";
import type { PageBox } from "../../src/canvas/page-layout";
import type { Stroke } from "../../src/model/document";
import { NotebookApi } from "../../src/view/notebook-api";

const surface: ApiSurface = {
  view: { pane: { left: 0, top: 0, width: 800, height: 600 }, scale: 2, offsetX: 0, scrollY: 0 },
  boxes: [{ x: 0, y: 0, width: 300, height: 400 }],
  board: false,
  pen: { tool: "pen", color: "#000000", size: 2 },
};

function setup(path: string | null = "n.md") {
  const queue: (() => void)[] = [];
  let built = 0;
  let key = "a";
  const api = new ExtensionHost({
    active: () => null,
    later: (deliver) => queue.push(deliver),
    log: () => undefined,
    settingsChanged: () => undefined,
  });
  const link = new NotebookApi({
    api: () => api,
    path: () => path,
    readOnly: () => false,
    surface: () => {
      built++;
      return surface;
    },
    view: () => {
      built++;
      return surface.view;
    },
    viewKey: () => key,
  });
  const flush = () => {
    while (queue.length > 0) queue.shift()!();
  };
  return { api, link, flush, built: () => built, setKey: (k: string) => (key = k) };
}

const box = { index: 1, id: "p2", x: 0, y: 500, width: 300, height: 400 } as PageBox;
const stroke = { id: "s", color: "#000000", size: 4, pts: [10, 20, 0.5, 30, 40, 0.5] } as Stroke;

describe("a notebook's side of the extension API", () => {
  it("describes itself for activeNotebook()", () => {
    expect(setup().link.state()).toEqual({ path: "n.md", readOnly: false, surface });
    expect(setup(null).link.state()).toBeNull();
  });

  it("measures nothing for a saved stroke until it is delivered, and nothing if none listens", () => {
    const quiet = setup();
    quiet.link.strokeSaved(box, stroke);
    quiet.flush();
    expect(quiet.built()).toBe(0);

    const heard = setup();
    heard.api.on("stroke-saved", () => undefined);
    heard.link.strokeSaved(box, stroke);
    expect(heard.built()).toBe(0);
    heard.flush();
    expect(heard.built()).toBe(1);
  });

  it("tells a view change only when the view or the pen changed", () => {
    const { api, link, flush, setKey } = setup();
    let told = 0;
    api.on("view-changed", () => told++);
    link.viewChanged();
    flush();
    link.viewChanged();
    flush();
    expect(told).toBe(1);
    setKey("scrolled");
    link.viewChanged();
    flush();
    expect(told).toBe(2);
  });

  it("passes a saved stroke on with its page and its rect on screen", () => {
    const { api, link, flush } = setup();
    const heard: unknown[] = [];
    api.on("stroke-saved", (p) => heard.push(p));
    link.strokeSaved(box, stroke);
    flush();
    expect(heard).toEqual([
      {
        notebook: "n.md",
        page: 1,
        rect: { left: (10 - 2) * 2, top: (500 + 20 - 2) * 2, width: 24 * 2, height: 24 * 2 },
      },
    ]);
  });

  it("passes the pen and view changes on, and nothing before a file is open", () => {
    const open = setup();
    const heard: string[] = [];
    open.api.on("pen-down", () => heard.push("down"));
    open.api.on("pen-up", () => heard.push("up"));
    open.api.on("view-changed", (p) => heard.push(`view ${p.notebook}`));
    open.link.pen(true);
    open.link.pen(false);
    open.link.viewChanged();
    open.flush();
    expect(heard).toEqual(["down", "up", "view n.md"]);

    const closed = setup(null);
    closed.api.on("pen-down", () => heard.push("closed"));
    closed.link.pen(true);
    closed.flush();
    expect(heard).not.toContain("closed");
  });
});
