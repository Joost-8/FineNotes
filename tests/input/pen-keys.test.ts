/**
 * `src/input/pen-keys.ts`: a pen whose side buttons are Page Up and Page
 * Down (discussion #612). A press let go is a click; held as the pen lands,
 * it is the pen's button; a key-up that never comes does not stick.
 */
import { describe, expect, it } from "vitest";
import { KEY_SILENT_MS, PenKeys, isPenKey } from "../../src/input/pen-keys";
import { pressOverride } from "../../src/input/pen-modifiers";
import { CLICK_MAX_MS } from "../../src/input/stylus-click";

const plain = { metaKey: false, ctrlKey: false, altKey: false, shiftKey: false };
const press = (pointerType: string) => ({ ...plain, pointerType, button: 0, buttons: 1 });
const context = { mac: false, commandHeld: false, onPage: true };

describe("which keys", () => {
  it("takes Page Up and Page Down on their own only", () => {
    expect(isPenKey({ key: "PageUp", ...plain })).toBe(true);
    expect(isPenKey({ key: "PageDown", ...plain })).toBe(true);
    expect(isPenKey({ key: "ArrowDown", ...plain })).toBe(false);
    for (const mod of ["metaKey", "ctrlKey", "altKey", "shiftKey"])
      expect(isPenKey({ key: "PageUp", ...plain, [mod]: true })).toBe(false);
  });
});

describe("a click", () => {
  it("is one press let go again, its repeats not counted", () => {
    const keys = new PenKeys();
    keys.press("PageDown", false, 0, false);
    keys.press("PageDown", true, 500, false);
    keys.press("PageDown", true, 550, false);
    expect(keys.release("PageDown", 600)).toBe(true);
    expect(keys.release("PageDown", 610)).toBe(false);
  });

  it("is not a long hold, a press the pen used, or one while it was writing", () => {
    const long = new PenKeys();
    long.press("PageUp", false, 0, false);
    for (let t = 500; t <= CLICK_MAX_MS; t += 100) long.press("PageUp", true, t, false);
    expect(long.release("PageUp", CLICK_MAX_MS + 1)).toBe(false);

    const used = new PenKeys();
    used.press("PageUp", false, 0, false);
    used.touched();
    expect(used.release("PageUp", 200)).toBe(false);

    const writing = new PenKeys();
    writing.press("PageUp", false, 0, true);
    expect(writing.release("PageUp", 200)).toBe(false);
  });

  it("is not another key's key-up, nor a repeat whose press went elsewhere", () => {
    const keys = new PenKeys();
    keys.press("PageUp", false, 0, false);
    expect(keys.release("PageDown", 50)).toBe(false);
    expect(keys.held(60)).toBe(true);
    const late = new PenKeys();
    late.press("PageUp", true, 0, false);
    expect(late.release("PageUp", 50)).toBe(false);
  });
});

describe("the button held while the pen lands", () => {
  it("is the side button of that press, whatever the setting makes of it", () => {
    const keys = new PenKeys();
    keys.press("PageDown", false, 0, false);
    const held = keys.onto(press("pen"), 100);
    expect(pressOverride(held, { ...context, barrel: "erase" })).toBe("eraser");
    expect(pressOverride(held, { ...context, barrel: "lasso" })).toBe("select");
    expect(pressOverride(held, { ...context, barrel: "pan" })).toBe("pan");
    expect(pressOverride(held, { ...context, barrel: "none" })).toBeNull();
  });

  it("never reaches a mouse or a finger, nor a press after it was let go", () => {
    const keys = new PenKeys();
    keys.press("PageDown", false, 0, false);
    for (const type of ["mouse", "touch"]) {
      const other = press(type);
      expect(keys.onto(other, 100)).toBe(other);
    }
    keys.release("PageDown", 200);
    expect(keys.onto(press("pen"), 210).buttons).toBe(1);
  });

  it("lasts as long as the key repeats, and ends when it falls silent or focus goes", () => {
    const keys = new PenKeys();
    keys.press("PageUp", false, 0, false);
    for (let t = 500; t <= 5000; t += 50) keys.press("PageUp", true, t, false);
    expect(keys.held(5000 + KEY_SILENT_MS)).toBe(true);
    expect(keys.held(5001 + KEY_SILENT_MS)).toBe(false);
    keys.press("PageUp", false, 9000, false);
    expect(keys.release("PageUp", 9100)).toBe(true);
    keys.press("PageUp", false, 9500, false);
    keys.reset();
    expect(keys.held(9501)).toBe(false);
  });
});
