/**
 * What keeps a long text note light: a key reads back its own line only
 * (`src/view/note-changes.ts`), only sections near the screen hold a canvas
 * (`src/view/note-near.ts`), and no style rule looks at a line's neighbours.
 */

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { bothLines, linesChanged } from "../../src/view/note-changes";
import { NearSections, type NearSection } from "../../src/view/note-near";

interface Fake {
  parentNode: Fake | null;
}
const node = (parentNode: Fake | null): Fake => ({ parentNode });
const change = (target: Fake) => ({ target: target as unknown as Node, type: "characterData" });

describe("the lines a key changed", () => {
  const root = node(null);
  const line = node(root);
  const bold = node(line);
  const text = node(bold);
  const other = node(root);
  const read = (...targets: Fake[]): unknown =>
    linesChanged(root as unknown as Node, targets.map(change));

  it("is the paragraph around each change", () => {
    expect(read(text, line)).toEqual(new Set([line]));
    expect(read(text, other)).toEqual(new Set([line, other]));
    expect(read()).toEqual(new Set());
  });

  it("is the whole note when a line came or went, or a node left the page", () => {
    expect(read(text, root)).toBeNull();
    expect(read(node(node(null)))).toBeNull();
  });
});

describe("lines waiting to be drawn", () => {
  it("add up, and any of them stays any of them", () => {
    const [a, b] = [node(null), node(null)] as unknown as Node[];
    expect(bothLines(new Set([a]), new Set([b]))).toEqual(new Set([a, b]));
    expect(bothLines(null, new Set([a]))).toBeNull();
    expect(bothLines(new Set([a]), null)).toBeNull();
  });
});

describe("sections near the screen", () => {
  it("draws those on it or a screen away, and lets go of the others", async () => {
    const seen: Element[] = [];
    let tell: (entries: unknown[]) => void = () => {};
    class Observer {
      constructor(callback: (entries: unknown[]) => void) {
        tell = callback;
      }
      observe(el: Element): void {
        seen.push(el);
      }
      unobserve(el: Element): void {
        seen.splice(seen.indexOf(el), 1);
      }
      disconnect(): void {
        seen.length = 0;
      }
    }
    const box = (top: number, height: number) => ({
      getBoundingClientRect: () => ({ top, height, bottom: top + height }),
    });
    const pane = {
      ...box(100, 500),
      ownerDocument: {
        defaultView: {
          IntersectionObserver: Observer,
          ResizeObserver: class {
            observe(): void {}
          },
        },
      },
    };
    const near = new NearSections(pane as unknown as HTMLElement);
    const section = (top: number): NearSection & { drawn: boolean } => ({
      el: box(top, 200) as unknown as HTMLElement,
      drawn: false,
      setNear(is: boolean) {
        this.drawn = is;
      },
    });
    const [on, close, far] = [section(200), section(1000), section(3000)];
    for (const s of [on, close, far]) near.add(s);
    near.soon();
    await Promise.resolve();
    expect([on.drawn, close.drawn, far.drawn]).toEqual([true, true, false]);
    tell([
      { target: on.el, isIntersecting: false },
      { target: far.el, isIntersecting: true },
    ]);
    expect([on.drawn, far.drawn]).toEqual([false, true]);
    near.remove(far);
    expect(seen).toHaveLength(2);
    tell([{ target: far.el, isIntersecting: false }]);
    expect(far.drawn).toBe(true);
  });
});

describe("the note's styles", () => {
  it("never depend on a line's neighbours: the browser would restyle them all at every Enter", () => {
    const css = readFileSync("styles.css", "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    const slow: string[] = [];
    for (const [, selectors] of css.matchAll(/([^{}]+)\{/g)) {
      for (const selector of selectors.split(/,(?![^(]*\))/)) {
        const lines = /\.finenotes-note-(?:line|doc\s*>)/.exec(selector);
        const after = lines ? selector.slice(lines.index).replace(/\[[^\]]*\]/g, "") : "";
        if (/[+~]|:has\(|:nth|:last-child/.test(after)) slow.push(selector.trim());
      }
    }
    expect(slow).toEqual([]);
  });

  it("keep the scrollbar's room: without it a long note is laid out twice at every key", () => {
    const css = readFileSync("styles.css", "utf8");
    expect(/\n\.finenotes-note-scroll \{[^}]*scrollbar-gutter: stable/.test(css)).toBe(true);
  });
});
