/**
 * Background-aware low-contrast swatch rim (`swatchRim` / `parseCssRgb` in
 * `src/model/colors.ts`, `applySwatchRim` in `src/view/color-picker.ts`, and
 * rim/hover rules in `styles.css`).
 */

import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { parseCssRgb, swatchRim } from "../../src/model/colors";

vi.mock("obsidian", () => import("./fake-obsidian"));
const { applySwatchRim } = await import("../../src/view/color-picker");

const css = readFileSync(new URL("../../styles.css", import.meta.url), "utf8");

describe("parseCssRgb", () => {
  it("parses rgb, rgba, and CSS Color 4 slash syntax", () => {
    expect(parseCssRgb("rgb(30, 32, 36)")).toEqual({ r: 30, g: 32, b: 36, a: 1 });
    expect(parseCssRgb("rgba(255, 255, 255, 0.5)")).toEqual({ r: 255, g: 255, b: 255, a: 0.5 });
    expect(parseCssRgb("rgb(20 20 20 / 0.85)")).toEqual({ r: 20, g: 20, b: 20, a: 0.85 });
    expect(parseCssRgb("color(srgb 0.5 0.25 1 / 0.6)")).toEqual({
      r: 127.5,
      g: 63.75,
      b: 255,
      a: 0.6,
    });
    expect(parseCssRgb("color(srgb 0.5 invalid 1)")).toBeNull();
    expect(parseCssRgb("transparent")).toBeNull();
  });
});

describe("swatchRim", () => {
  const darkMenu = { r: 28, g: 28, b: 30 };
  const lightMenu = { r: 248, g: 248, b: 250 };

  it("adds a light rim for dark swatches on a dark menu and a dark rim for light swatches on a light menu", () => {
    expect(swatchRim("#1a1a1a", darkMenu)).toBe("light");
    expect(swatchRim("#000000", darkMenu)).toBe("light");
    expect(swatchRim("#ffffff", lightMenu)).toBe("dark");
    expect(swatchRim("#f1f3f5", lightMenu)).toBe("dark");
  });

  it("returns null when contrast against the menu background is already clear", () => {
    for (const color of ["#e03131", "#1971c2", "#2f9e44", "#f08c00", "#ffffff"]) {
      expect(swatchRim(color, darkMenu)).toBeNull();
    }
    for (const color of ["#e03131", "#1971c2", "#2f9e44", "#f08c00", "#1a1a1a"]) {
      expect(swatchRim(color, lightMenu)).toBeNull();
    }
  });
});

describe("applySwatchRim", () => {
  it("walks past transparent wrappers to inspect the menu surface background", async () => {
    const classes = new Set<string>();
    const styles = new Map<object, string>();
    const root = {};
    const menu = { parentElement: root };
    const row = { parentElement: menu };
    styles.set(row, "rgba(0, 0, 0, 0)");
    styles.set(menu, "rgb(26, 26, 28)");

    const doc = {
      documentElement: root,
      body: { hasClass: () => true },
      defaultView: {
        getComputedStyle: (node: object) => ({
          backgroundColor: styles.get(node) ?? "rgba(0, 0, 0, 0)",
        }),
      },
    };
    const el = {
      ownerDocument: doc,
      parentElement: row,
      addClass: (c: string) => classes.add(c),
      removeClass: (c: string) => classes.delete(c),
    };

    applySwatchRim(el as unknown as HTMLElement, "#1a1a1a", row as unknown as HTMLElement);
    expect(classes.has("is-rim-light")).toBe(true);
    expect(classes.has("is-rim-dark")).toBe(false);

    // Switching to a vivid colour clears the rim class.
    applySwatchRim(el as unknown as HTMLElement, "#e03131", row as unknown as HTMLElement);
    expect(classes.has("is-rim-light")).toBe(false);
    expect(classes.has("is-rim-dark")).toBe(false);

    // The Brutalist Look's color-mix() serializes to color(srgb ...).
    await Promise.resolve();
    styles.set(menu, "color(srgb 0.311765 0.311765 0.311765)");
    applySwatchRim(el as unknown as HTMLElement, "#4f4f4f", row as unknown as HTMLElement);
    expect(classes.has("is-rim-light")).toBe(true);

    // Light menu surface + white swatch adds a dark rim.
    await Promise.resolve();
    styles.set(menu, "rgb(252, 252, 252)");
    applySwatchRim(el as unknown as HTMLElement, "#ffffff", row as unknown as HTMLElement);
    expect(classes.has("is-rim-dark")).toBe(true);
  });
});

describe("swatch rim and hover CSS", () => {
  it("never grows the rim on hover and guards the disc's hover scale", () => {
    expect(css).not.toContain("is-rim-light:not(.is-active):hover::before");
    expect(css).not.toContain("is-rim-dark:not(.is-active):hover::before");
    const at = css.indexOf(".goodobsidian-color-swatch:hover .goodobsidian-color-disc");
    const media = css.lastIndexOf("@media (hover: hover) and (pointer: fine) {", at);
    expect(media).toBeGreaterThan(css.lastIndexOf("\n}\n", at));
  });

  it("reads each menu background once per render", async () => {
    const root = {};
    const menu = { parentElement: root };
    let reads = 0;
    const doc = {
      documentElement: root,
      body: { hasClass: () => true },
      defaultView: {
        getComputedStyle: () => {
          reads++;
          return { backgroundColor: "rgb(26, 26, 28)" };
        },
      },
    };
    const swatch = (): HTMLElement =>
      ({
        ownerDocument: doc,
        parentElement: menu,
        addClass: () => undefined,
        removeClass: () => undefined,
      }) as unknown as HTMLElement;
    const surface = menu as unknown as HTMLElement;
    for (let i = 0; i < 10; i++) applySwatchRim(swatch(), "#1a1a1a", surface);
    expect(reads).toBe(1);
    await Promise.resolve();
    applySwatchRim(swatch(), "#1a1a1a", surface);
    expect(reads).toBe(2);
  });

  it("inherits border-radius and corner-shape", () => {
    expect(css).toContain(
      ".goodobsidian-options button.goodobsidian-swatch.is-rim-light:not(.is-active)::before",
    );
    expect(css).toContain("border-radius: inherit;");
    expect(css).toContain("corner-shape: inherit;");
    expect(css).toContain(".goodobsidian-color-swatch:hover .goodobsidian-color-disc");
  });
});
