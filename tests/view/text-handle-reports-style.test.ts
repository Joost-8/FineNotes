/**
 * A box scaled by its corner square has a new font size, and the text pill
 * shows it as soon as the finger lifts, not only once the box is selected
 * again (FineNotes#494). `followTextHandle` is where every handle's drag
 * ends; it tells the host the box's style afresh.
 */

import { describe, expect, it, vi } from "vitest";

vi.mock("obsidian", () => import("./fake-obsidian"));
const { InkSurface } = await import("../../src/view/ink-surface");

type Fake = Record<string, unknown>;

/** A handle that records its listeners, so a test can lift the pointer. */
function fakeHandle() {
  const listeners = new Map<string, (e: unknown) => void>();
  return {
    listeners,
    addEventListener: (type: string, fn: (e: unknown) => void) => listeners.set(type, fn),
    removeEventListener: (type: string) => listeners.delete(type),
    hasPointerCapture: () => false,
    releasePointerCapture: vi.fn(),
  };
}

describe("a text box's handle drag (FineNotes#494)", () => {
  it("reports the box's new font size to the pill when the corner lifts", () => {
    const live = { id: "t1", fontSize: 16, color: "#000000" };
    const view = { pageId: "p1", id: "t1", root: { removeClass: vi.fn() } };
    const onTextEditing = vi.fn();
    const s: Fake = Object.assign(Object.create(InkSurface.prototype), {
      heldText: view,
      textFieldBox: null,
      textFrameDrag: "t1",
      callbacks: { onTextEditing },
      liveTextBox: () => live,
      editingTextView: () => null,
      syncTextBoxes: vi.fn(),
      reportTextAnchor: vi.fn(),
    });
    const handle = fakeHandle();
    const follow = (s as unknown as { followTextHandle: (...a: unknown[]) => void })
      .followTextHandle;
    // The corner's commit: `ScaleElements` scales the box's font size.
    follow.call(s, view, handle, 7, vi.fn(), () => {
      live.fontSize = 24;
    });
    handle.listeners.get("pointerup")?.({ pointerId: 7 });

    expect(onTextEditing).toHaveBeenLastCalledWith(expect.objectContaining({ fontSize: 24 }));
  });
});
