/**
 * What the Text tool's bar asks its host to save (`Toolbar.saveTextTool`):
 * the pin only when the pin was the change. A notebook opened before
 * Settings › Start with › Text pinned the Text tool still holds the old pin;
 * a style change there must not write it back.
 */

import { describe, expect, it, vi } from "vitest";
vi.mock("obsidian", () => import("./fake-obsidian"));
const { Toolbar } = await import("../../src/view/toolbar");

type Fake = Record<string, unknown>;

function bar(pinned: boolean) {
  const sent: Array<[unknown, boolean | undefined, boolean]> = [];
  const t: Fake = Object.assign(Object.create(Toolbar.prototype), {
    state: { textPinned: pinned, textDragSize: false },
    callbacks: {
      onTextToolChange: (style: unknown, pin: boolean | undefined, drag: boolean) =>
        sent.push([style, pin, drag]),
    },
    newTextStyle: () => ({ fontSize: 18 }),
  });
  const save = (pinChanged?: boolean) =>
    (t.saveTextTool as (changed?: boolean) => void).call(t, pinChanged);
  return { save, sent };
}

describe("the Text tool's bar saves its pin only when the pin changed", () => {
  it("leaves the pin out of a style change, so an older bar cannot unpin", () => {
    const { save, sent } = bar(false);
    save();
    expect(sent).toEqual([[{ fontSize: 18 }, undefined, false]]);
  });

  it("sends the pin when the pin itself was tapped", () => {
    const { save, sent } = bar(true);
    save(true);
    expect(sent).toEqual([[{ fontSize: 18 }, true, false]]);
  });
});
