/**
 * The pen type row is the only way to the highlighter without a keyboard:
 * the toolbar has no highlighter button, as in GoodNotes, where the
 * highlighter is a pen type. From 0.1.2 to 1.0.0 the pen menu showed only
 * the three pens, and the highlighter could not be picked on an iPad.
 */
import { describe, expect, it, vi } from "vitest";
import type { FakeEl } from "../fakes/obsidian";

vi.mock("obsidian", () => import("../fakes/obsidian"));

const { Toolbar, penRowTypes, penTypeFor } = await import("../../src/view/toolbar");
const { FakeEl: Element } = await import("../fakes/obsidian");

describe("the pen type row", () => {
  it("offers the highlighter as well as the four pens", () => {
    expect(penRowTypes({} as never).map((spec) => spec.id)).toEqual([
      "fountain",
      "ball",
      "brush",
      "calligraphy",
      "highlighter",
    ]);
  });

  it("shows them in the order the user put them in, and every one", () => {
    const state = { penTypeOrder: ["highlighter", "brush"] } as never;
    expect(penRowTypes(state).map((spec) => spec.id)).toEqual([
      "highlighter",
      "brush",
      "fountain",
      "ball",
      "calligraphy",
    ]);
  });

  it("switches to the highlighter tool when the highlighter is chosen", () => {
    const highlighter = penRowTypes({} as never).find((spec) => spec.id === "highlighter");
    expect(highlighter).toMatchObject({ tool: "highlighter", label: "Highlighter" });
  });

  it("keeps the pen button's type in step with the highlighter tool", () => {
    expect(penTypeFor({ tool: "highlighter" } as never).id).toBe("highlighter");
    expect(penTypeFor({ tool: "pen" } as never).id).toBe("fountain");
  });
});

