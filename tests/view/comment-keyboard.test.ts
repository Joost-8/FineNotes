/**
 * A comment's card on a tablet: the pencil lets go of its field and takes it
 * again at once, which must not end the state that keeps the page in view
 * over the keyboard; and in a window of its own the card still hears that
 * window going away, so words being typed are kept.
 */

import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("obsidian", () => import("./fake-obsidian"));

const { DialogKeyboard } = await import("../../src/view/dialog-keyboard");
const { CommentLayer } = await import("../../src/view/comment-layer");

type Listener = (event: object) => void;

/** Something with listeners, which `fire` calls. */
function target() {
  const heard = new Map<string, Set<Listener>>();
  return {
    addEventListener: (type: string, f: Listener) =>
      heard.set(type, (heard.get(type) ?? new Set()).add(f)),
    removeEventListener: (type: string, f: Listener) => heard.get(type)?.delete(f),
    fire: (type: string) => heard.get(type)?.forEach((f) => f({})),
    count: (type: string) => heard.get(type)?.size ?? 0,
  };
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("the keyboard under a field", () => {
  function typing() {
    vi.useFakeTimers();
    const classes = new Set<string>();
    vi.stubGlobal("window", globalThis);
    vi.stubGlobal("document", {
      body: {
        addClass: (name: string) => classes.add(name),
        removeClass: (name: string) => classes.delete(name),
      },
    });
    vi.stubGlobal("getComputedStyle", () => ({ getPropertyValue: () => "0px" }));
    const field = { ...target(), isConnected: true };
    const modal = { addClass: () => undefined };
    const el = field as unknown as HTMLElement;
    new DialogKeyboard(modal as unknown as HTMLElement, { pad: true }).watch(el, el);
    return { field, on: () => classes.has("goodobsidian-dialog-typing") };
  }

  it("stays while the same field is let go of and taken again at once", () => {
    const { field, on } = typing();
    field.fire("focus");
    field.fire("blur");
    field.fire("focus");
    vi.advanceTimersByTime(3000);
    expect(on()).toBe(true);
  });

  it("goes once the field is left", () => {
    const { field, on } = typing();
    field.fire("focus");
    expect(on()).toBe(true);
    field.fire("blur");
    vi.advanceTimersByTime(3000);
    expect(on()).toBe(false);
  });
});

describe("a comment's card in a notebook moved to another window", () => {
  it("hears that window go away, and no longer the old one", () => {
    const from = { ...target(), visibilityState: "visible" };
    const to = { ...target(), visibilityState: "visible" };
    let moved: () => void = () => undefined;
    const stopped = vi.fn();
    const surfaceEl = {
      ownerDocument: from,
      onWindowMigrated: (f: () => void) => {
        moved = f;
        return stopped;
      },
    };
    const layer = new CommentLayer({
      surfaceEl,
      scrollEl: target(),
      paperEl: { createDiv: () => ({}) },
    } as unknown as ConstructorParameters<typeof CommentLayer>[0]);
    expect(from.count("visibilitychange")).toBe(1);

    surfaceEl.ownerDocument = to;
    moved();
    expect(from.count("visibilitychange")).toBe(0);
    expect(to.count("visibilitychange")).toBe(1);

    const close = vi.spyOn(layer, "close").mockImplementation(() => undefined);
    Object.assign(layer, { card: { editing: true } });
    to.fire("visibilitychange");
    expect(close).not.toHaveBeenCalled();
    to.visibilityState = "hidden";
    to.fire("visibilitychange");
    expect(close).toHaveBeenCalledTimes(1);

    Object.assign(layer, { card: null });
    layer.destroy();
    expect(to.count("visibilitychange")).toBe(0);
    expect(stopped).toHaveBeenCalled();
  });
});
