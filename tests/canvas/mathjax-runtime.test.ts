/**
 * The MathJax worker a device downloads is used only when it is exactly the
 * pinned file (src/canvas/mathjax-asset.ts). The file is built from the
 * worker's sources, so a change to them (the SVG reading, the layout, the
 * engine) changes the file: this fails until a new file is built, published
 * as a new release and pinned, or devices would keep the old one.
 */

import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { MATHJAX_RUNTIME } from "../../src/canvas/mathjax-asset";

describe("the downloaded MathJax worker", () => {
  it("is the file the plugin pins", () => {
    const dir = mkdtempSync(join(tmpdir(), "fn-mathjax-"));
    try {
      execFileSync(process.execPath, ["scripts/mathjax-runtime.mjs", dir], { stdio: "pipe" });
      const pinned = MATHJAX_RUNTIME.files[0];
      const bytes = readFileSync(join(dir, pinned.name));
      expect({
        bytes: bytes.length,
        sha256: createHash("sha256").update(bytes).digest("hex"),
      }).toEqual({ bytes: pinned.bytes, sha256: pinned.sha256 });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 60_000);
});