describe("saved pens on the toolbar (FineNotes#24, #25)", () => {
  async function toolbar(tool: string, practice = false) {
    const { Toolbar } = await import("../../src/view/toolbar");
    const calls: string[] = [];
    const state = { tool, color: "#000000", size: 3, pressureEnabled: false } as Record<
      string,
      unknown
    >;
    const bar = Object.assign(Object.create(Toolbar.prototype) as object, {
      state,
      practice,
      drawingTool: "pen",
      optionsTool: tool,
      optionsVisible: true,
      tuckedTools: new Set(),
      callbacks: {
        onColorChange: (c: string) => calls.push(`color(${c})`),
        onSizeChange: (s: number) => calls.push(`size(${s})`),
        onToolChange: (t: string) => calls.push(`tool(${t})`),
        onPressureToggle: (on: boolean) => calls.push(`pressure(${on})`),
        onPenTypeChange: (spec: { id: string }) => calls.push(`type(${spec.id})`),
        pressureAllowed: () => true,
      },
      buildOptions: () => calls.push("build"),
      syncActive: () => undefined,
    }) as unknown as InstanceType<typeof Toolbar>;
    return { bar, state, calls };
  }

  it("writes with a saved pen: its type, colour and width, leaving the eraser for it", async () => {
    const { bar, state, calls } = await toolbar("eraser");
    bar.applySavedPen({ type: "highlighter", color: "#fab005", size: 5 });
    expect(state).toMatchObject({
      tool: "highlighter",
      penType: "highlighter",
      color: "#fab005",
      size: 5,
      pressureEnabled: false,
    });
    // The type first (a highlighter never used starts yellow), then the saved
    // pen's own colour and width over it.
    expect(calls).toEqual([
      "color(#fab005)",
      "tool(highlighter)",
      "pressure(false)",
      "type(highlighter)",
      "build",
      "color(#fab005)",
      "size(5)",
      "build",
    ]);
    // The highlighter keeps the saved pen's width as its own, with the colour.
    expect((state.penInks as Record<string, unknown>).highlighter).toEqual({
      color: "#fab005",
      size: 5,
    });
  });

  it("gives each pen type its own colour and row, and brings them back", async () => {
    const { bar, state } = await toolbar("pen");
    const { PEN_TYPES } = await import("../../src/view/toolbar");
    const spec = (id: string) => PEN_TYPES.find((type) => type.id === id)!;
    const choose = (id: string) =>
      (bar as unknown as { choosePenType: (s: unknown) => void }).choosePenType(spec(id));
    state.penType = "fountain";
    state.color = "#1971c2";
    state.penColors = ["#1971c2", "#e03131"];
    choose("brush");
    // Never used, the brush starts with the fountain pen's ink.
    expect(state.color).toBe("#1971c2");
    state.color = "#9c36b5";
    state.penColors = ["#9c36b5"];
    choose("fountain");
    expect(state).toMatchObject({ color: "#1971c2", penColors: ["#1971c2", "#e03131"] });
    choose("brush");
    expect(state).toMatchObject({ color: "#9c36b5", penColors: ["#9c36b5"] });
    // The highlighter starts yellow and keeps its own from then on.
    choose("highlighter");
    expect(state.color).toBe("#fab005");
  });

  it("deletes the first colour from the highlighter's row alone (#523)", async () => {
    const { bar, state } = await toolbar("highlighter");
    const rows = bar as unknown as {
      quickColors: () => string[];
      removePenColor: (color: string) => void;
      movePenColors: (shown: string[]) => void;
      choosePenType: (spec: unknown) => void;
      setPenColor: (color: string, replace?: string) => void;
    };
    Object.assign(bar, {
      palette: ["#1a1a1a", "#e03131", "#1971c2"],
      options: { reservedColors: ["#1a1a1a"] },
    });
    state.penType = "highlighter";
    state.color = "#1a1a1a";
    rows.removePenColor("#1a1a1a");
    // The pen goes on with the next colour, and black does not come back.
    expect(state.color).toBe("#e03131");
    expect(rows.quickColors()).toEqual(["#e03131", "#1971c2"]);
    rows.removePenColor("#e03131");
    rows.removePenColor("#1971c2");
    expect(rows.quickColors()).toEqual(["#1971c2"]);
    rows.choosePenType(penRowTypes({} as never).find((spec) => spec.id === "fountain"));
    state.penColors = ["#e03131"];
    expect(rows.quickColors().slice(0, 2)).toEqual(["#1a1a1a", "#e03131"]);
    rows.movePenColors(["#e03131", "#1a1a1a"]);
    expect(rows.quickColors().slice(0, 2)).toEqual(["#e03131", "#1a1a1a"]);
    // Picking over black changes the default colour, in the place black was moved to.
    rows.setPenColor("#00ff00", "#1a1a1a");
    expect(rows.quickColors().slice(0, 2)).toEqual(["#e03131", "#00ff00"]);
  });

  it("repaints the pen row's icons in each pen's colour", async () => {
    const { bar, state } = await toolbar("pen");
    const replaced: string[] = [];
    const row = (id: string) => ({
      isConnected: true,
      querySelector: () => ({ replaceWith: () => replaced.push(id) }),
      toggleClass: () => undefined,
    });
    Object.assign(bar, {
      toolButtons: new Map(),
      colorSwatches: new Map(),
      widthButtons: new Map(),
      eraserSizeButtons: new Map(),
      penTypeButtons: new Map([
        ["fountain", row("fountain")],
        ["highlighter", row("highlighter")],
      ]),
      shapeButtons: new Map(),
      // A bar with no width yet: the tool change has nothing to fit (fitBar).
      barEl: { getBoundingClientRect: () => ({ width: 0 }) },
    });
    state.penType = "fountain";
    // Just enough of a document to build the icons.
    const element = (): unknown => ({ setAttribute: () => undefined, append: () => undefined });
    vi.stubGlobal("activeDocument", {
      createElementNS: element,
      body: { hasClass: () => false },
    });
    const { Toolbar } = await import("../../src/view/toolbar");
    Toolbar.prototype.syncActive.call(bar);
    vi.unstubAllGlobals();
    expect(replaced).toEqual(["fountain", "highlighter"]);
  });

  it("keeps the pressure for a pressure pen, and refuses the highlighter in a practice file", async () => {
    const { bar, state } = await toolbar("pen");
    bar.applySavedPen({ type: "fountain", color: "#1971c2", size: 5 });
    expect(state).toMatchObject({ tool: "pen", penType: "fountain", pressureEnabled: true });
    const practice = await toolbar("pen", true);
    practice.bar.applySavedPen({ type: "highlighter", color: "#fab005", size: 5 });
    expect(practice.calls).toEqual([]);
  });

  it("puts a saved laser in hand as the laser, with its own look (FineNotes#374)", async () => {
    const { bar, state, calls } = await toolbar("pen");
    const laser = { type: "laser" as const, color: "#34c759", size: 5.2, hold: false };
    bar.applySavedPen(laser);
    expect(state).toMatchObject({ tool: "laser", laserFromTool: null, laserPen: laser });
    expect(state.laserPen).not.toBe(laser);
    expect(calls).toEqual(["tool(laser)", "build"]);
    // Leaving the laser puts the saved one down.
    (bar as unknown as { leaveToolFor(t: string): void }).leaveToolFor("pen");
    expect(state.laserPen).toBeNull();
  });

  /** A bar with saved pen `pen1` and saved laser `las1`, both pinned (FineNotes#374). */
  async function pinnedLaserBar(handButton: string | null) {
    const { defaultLayout, setPenSlot } = await import("../../src/view/toolbar-layout");
    const pen1 = { type: "ball" as const, color: "#1971c2", size: 2, id: "pen1" };
    const las1 = { type: "laser" as const, color: "#34c759", size: 3.6, hold: true, id: "las1" };
    const layout = setPenSlot(
      setPenSlot(defaultLayout(), "saved:pen1" as never, true),
      "saved:las1" as never,
      true,
    );
    const made = await toolbar("pen");
    Object.assign(made.state, { penType: "fountain" });
    Object.assign(made.bar, {
      layoutNow: layout,
      handButton,
      mainPen: { type: "fountain", color: "#000000", size: 3 },
      penButtonRecent: ["fountain"],
      closePopover: () => undefined,
    });
    (made.bar as unknown as { callbacks: Record<string, unknown> }).callbacks.savedPens = () => [
      pen1,
      las1,
    ];
    const bar = made.bar as unknown as {
      tapPenSlot(slot: string, button: null): void;
      penSlotInHand(): string | null;
      penButtonPen(): unknown;
      pressPenKey(key: { saved: string }, saved: unknown): void;
      applySavedPen(pen: unknown): void;
      handButton: string | null;
    };
    return { ...made, bar, las1 };
  }

  it("a pinned laser's button never takes over the pen's button (FineNotes#374)", async () => {
    const { bar, state } = await pinnedLaserBar(null);
    bar.tapPenSlot("saved:las1", null);
    expect(state.tool).toBe("laser");
    expect(bar.penSlotInHand()).toBe("saved:las1");
    // The pen's own button still holds the fountain pen in hand before.
    expect(bar.handButton).toBeNull();
    expect(bar.penButtonPen()).toBeNull();
  });

  it("marks the laser's own button, whichever way it came in hand (FineNotes#374)", async () => {
    const { bar, las1 } = await pinnedLaserBar("saved:pen1");
    // From the saved pens popover, with pinned pen 1 in hand before.
    bar.applySavedPen(las1);
    expect(bar.penSlotInHand()).toBe("saved:las1");
    // So pen 1's button gives pen 1 back, not a tuck of the laser's pill.
    bar.tapPenSlot("saved:pen1", null);
    expect(bar.penSlotInHand()).toBe("saved:pen1");
  });

  it("a saved laser's key in hand changes nothing (FineNotes#374)", async () => {
    const { bar, las1, calls } = await pinnedLaserBar(null);
    bar.tapPenSlot("saved:las1", null);
    const shown = (bar as unknown as { optionsVisible: boolean }).optionsVisible;
    calls.length = 0;
    bar.pressPenKey({ saved: "las1" }, las1);
    expect(calls).toEqual([]);
    expect((bar as unknown as { optionsVisible: boolean }).optionsVisible).toBe(shown);
  });

  it("names the pen in hand as a saved pen would hold it", async () => {
    const { penOfState } = await import("../../src/view/toolbar");
    expect(penOfState({ tool: "highlighter", color: "#ff0000", size: 8 } as never)).toEqual({
      type: "highlighter",
      color: "#ff0000",
      size: 8,
    });
  });
});

