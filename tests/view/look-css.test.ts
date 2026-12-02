/**
 * styles.css — the Looks section against `model/look.ts`: every style and
 * palette has its rules and no other has, and each palette's accent reads
 * where a look shows it (the pressed tool on its tint, a label on an accent
 * button), in light and in dark.
 */

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { contrastRatio } from "../../src/model/cover";
import { LOOK_PALETTES, LOOK_STYLES } from "../../src/model/look";

const css = readFileSync(new URL("../../styles.css", import.meta.url), "utf8");

type Mode = "light" | "dark";

/** Each palette's variables, by mode, from the rule that names its preview chip. */
function palettes(): Map<string, Record<Mode, Record<string, string>>> {
  const out = new Map<string, Record<Mode, Record<string, string>>>();
  const rule =
    /body\.theme-(light|dark) \.goodobsidian-look-preview\.is-palette-([a-z-]+),[^{}]*\{([^{}]*)\}/g;
  for (const [, mode, name, body] of css.matchAll(rule)) {
    const vars: Record<string, string> = {};
    for (const line of body.split(";")) {
      const pair = /^\s*(--[\w-]+):\s*([\s\S]+)$/.exec(line);
      if (pair) vars[pair[1]] = pair[2].replace(/\s+/g, " ").trim();
    }
    const entry = out.get(name) ?? ({} as Record<Mode, Record<string, string>>);
    entry[mode as Mode] = vars;
    out.set(name, entry);
  }
  return out;
}

const channels = (hex: string): number[] => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

/** `top` at `share` over `under`, as `color-mix(in srgb, …)` and a tint both give. */
function over(top: string, under: string, share: number): string {
  const a = channels(top);
  const b = channels(under);
  return `#${a
    .map((v, i) =>
      Math.round(v * share + b[i] * (1 - share))
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;
}

/** A hex colour as the `h, s%, l%` the accent's tint is written in. */
function hsl(hex: string): number[] {
  const [r, g, b] = channels(hex).map((v) => v / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l * 100];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h =
    max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, s * 100, l * 100];
}

/** The share of the accent in a pressed tool's fill (`--gob-accent-tint`). */
const TINT = 0.18;
/** WCAG: what a control's state needs against what is beside it. */
const MARK_MIN = 3;
/** WCAG AA for text. */
const TEXT_MIN = 4.5;

describe("the looks in styles.css", () => {
  const found = palettes();
  const named = LOOK_PALETTES.filter((id) => id !== "obsidian");

  it("has a light and a dark palette for every palette of look.ts, and no other", () => {
    expect([...found.keys()].sort()).toEqual([...named].sort());
    for (const id of named) {
      expect(Object.keys(found.get(id) ?? {}).sort()).toEqual(["dark", "light"]);
    }
  });

  it("has rules for every style of look.ts, and no other", () => {
    const styled = new Set(
      [...css.matchAll(/(?:finenotes-style-|\.is-style-)([a-z-]+)/g)].map((m) => m[1]),
    );
    expect([...styled].sort()).toEqual(LOOK_STYLES.filter((id) => id !== "default").sort());
  });

  for (const id of named) {
    for (const mode of ["light", "dark"] as const) {
      const vars = found.get(id)?.[mode] ?? {};
      const accent = vars["--interactive-accent"];
      const bar = vars["--background-secondary"];

      it(`${id}, ${mode}: the pressed tool reads on its tint`, () => {
        expect(contrastRatio(accent, over(accent, bar, TINT))).toBeGreaterThanOrEqual(MARK_MIN);
      });

      it(`${id}, ${mode}: a label reads on an accent button`, () => {
        expect(contrastRatio(vars["--text-on-accent"], accent)).toBeGreaterThanOrEqual(TEXT_MIN);
      });

      it(`${id}, ${mode}: the accent's hsl is its hex`, () => {
        const written = vars["--interactive-accent-hsl"].split(",").map((v) => parseFloat(v));
        const real = hsl(accent);
        // Hue wraps; a grey has none.
        const turn = Math.abs(written[0] - real[0]);
        if (real[1] > 1) expect(Math.min(turn, 360 - turn)).toBeLessThanOrEqual(1.5);
        expect(Math.abs(written[1] - real[1])).toBeLessThanOrEqual(1.5);
        expect(Math.abs(written[2] - real[2])).toBeLessThanOrEqual(1.5);
      });
    }
  }
});
