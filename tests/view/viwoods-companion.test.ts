/**
 * Preview ink through FineNotes Viwoods Companion (`view/viwoods-companion.ts`),
 * with the companion played by a stand-in for `requestUrl` and the page by
 * a stand-in document: what is sent, and when.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const requests: Array<{ url: string; method: string; body: unknown }> = [];
let answering = true;

vi.mock("obsidian", async () => ({
  ...(await import("../fakes/obsidian")),
  requestUrl: (req: { url: string; method?: string; body?: string }) => {
    const path = req.url.replace("http://127.0.0.1:47811", "");
    requests.push({
      url: path,
      method: req.method ?? "GET",
      body: req.body === undefined ? undefined : (JSON.parse(req.body) as unknown),
    });
    if (!answering) return Promise.reject(new Error("refused"));
    const json =
      path === "/v1/hello"
        ? { app: "finenotes-viwoods-companion", version: "0.1.0", protocol: 1, ready: true }
        : { ok: true };
    return Promise.resolve({ json });
  },
}));

import { Platform } from "obsidian";
import { type PreviewInk, ViwoodsCompanion } from "../../src/view/viwoods-companion";

type Handler = (e: unknown) => void;

/** The document: its listeners, and whether Obsidian is in front. */
class FakeDocument {
  visibilityState = "visible";
  readonly body = {};
  readonly handlers = new Map<string, Handler>();
  addEventListener(type: string, h: Handler): void {
    this.handlers.set(type, h);
  }
  removeEventListener(type: string): void {
    this.handlers.delete(type);
  }
  fire(type: string, e: unknown = {}): void {
    this.handlers.get(type)?.(e);
  }
}

const globals = globalThis as unknown as Record<string, unknown>;
let doc: FakeDocument;
let enabled: boolean;
let ink: PreviewInk | null;
const pane = {
  isConnected: true,
  parentElement: null,
  getBoundingClientRect: () => ({ left: 0, top: 174, right: 720, bottom: 960 }),
};
const unloads: Array<() => void> = [];
const plugin = {
  app: { workspace: { on: () => ({}) } },
  register: (fn: () => void) => unloads.push(fn),
  registerEvent: () => undefined,
};

function companion(): ViwoodsCompanion {
  const c = new ViwoodsCompanion({
    enabled: () => enabled,
    source: () => ({ previewPane: pane as unknown as HTMLElement, previewInk: () => ink }),
  });
  c.install(plugin as never);
  return c;
}

const paths = () => requests.map((r) => r.url);

/** Let answers land and frames pass. */
async function settle(ms = 100): Promise<void> {
  await vi.advanceTimersByTimeAsync(ms);
}

beforeEach(() => {
  vi.useFakeTimers();
  requests.length = 0;
  answering = true;
  enabled = true;
  ink = {
    color: "#000000",
    size: 3,
    scale: 0.5,
    pages: [{ left: 60, top: 100, right: 660, bottom: 900 }],
  };
  doc = new FakeDocument();
  globals.activeDocument = doc;
  globals.MutationObserver = class {
    observe(): void {}
    disconnect(): void {}
  };
  globals.window = {
    setInterval,
    clearInterval,
    setTimeout,
    clearTimeout,
    requestAnimationFrame: (cb: () => void) => setTimeout(cb, 16),
    cancelAnimationFrame: clearTimeout,
    devicePixelRatio: 2,
  };
  Platform.isAndroidApp = true;
});

afterEach(async () => {
  for (const unload of unloads.splice(0)) unload();
  // The last requests answer before the page's stand-ins go.
  await settle();
  Platform.isAndroidApp = false;
  vi.useRealTimers();
  delete globals.activeDocument;
  delete globals.MutationObserver;
  delete globals.window;
});

describe("preview ink through FineNotes Viwoods Companion", () => {
  it("does nothing off Android", async () => {
    Platform.isAndroidApp = false;
    companion();
    await settle();
    expect(requests).toEqual([]);
  });

  it("finds the companion and tells it where the page is, in screen px", async () => {
    companion();
    await settle();
    expect(paths()).toEqual(["/v1/hello", "/v1/state"]);
    expect(requests[1].body).toEqual({
      regions: [[120, 348, 1320, 1800]],
      color: "#000000",
      width: 3,
      ttl: 4000,
    });
  });

  it("asks once where there is no companion, and sends nothing more", async () => {
    answering = false;
    const c = companion();
    await settle(5000);
    expect(paths()).toEqual(["/v1/hello"]);
    expect(c.report()).toMatchObject({ running: true, companion: "absent" });
  });

  it("clears a pen stroke's preview once FineNotes has painted it", async () => {
    companion();
    await settle();
    doc.fire("pointerdown", { pointerType: "pen", clientX: 100, clientY: 200 });
    doc.fire("pointermove", { pointerType: "pen", clientX: 150, clientY: 260 });
    doc.fire("pointerup", { pointerType: "pen", clientX: 150, clientY: 260 });
    expect(paths()).not.toContain("/v1/clear");
    await settle();
    const clear = requests.find((r) => r.url === "/v1/clear");
    expect(clear?.body).toEqual({ rects: [[194, 394, 306, 526]] });
  });

  it("leaves a finger's touches alone", async () => {
    companion();
    await settle();
    doc.fire("pointerdown", { pointerType: "touch", clientX: 100, clientY: 200 });
    doc.fire("pointerup", { pointerType: "touch", clientX: 100, clientY: 400 });
    await settle();
    expect(paths()).not.toContain("/v1/clear");
  });

  it("stops the preview when Obsidian goes to the back", async () => {
    companion();
    await settle();
    doc.visibilityState = "hidden";
    doc.fire("visibilitychange");
    await settle();
    expect(paths().at(-1)).toBe("/v1/off");
  });

  it("stops the preview when the pen is put down or the setting turned off", async () => {
    const c = companion();
    await settle();
    ink = null;
    c.refresh();
    await settle();
    expect(paths().at(-1)).toBe("/v1/off");

    ink = {
      color: "#000000",
      size: 3,
      scale: 0.5,
      pages: [{ left: 60, top: 100, right: 660, bottom: 900 }],
    };
    c.refresh();
    await settle();
    expect(paths().at(-1)).toBe("/v1/state");
    enabled = false;
    c.settingsChanged();
    await settle();
    expect(paths().at(-1)).toBe("/v1/off");
  });

  it("takes the preview off when the plugin unloads", async () => {
    companion();
    await settle();
    for (const unload of unloads.splice(0)) unload();
    await settle();
    expect(paths().at(-1)).toBe("/v1/off");
  });
});