describe("the pen menu from the pen's side button (stylus-click.ts)", () => {
  /** A stand-in element: its classes, and whether it is in the document. */
  const el = (name: string, classes: string[] = [], connected = true) => ({
    name,
    isConnected: connected,
    style: { display: "" },
    hasClass: (cls: string) => classes.includes(cls),
  });

  async function bar(parts: { popover?: unknown; typeShown?: boolean; pen?: unknown }) {
    const { Toolbar } = await import("../../src/view/toolbar");
    const opened: string[] = [];
    const type = el("pen type");
    const toolbar = Object.assign(Object.create(Toolbar.prototype) as object, {
      state: { tool: "pen", penType: "fountain", color: "#000000", size: 3 },
      popover: parts.popover ?? null,
      penTypeButtons: new Map(parts.typeShown === undefined ? [] : [["fountain", type]]),
      optionsEl: el("pill", parts.typeShown === false ? ["is-collapsed"] : []),
      penToolButton: parts.pen === undefined ? el("bar pen") : parts.pen,
      moreButton: el("more"),
      barEl: el("bar"),
      openPenMenu: (from: { name: string }) => opened.push(`open from ${from.name}`),
      closePopover: () => opened.push("close"),
    }) as unknown as InstanceType<typeof Toolbar>;
    return { toolbar, opened };
  }

  it("hangs from the pen in hand's button while the pen's options show", async () => {
    const { toolbar, opened } = await bar({ typeShown: true });
    toolbar.togglePenMenu();
    expect(opened).toEqual(["open from pen type"]);
  });

  it("hangs from the pen on the bar when the options are tucked away, else from ⋯", async () => {
    const tucked = await bar({ typeShown: false });
    tucked.toolbar.togglePenMenu();
    expect(tucked.opened).toEqual(["open from bar pen"]);
    const folded = await bar({ pen: el("bar pen", ["is-overflowed"]) });
    folded.toolbar.togglePenMenu();
    expect(folded.opened).toEqual(["open from more"]);
  });

  it("closes whichever popover is open: the next click shuts what the last one opened", async () => {
    const { toolbar, opened } = await bar({ popover: {}, typeShown: true });
    toolbar.togglePenMenu();
    expect(opened).toEqual(["close"]);
  });
});

