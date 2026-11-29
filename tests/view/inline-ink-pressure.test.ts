/**
 * `src/view/embed-inline-editor.ts` & `src/view/inline-editor-registry.ts`:
 * Handwrite Here blocks initialize `InkSurface.setInkPressure` from
 * `pressureWidth` and update both wet (`setPressure`) and dry
 * (`setInkPressure`) ink if the setting is toggled while a block is open.
 */

import { afterEach, describe, expect, it, vi } from "vitest";
import {
  claimInlineEditor,
  releaseInlineEditor,
  setActiveInlinePressureWidth,
} from "../../src/view/inline-editor-registry";

vi.mock("obsidian", () => import("./fake-obsidian"));
const { EmbedInlineEditor } = await import("../../src/view/embed-inline-editor");

describe("EmbedInlineEditor ink pressure parity", () => {
  const claimed: Array<Parameters<typeof releaseInlineEditor>[0]> = [];

  afterEach(() => {
    while (claimed.length > 0) {
      const ed = claimed.pop();
      if (ed) releaseInlineEditor(ed);
    }
  });

  it("updates both wet pen pressure and committed inkPressure when toggled live", () => {
    const setPressure = vi.fn();
    const setInkPressure = vi.fn();
    const editor = Object.create(EmbedInlineEditor.prototype) as {
      hostSlot: HTMLElement;
      filePath: string;
      close: () => Promise<boolean>;
      surface: { setPressure: typeof setPressure; setInkPressure: typeof setInkPressure };
      toolState: { tool: string; penType: string; pressureEnabled: boolean };
      setPressureWidth(enabled: boolean): void;
    };
    editor.surface = { setPressure, setInkPressure };
    editor.toolState = { tool: "pen", penType: "brush", pressureEnabled: true };
    const handle = {
      hostSlot: {} as HTMLElement,
      filePath: "note.notebook",
      close: async () => true,
      setPressureWidth: (enabled: boolean) => editor.setPressureWidth(enabled),
    };
    claimInlineEditor(handle);
    claimed.push(handle);

    setActiveInlinePressureWidth(false);
    expect(setPressure).toHaveBeenLastCalledWith(false);
    expect(setInkPressure).toHaveBeenLastCalledWith(false);

    setActiveInlinePressureWidth(true);
    expect(setPressure).toHaveBeenLastCalledWith(true);
    expect(setInkPressure).toHaveBeenLastCalledWith(true);

    // Ballpoint is non-pressure-sensitive: wet pressure stays false while inkPressure turns on.
    editor.toolState.penType = "ball";
    setActiveInlinePressureWidth(true);
    expect(setPressure).toHaveBeenLastCalledWith(false);
    expect(setInkPressure).toHaveBeenLastCalledWith(true);
  });

  it("updates toolState.pressureEnabled even if toggled while the notebook is still loading", () => {
    const editor = Object.create(EmbedInlineEditor.prototype) as {
      surface: null;
      toolState: { tool: string; penType: string; pressureEnabled: boolean };
      setPressureWidth(enabled: boolean): void;
    };
    editor.surface = null;
    editor.toolState = { tool: "pen", penType: "brush", pressureEnabled: true };
    const handle = {
      hostSlot: {} as HTMLElement,
      filePath: "note.notebook",
      close: async () => true,
      setPressureWidth: (enabled: boolean) => editor.setPressureWidth(enabled),
    };
    claimInlineEditor(handle);
    claimed.push(handle);

    setActiveInlinePressureWidth(false);
    expect(editor.toolState.pressureEnabled).toBe(false);

    setActiveInlinePressureWidth(true);
    expect(editor.toolState.pressureEnabled).toBe(true);
  });
});
