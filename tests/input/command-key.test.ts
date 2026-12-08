/** `src/input/command-key.ts` — Cmd and Ctrl as the window's own key events show them (FineNotes#439). */

import { describe, expect, it } from "vitest";
import { CommandKeyWatch, type KeyInput } from "../../src/input/command-key";

function key(value: string, flags: Partial<KeyInput> = {}): KeyInput {
  return { key: value, metaKey: false, ctrlKey: false, ...flags };
}

const MAC = true;
const PC = false;

describe("CommandKeyWatch", () => {
  it("holds nothing until a key-down is heard", () => {
    const watch = new CommandKeyWatch();
    expect(watch.held(MAC)).toBe(false);
    expect(watch.held(PC)).toBe(false);
  });

  it("holds Cmd from its key-down to its key-up, on a Mac only", () => {
    const watch = new CommandKeyWatch();
    watch.keyDown(key("Meta", { metaKey: true }));
    expect(watch.held(MAC)).toBe(true);
    expect(watch.held(PC)).toBe(false);
    watch.keyUp(key("Meta"));
    expect(watch.held(MAC)).toBe(false);
  });

  it("holds Ctrl from its key-down to its key-up, off a Mac only", () => {
    const watch = new CommandKeyWatch();
    watch.keyDown(key("Control", { ctrlKey: true }));
    expect(watch.held(PC)).toBe(true);
    expect(watch.held(MAC)).toBe(false);
    watch.keyUp(key("Control"));
    expect(watch.held(PC)).toBe(false);
  });

  it("takes the Windows key's older name for Cmd's", () => {
    const watch = new CommandKeyWatch();
    watch.keyDown(key("OS", { metaKey: true }));
    expect(watch.held(MAC)).toBe(true);
  });

  it("never believes another key's stale flag: only Cmd's own key-down holds it", () => {
    const watch = new CommandKeyWatch();
    // WebKit after a missed key-up: every key still reports Cmd.
    watch.keyDown(key("z", { metaKey: true }));
    watch.keyUp(key("z", { metaKey: true }));
    watch.keyDown(key("c", { ctrlKey: true }));
    expect(watch.held(MAC)).toBe(false);
    expect(watch.held(PC)).toBe(false);
  });

  it("keeps the key through a chord, and lets go when a key says it is up", () => {
    const watch = new CommandKeyWatch();
    watch.keyDown(key("Meta", { metaKey: true }));
    watch.keyDown(key("z", { metaKey: true }));
    watch.keyUp(key("z", { metaKey: true }));
    expect(watch.held(MAC)).toBe(true);
    // Cmd's key-up went elsewhere; the next key shows it up.
    watch.keyDown(key("a"));
    expect(watch.held(MAC)).toBe(false);

    watch.keyDown(key("Control", { ctrlKey: true }));
    watch.keyUp(key("x"));
    expect(watch.held(PC)).toBe(false);
  });

  it("listens to a window's keys and focus and its document's visibility, until stopped", () => {
    const fake = (visibilityState = "visible") => {
      type Listener = EventListenerOrEventListenerObject | null;
      const listeners = new Map<string, Set<Listener>>();
      return {
        visibilityState,
        addEventListener: (type: string, listener: Listener) => {
          listeners.set(type, (listeners.get(type) ?? new Set()).add(listener));
        },
        removeEventListener: (type: string, listener: Listener) => {
          listeners.get(type)?.delete(listener);
        },
        emit: (type: string, event: unknown = {}) => {
          for (const listener of listeners.get(type) ?? [])
            (listener as EventListener)(event as Event);
        },
        get count() {
          return [...listeners.values()].reduce((sum, set) => sum + set.size, 0);
        },
      };
    };
    const win = fake();
    const doc = fake();
    const watch = new CommandKeyWatch();
    const stop = watch.listen(win, doc);

    win.emit("keydown", key("Meta", { metaKey: true }));
    expect(watch.held(MAC)).toBe(true);
    win.emit("keyup", key("Meta"));
    expect(watch.held(MAC)).toBe(false);

    win.emit("keydown", key("Meta", { metaKey: true }));
    win.emit("blur");
    expect(watch.held(MAC)).toBe(false);

    win.emit("keydown", key("Control", { ctrlKey: true }));
    doc.emit("visibilitychange");
    expect(watch.held(PC)).toBe(true);
    doc.visibilityState = "hidden";
    doc.emit("visibilitychange");
    expect(watch.held(PC)).toBe(false);

    stop();
    expect(win.count + doc.count).toBe(0);
  });

  it("forgets both when the window loses focus or the page is hidden", () => {
    const watch = new CommandKeyWatch();
    watch.keyDown(key("Meta", { metaKey: true }));
    watch.keyDown(key("Control", { metaKey: true, ctrlKey: true }));
    expect(watch.held(MAC)).toBe(true);
    expect(watch.held(PC)).toBe(true);
    watch.forget("blur");
    expect(watch.held(MAC)).toBe(false);
    expect(watch.held(PC)).toBe(false);
  });

  it("agrees with a press only on a key it saw held, and counts the presses it refused", () => {
    const watch = new CommandKeyWatch();
    // A press that reports nothing is no disagreement.
    expect(watch.agrees({ metaKey: false, ctrlKey: false }, MAC)).toBe(false);
    expect(watch.agrees({ metaKey: true, ctrlKey: false }, MAC)).toBe(false);
    expect(watch.agrees({ metaKey: false, ctrlKey: true }, PC)).toBe(false);
    expect(watch.report().refused).toBe(2);
    watch.keyDown(key("Meta", { metaKey: true }));
    expect(watch.agrees({ metaKey: true, ctrlKey: false }, MAC)).toBe(true);
    // Held, but the press says it is up: the press wins.
    expect(watch.agrees({ metaKey: false, ctrlKey: false }, MAC)).toBe(false);
    expect(watch.report().refused).toBe(2);
  });

  it("reports what it holds and what let go of it last", () => {
    const watch = new CommandKeyWatch();
    expect(watch.report()).toEqual({ meta: false, ctrl: false, letGo: null, refused: 0 });
    watch.keyDown(key("Meta", { metaKey: true }));
    expect(watch.report()).toMatchObject({ meta: true, letGo: null });
    watch.keyUp(key("Meta"));
    expect(watch.report()).toMatchObject({ meta: false, letGo: "key-up" });
    watch.keyDown(key("Control", { ctrlKey: true }));
    watch.keyDown(key("a"));
    expect(watch.report()).toMatchObject({ ctrl: false, letGo: "other-key" });
    watch.keyDown(key("Meta", { metaKey: true }));
    watch.forget("hidden");
    expect(watch.report().letGo).toBe("hidden");
    // Nothing held: forgetting again says nothing new.
    watch.forget("blur");
    expect(watch.report().letGo).toBe("hidden");
  });
});
