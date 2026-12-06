/**
 * The MathJax client never downloads: the file comes only from the user's
 * Download (the card, Settings › Models). Without it, every formula goes to
 * the built-in layout, and the file is looked for again on the next one.
 */

import { describe, expect, it, vi } from "vitest";
import type { AssetStore } from "../../src/downloads/model-store";
import { MathJaxClient } from "../../src/view/mathjax-client";

describe("MathJaxClient", () => {
  it("declines without the file, never downloads it, and looks again next time", async () => {
    const store = {
      bytes: vi.fn(() => Promise.resolve(null)),
      download: vi.fn(() => Promise.resolve(true)),
      check: vi.fn(),
    };
    const client = new MathJaxClient(store as unknown as AssetStore);
    expect(await client.typeset("x", 20)).toBeNull();
    expect(await client.typeset("y", 20)).toBeNull();
    expect(store.download).not.toHaveBeenCalled();
    expect(store.bytes).toHaveBeenCalledTimes(2);
  });
});
