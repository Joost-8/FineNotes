import { expect, it, vi } from "vitest";
import { DEFAULT_SETTINGS } from "../../src/settings-data";
import type { WritingGuideStyle } from "../../src/model/writing-guides";

vi.mock("obsidian", () => import("./fake-obsidian"));

const { bindWritingGuides } = await import("../../src/view/writing-guides");
const { Toolbar } = await import("../../src/view/toolbar");

function bind(settings: typeof DEFAULT_SETTINGS, path: string, save = vi.fn()) {
  const shown: Array<WritingGuideStyle | null> = [];
  const changed = vi.fn();
  const binding = bindWritingGuides({
    settings,
    save,
    path: () => path,
    apply: (style) => shown.push(style),
    changed,
  });
  return { binding, shown, changed, save };
}

it("keeps guides per notebook: turning one on leaves another off", () => {
  const settings = { ...DEFAULT_SETTINGS };
  const a = bind(settings, "A.md");
  const b = bind(settings, "B.md");
  expect(a.shown).toEqual([null]);

  a.binding.toggle();
  expect(a.binding.on()).toBe(true);
  expect(b.binding.on()).toBe(false);
  expect(a.shown.at(-1)).not.toBeNull();
  // B heard nothing: only views of A follow A.
  expect(b.shown).toEqual([null]);
  expect(a.save).toHaveBeenCalledOnce();
});

it("follows every view of one notebook (its view and its inline blocks)", () => {
  const settings = { ...DEFAULT_SETTINGS };
  const view = bind(settings, "A.md");
  const block = bind(settings, "A.md");
  view.binding.toggle();
  expect(block.binding.on()).toBe(true);
  expect(block.shown.at(-1)).not.toBeNull();
  expect(block.changed).toHaveBeenCalledTimes(2);
  block.binding.dispose();
  view.binding.toggle();
  expect(block.changed).toHaveBeenCalledTimes(2);
});

it("a new notebook starts in the look chosen last", () => {
  const settings = { ...DEFAULT_SETTINGS };
  const a = bind(settings, "A.md");
  settings.writingGuideNotebooks = { "A.md": { on: true, spacing: 64 } };
  a.binding.toggle();
  a.binding.toggle();
  expect(a.shown.at(-1)?.spacing).toBe(64);

  const b = bind(settings, "B.md");
  b.binding.toggle();
  expect(b.shown.at(-1)?.spacing).toBe(64);
});

it("shows a notebook's guides once its file loads, after binding with none (the view opens first)", () => {
  const settings = { ...DEFAULT_SETTINGS, writingGuideNotebooks: { "A.md": { on: true } } };
  let path: string | null = null;
  const shown: Array<WritingGuideStyle | null> = [];
  const binding = bindWritingGuides({
    settings,
    save: vi.fn(),
    path: () => path,
    apply: (style) => shown.push(style),
    changed: vi.fn(),
  });
  expect(shown).toEqual([null]);
  path = "A.md";
  binding.sync();
  expect(binding.on()).toBe(true);
  expect(shown.at(-1)).not.toBeNull();
  // Another file in the same tab: its own guides, not A's.
  path = "B.md";
  binding.sync();
  expect(shown.at(-1)).toBeNull();
});

