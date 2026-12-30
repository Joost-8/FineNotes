import { describe, expect, it, vi } from "vitest";
import { type ValueField, valueField } from "../../src/view/value-field";

/** An element that is only what the field asks of one. */
class FakeEl extends EventTarget {
  value = "";
  readonly classes = new Set<string>();
  readonly children: FakeEl[] = [];
  createDiv = (): FakeEl => this.add();
  createEl = (): FakeEl => this.add();
  createSpan = (): FakeEl => this.add();
  addClass = (cls: string): void => void this.classes.add(cls);
  removeClass = (cls: string): void => void this.classes.delete(cls);
  blur = (): void => void this.dispatchEvent(new Event("blur"));
  private add(): FakeEl {
    const el = new FakeEl();
    this.children.push(el);
    return el;
  }
}

function field(start = 6.5625) {
  let value = start;
  const taken = vi.fn();
  const panel = new FakeEl();
  const made: ValueField = valueField(
    panel as unknown as HTMLElement,
    new FakeEl() as unknown as HTMLElement,
    {
      label: "Spacing",
      unit: "mm",
      text: () => String(Number(value.toFixed(2))),
      take: (typed) => {
        const next = Number(typed.replace(",", "."));
        if (typed === "" || Number.isNaN(next)) return false;
        value = Math.min(26, next);
        taken(value);
        return true;
      },
    },
  );
  const input = made.input as unknown as FakeEl;
  const type = (text: string): void => {
    input.value = text;
    input.dispatchEvent(new Event("input"));
  };
  const key = (name: string): Event => {
    const event = Object.assign(new Event("keydown", { cancelable: true }), { key: name });
    vi.spyOn(event, "stopPropagation");
    input.dispatchEvent(event);
    return event;
  };
  return { made, input, panel, type, key, taken, set: (next: number) => (value = next) };
}

describe("a value typed beside a slider", () => {
  it("is taken once on Enter, and shown as it was kept", () => {
    const f = field();
    f.type("99");
    f.key("Enter");
    expect(f.taken.mock.calls).toEqual([[26]]);
    expect(f.input.value).toBe("26");
  });

  it("is taken when the field is left, or the panel closes", () => {
    const left = field();
    left.type("5,0");
    left.input.blur();
    expect(left.taken).toHaveBeenCalledWith(5);
    const closed = field();
    closed.type("5");
    closed.made.finish();
    closed.input.blur();
    expect(closed.taken.mock.calls).toEqual([[5]]);
  });

  it("is given up on Escape, which goes no further than the field", () => {
    const f = field();
    f.type("5");
    const event = f.key("Escape");
    expect(f.taken).not.toHaveBeenCalled();
    expect(f.input.value).toBe("6.56");
    expect(event.stopPropagation).toHaveBeenCalled();
  });

  it("is taken before another control of the panel acts, and then follows it", () => {
    const f = field();
    f.type("5");
    f.panel.dispatchEvent(new Event("pointerdown"));
    expect(f.taken).toHaveBeenCalledWith(5);
    f.set(8);
    f.made.sync();
    expect(f.input.value).toBe("8");
  });

  it("is not overwritten while it is typed", () => {
    const f = field();
    f.type("1");
    f.set(8);
    f.made.sync();
    expect(f.input.value).toBe("1");
  });

  it("marks what is no number on Enter, and puts the old one back when left", () => {
    const f = field();
    f.type("abc");
    f.key("Enter");
    expect(f.input.classes.has("is-invalid")).toBe(true);
    f.input.blur();
    expect(f.input.value).toBe("6.56");
    expect(f.input.classes.has("is-invalid")).toBe(false);
    expect(f.taken).not.toHaveBeenCalled();
  });

  it("changes nothing when nothing was typed, though the text is rounded", () => {
    const f = field();
    f.key("Enter");
    f.type("6.56");
    f.input.blur();
    expect(f.taken).not.toHaveBeenCalled();
  });
});