describe("the laser pointer's pill", () => {
  const globals = globalThis as unknown as Record<string, unknown>;

  /** The pill's elements, built with a document standing in for Obsidian's. */
  function laserPill(laserColor = "#ff3b30", laserSustain = true, laserPen: unknown = null) {
    const optionsEl = new Element("div");
    const changes: string[] = [];
    const sustainChanges: boolean[] = [];
    const opened: Array<{ kind: string; current: string }> = [];
    const bar = Object.assign(Object.create(Toolbar.prototype) as object, {
      optionsEl,
      state: { tool: "laser", color: "#1a1a1a", size: 3, recentColors: [], laserPen },
      callbacks: {
        onLaserColorChange: (color: string) => changes.push(color),
        onLaserSustainChange: (on: boolean) => sustainChanges.push(on),
      },
      options: { laserColor: () => laserColor, laserSustain: () => laserSustain },
      pillDock: { dock: "bottom" },
      widthButtons: new Map(),
      colorSwatches: new Map(),
      toggleColorPopover: (
        kind: string,
        _anchor: unknown,
        current: string,
        _pick: (color: string) => void,
      ) => opened.push({ kind, current }),
      buildOptions: () => undefined,
      syncActive: () => undefined,
    }) as unknown as { laserPill: { build(): void } };
    globals.activeDocument = {
      createElementNS: () => new Element("svg"),
      body: { hasClass: () => false },
    };
    try {
      bar.laserPill.build();
    } finally {
      delete globals.activeDocument;
    }
    return { bar, optionsEl, changes, sustainChanges, opened };
  }

  function all(el: FakeEl): FakeEl[] {
    return [el, ...el.children.flatMap(all)];
  }

  it("keeps the popup's icon and line, then one colour button with a caret", () => {
    const { optionsEl } = laserPill();
    const nodes = all(optionsEl);
    // The popup as it was: its icon, and its line of words.
    expect(nodes.some((node) => node.text.includes("Laser pointer (L)"))).toBe(true);
    expect(nodes.some((node) => node.classes.has("goodobsidian-tool-note-icon"))).toBe(true);
    // The Shape tool's colour well: one disc of the live colour, and its caret.
    const button = nodes.find((node) => node.classes.has("goodobsidian-shape-color"));
    expect(button?.tag).toBe("button");
    expect(button?.attrs["aria-label"]).toBe("Laser colour #ff3b30");
    const disc = nodes.find((node) => node.classes.has("goodobsidian-text-disc"));
    expect(disc?.style.background).toBe("#ff3b30");
    expect(nodes.some((node) => node.classes.has("goodobsidian-text-caret"))).toBe(true);
    // No palette in the pill itself, and nothing about strokes or widths.
    expect(nodes.some((node) => node.classes.has("goodobsidian-color-swatch"))).toBe(false);
    expect(nodes.some((node) => node.classes.has("goodobsidian-color-grid"))).toBe(false);
    expect(nodes.some((node) => node.classes.has("goodobsidian-width"))).toBe(false);
    expect(nodes.some((node) => node.classes.has("goodobsidian-sizes"))).toBe(false);
  });

  it("opens the Shape tool's own colour picker on a tap", () => {
    const { optionsEl, opened } = laserPill("#2a8ce0");
    const button = all(optionsEl).find((node) => node.classes.has("goodobsidian-shape-color"));
    expect(button).toBeDefined();
    button?.dispatch("click");
    expect(opened).toEqual([{ kind: "laser-color", current: "#2a8ce0" }]);
  });

  it("never paints its own icon", () => {
    const { optionsEl } = laserPill();
    for (const icon of all(optionsEl).filter((node) =>
      node.classes.has("goodobsidian-tool-note-icon"),
    )) {
      expect(icon.style.color).toBeUndefined();
    }
  });

  it("toggles Hold/Sustain in place (preserving button focus) and updates active text", () => {
    const on = laserPill("#ff3b30", true);
    const onNodes = all(on.optionsEl);
    const onToggle = onNodes.find(
      (n) => n.attrs["aria-label"] === "Hold laser trail before fading",
    );
    expect(onToggle?.classes.has("is-active")).toBe(true);
    expect(onToggle?.attrs["aria-pressed"]).toBe("true");
    expect(
      onNodes.some(
        (n) => !n.classes.has("is-ghost") && n.text.includes("holds a moment, then fades"),
      ),
    ).toBe(true);
    onToggle?.dispatch("click");
    expect(on.sustainChanges).toEqual([false]);
    expect(onToggle?.classes.has("is-active")).toBe(false);
    expect(onToggle?.attrs["aria-pressed"]).toBe("false");

    const off = laserPill("#ff3b30", false);
    const offNodes = all(off.optionsEl);
    const offToggle = offNodes.find(
      (n) => n.attrs["aria-label"] === "Hold laser trail before fading",
    );
    expect(offToggle?.classes.has("is-active")).toBe(false);
    expect(offToggle?.attrs["aria-pressed"]).toBe("false");
    expect(
      offNodes.some((n) => !n.classes.has("is-ghost") && n.text.includes("fades behind the pen")),
    ).toBe(true);
  });

  it("shows a saved laser in hand, and changes it in hand, never the default (FineNotes#374)", () => {
    const blue = { type: "laser", color: "#0a84ff", size: 3.6, hold: false, id: "las1" };
    const { bar, optionsEl, sustainChanges, opened } = laserPill("#ff3b30", true, blue);
    const nodes = all(optionsEl);
    const button = nodes.find((node) => node.classes.has("goodobsidian-shape-color"));
    expect(button?.attrs["aria-label"]).toBe("Laser colour #0a84ff");
    button?.dispatch("click");
    expect(opened).toEqual([{ kind: "laser-color", current: "#0a84ff" }]);
    const hold = nodes.find((n) => n.attrs["aria-label"] === "Hold laser trail before fading");
    expect(hold?.attrs["aria-pressed"]).toBe("false");
    hold?.dispatch("click");
    expect(sustainChanges).toEqual([]);
    const state = (bar as unknown as { state: { laserPen: unknown } }).state;
    expect(state.laserPen).toEqual({ ...blue, hold: true });
    expect(hold?.attrs["aria-pressed"]).toBe("true");
  });

  it("is not one of the pen types in the pen's row", () => {
    const ids = penRowTypes({} as never).map((spec) => spec.id);
    expect(ids).not.toContain("laser");
    expect(ids).toEqual(["fountain", "ball", "brush", "calligraphy", "highlighter"]);
  });
});