it.each([
  ["guides", "addGuidesButton", "onWritingGuides", "toggleGuidesPopover"],
  ["ruler", "addRulerButton", "onRuler", "toggleRulerPopover"],
] as const)(
  "opens the %s popover from the right caret strip when horizontal and bottom strip when upright",
  (_kind, add, onToggleName, openName) => {
    interface MiniEl {
      classes: Set<string>;
      listeners: Map<string, Array<(e: unknown) => void>>;
      createEl: () => MiniEl;
      createSpan: () => MiniEl;
      setAttr: () => void;
      setAttribute: () => void;
      addClass: (c: string) => void;
      hasClass: (c: string) => boolean;
      addEventListener: (t: string, fn: (e: unknown) => void) => void;
      querySelector: () => null;
      empty: () => void;
      setText: () => void;
      getBoundingClientRect: () => DOMRect;
      click: (e: { detail: number; clientX: number; clientY: number }) => void;
    }
    const makeEl = (): MiniEl => {
      const classes = new Set<string>();
      const listeners = new Map<string, Array<(e: unknown) => void>>();
      const el: MiniEl = {
        classes,
        listeners,
        createEl: () => makeEl(),
        createSpan: () => makeEl(),
        setAttr: () => undefined,
        setAttribute: () => undefined,
        addClass: (c) => {
          classes.add(c);
        },
        hasClass: (c) => classes.has(c),
        addEventListener: (t, fn) => {
          const list = listeners.get(t) ?? [];
          list.push(fn);
          listeners.set(t, list);
        },
        querySelector: () => null,
        empty: () => undefined,
        setText: () => undefined,
        getBoundingClientRect: () =>
          ({ left: 0, top: 0, right: 58, bottom: 58, width: 58, height: 58 }) as DOMRect,
        click: (e) => {
          for (const fn of listeners.get("click") ?? []) fn(e);
        },
      };
      return el;
    };

    type FakeBar = Record<string, unknown>;
    const makeBar = (barDock: "top" | "bottom" | "left" | "right") => {
      const onWritingGuides = vi.fn();
      const toggleGuidesPopover = vi.fn();
      const closePopover = vi.fn();
      const bar: FakeBar = Object.assign(Object.create(Toolbar.prototype), {
        barDock,
        callbacks: { [onToggleName]: onWritingGuides },
        [openName]: toggleGuidesPopover,
        closePopover,
        fold: vi.fn(),
        caretMenus: new Map(),
      });
      const parent = makeEl();
      const button = (
        Toolbar.prototype as unknown as {
          [key: string]: (p: unknown) => MiniEl;
        }
      )[add].call(bar, parent);
      return { button, onWritingGuides, toggleGuidesPopover, closePopover };
    };

    // Horizontal (top): while on, right edge opens popover; left/body toggles off.
    const horiz = makeBar("top");
    horiz.button.addClass("is-on");
    horiz.button.click({ detail: 1, clientX: 52, clientY: 20 });
    expect(horiz.toggleGuidesPopover).toHaveBeenCalledOnce();
    expect(horiz.onWritingGuides).not.toHaveBeenCalled();

    horiz.button.click({ detail: 1, clientX: 20, clientY: 20 });
    expect(horiz.onWritingGuides).toHaveBeenCalledOnce();

    // Upright (left): while on, bottom strip opens popover; upper/right area toggles off.
    const upright = makeBar("left");
    upright.button.addClass("is-on");
    upright.button.click({ detail: 1, clientX: 20, clientY: 52 });
    expect(upright.toggleGuidesPopover).toHaveBeenCalledOnce();
    expect(upright.onWritingGuides).not.toHaveBeenCalled();

    upright.button.click({ detail: 1, clientX: 52, clientY: 20 });
    expect(upright.onWritingGuides).toHaveBeenCalledOnce();

    // Keyboard activation (detail === 0) always toggles guides instead of opening popover.
    upright.button.click({ detail: 0, clientX: 20, clientY: 52 });
    expect(upright.onWritingGuides).toHaveBeenCalledTimes(2);
    expect(upright.toggleGuidesPopover).toHaveBeenCalledOnce();
  },
);

it("opens the Writing Guides menu sheet with an on/off switch and keeps it open when toggled off", () => {
  interface SwitchEl {
    tag: string;
    classes: Set<string>;
    attrs: Map<string, string>;
    children: SwitchEl[];
    listeners: Map<string, Array<() => void>>;
    createDiv: (opts?: { cls?: string }) => SwitchEl;
    createEl: (tag: string, opts?: { cls?: string; attr?: Record<string, string> }) => SwitchEl;
    createSpan: (opts?: { cls?: string; text?: string }) => SwitchEl;
    addClass: (...c: string[]) => void;
    toggleClass: (c: string, on: boolean) => void;
    hasClass: (c: string) => boolean;
    setAttribute: (k: string, v: string) => void;
    addEventListener: (t: string, fn: () => void) => void;
    click: () => void;
  }
  const makeNode = (tag = "div", opts?: { cls?: string; attr?: Record<string, string> }) => {
    const classes = new Set<string>((opts?.cls ?? "").split(/\s+/).filter(Boolean));
    const attrs = new Map<string, string>(Object.entries(opts?.attr ?? {}));
    const listeners = new Map<string, Array<() => void>>();
    const children: SwitchEl[] = [];
    const el: SwitchEl = {
      tag,
      classes,
      attrs,
      children,
      listeners,
      createDiv: (o) => {
        const c = makeNode("div", o);
        children.push(c);
        return c;
      },
      createEl: (t, o) => {
        const c = makeNode(t, o);
        children.push(c);
        return c;
      },
      createSpan: (o) => {
        const c = makeNode("span", o);
        children.push(c);
        return c;
      },
      addClass: (...cs) => {
        for (const c of cs) classes.add(c);
      },
      toggleClass: (c, on) => {
        if (on) classes.add(c);
        else classes.delete(c);
      },
      hasClass: (c) => classes.has(c),
      setAttribute: (k, v) => {
        attrs.set(k, v);
      },
      addEventListener: (t, fn) => {
        const list = listeners.get(t) ?? [];
        list.push(fn);
        listeners.set(t, list);
      },
      click: () => {
        for (const fn of listeners.get("click") ?? []) fn();
      },
    };
    return el;
  };

  let enabled = true;
  const onWritingGuides = vi.fn(() => {
    enabled = !enabled;
  });
  const renderWritingGuides = vi.fn(() => vi.fn());
  const closePopover = vi.fn();
  const keepPopoverInside = vi.fn();
  const popover = makeNode("div");
  const body = makeNode("div");
  const guidesButton = makeNode("button");
  guidesButton.addClass("is-on");

  const bar = Object.assign(Object.create(Toolbar.prototype), {
    popoverKind: null as string | null,
    popover,
    guidesButton,
    state: { tool: "pen" },
    callbacks: {
      onWritingGuides,
      writingGuidesEnabled: () => enabled,
      renderWritingGuides,
    },
    openPopover: vi.fn((kind: string) => {
      bar.popoverKind = kind;
      return body;
    }),
    closePopover,
    keepPopoverInside,
    syncAccessoriesMark: vi.fn(),
    fitBar: vi.fn(),
    placeIndicator: vi.fn(),
  });

  const anchor = makeNode("button");
  (
    Toolbar.prototype as unknown as { openGuidesFromMenu: (a: unknown) => void }
  ).openGuidesFromMenu.call(bar, anchor);

  expect(bar.popoverKind).toBe("guides-menu");
  expect(renderWritingGuides).toHaveBeenCalledOnce();
  const switchList = body.children.find((c) => c.classes.has("goodobsidian-switch-list"));
  expect(switchList).toBeDefined();
  const switchBtn = switchList?.children[0];
  expect(switchBtn?.attrs.get("role")).toBe("switch");
  expect(switchBtn?.attrs.get("aria-checked")).toBe("true");

  // Flipping the switch off toggles guides, updates aria-checked, and keeps the menu sheet open.
  switchBtn?.click();
  expect(onWritingGuides).toHaveBeenCalledOnce();
  expect(switchBtn?.attrs.get("aria-checked")).toBe("false");
  bar.syncWritingGuides();
  expect(closePopover).not.toHaveBeenCalled();

  // External state sync (e.g. another view of the same notebook) keeps the switch accurate
  // and prevents the next tap from inverting.
  enabled = true;
  bar.syncWritingGuides();
  expect(switchBtn?.hasClass("is-on")).toBe(true);
  expect(switchBtn?.attrs.get("aria-checked")).toBe("true");
  switchBtn?.click();
  expect(enabled).toBe(false);
  expect(switchBtn?.hasClass("is-on")).toBe(false);
  expect(switchBtn?.attrs.get("aria-checked")).toBe("false");

  // Falling back when renderWritingGuides is absent toggles directly.
  bar.callbacks.renderWritingGuides = undefined;
  (
    Toolbar.prototype as unknown as { openGuidesFromMenu: (a: unknown) => void }
  ).openGuidesFromMenu.call(bar, anchor);
  expect(onWritingGuides).toHaveBeenCalledTimes(3);
});

it("routes folded Writing Guides taps in the overflow menu through openGuidesFromMenu", () => {
  const fold = vi.fn();
  const openGuidesFromMenu = vi.fn();
  const makeEl = () => {
    const el: Record<string, unknown> = {
      createEl: () => makeEl(),
      createSpan: () => makeEl(),
      setAttr: () => undefined,
      setAttribute: () => undefined,
      addClass: () => undefined,
      addEventListener: () => undefined,
      querySelector: () => null,
      empty: () => undefined,
      setText: () => undefined,
    };
    return el;
  };
  const bar = Object.assign(Object.create(Toolbar.prototype), {
    fold,
    openGuidesFromMenu,
    callbacks: { onWritingGuides: vi.fn() },
  });
  (Toolbar.prototype as unknown as { addGuidesButton: (p: unknown) => void }).addGuidesButton.call(
    bar,
    makeEl(),
  );
  expect(fold).toHaveBeenCalledOnce();
  const foldHandler = fold.mock.calls[0]?.[4] as (anchor: unknown) => void;
  const moreAnchor = { id: "more" };
  foldHandler(moreAnchor);
  expect(openGuidesFromMenu).toHaveBeenCalledWith(moreAnchor);
});
