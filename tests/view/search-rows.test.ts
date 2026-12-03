/**
 * The search list's rows are rewritten, not made again (discussion #400):
 * making them cost the browser 0.5 to 1 s a key on a slowed laptop.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SearchResult } from "../../src/search/search-results";

vi.mock("obsidian", () => import("./fake-obsidian"));
const { SearchRows } = await import("../../src/view/search-rows");

let made = 0;
let written = 0;

class El {
  children: El[] = [];
  parent: El | null = null;
  text = "";
  readonly dataset: Record<string, string> = {};
  readonly classes = new Set<string>();
  private readonly on = new Map<string, Array<(event: unknown) => void>>();
  readonly ownerDocument = { addEventListener: () => undefined };

  constructor(readonly tag: string) {
    made++;
  }
  get firstChild(): El | null {
    return this.children[0] ?? null;
  }
  get nextSibling(): El | null {
    return this.parent?.children[this.parent.children.indexOf(this) + 1] ?? null;
  }
  insertBefore(el: El, before: El | null): void {
    el.detach();
    const at = before ? this.children.indexOf(before) : this.children.length;
    this.children.splice(at, 0, el);
    el.parent = this;
  }
  detach(): void {
    if (this.parent) this.parent.children = this.parent.children.filter((c) => c !== this);
    this.parent = null;
  }
  createSpan(options: { text?: string } = {}): El {
    const el = new El("span");
    el.text = options.text ?? "";
    this.insertBefore(el, null);
    return el;
  }
  setText(text: string): void {
    written++;
    this.children = [];
    this.text = text;
  }
  appendText(text: string): void {
    this.text += text;
  }
  setAttribute(): void {}
  toggleClass(name: string, on: boolean): void {
    if (on) this.classes.add(name);
    else this.classes.delete(name);
  }
  addEventListener(type: string, run: (event: unknown) => void): void {
    this.on.set(type, [...(this.on.get(type) ?? []), run]);
  }
  fire(type: string, event: object = {}): void {
    for (const run of this.on.get(type) ?? []) {
      run({ stopPropagation: () => undefined, preventDefault: () => undefined, ...event });
    }
  }
}

const result = (n: number, before = "a "): SearchResult => ({
  pageIndex: n,
  kind: "pdf",
  nth: 0,
  snippet: { kind: "pdf", before, match: "tcp", after: " b" },
});
const list = (count: number, before?: string): SearchResult[] =>
  Array.from({ length: count }, (_, n) => result(n, before));

describe("SearchRows", () => {
  beforeEach(() => {
    vi.stubGlobal("createEl", (tag: string) => new El(tag));
    made = 0;
    written = 0;
  });
  afterEach(() => vi.unstubAllGlobals());

  function rows(choose: (result: SearchResult) => void = () => undefined) {
    const el = new El("div");
    const features = new El("div");
    el.insertBefore(features, null);
    return { el, features, rows: new SearchRows(el as unknown as HTMLElement, choose) };
  }

  it("makes no more rows than asked for, before what else is in the list", () => {
    const { el, features, rows: view } = rows();
    view.show(list(100), 30, null);
    expect(view.length).toBe(30);
    expect(el.children).toHaveLength(31);
    expect(el.children[30]).toBe(features);
    view.show(list(100), 60, null);
    expect(el.children[60]).toBe(features);
  });

  it("rewrites the rows there are, and leaves alone those that read the same", () => {
    const { el, rows: view } = rows();
    view.show(list(30), 30, null);
    const kept = [...el.children];
    made = written = 0;
    view.show(list(30), 30, null);
    expect([made, written]).toEqual([0, 0]);
    view.show(list(30, "other "), 30, null);
    expect(el.children).toEqual(kept);
    expect(written).toBeGreaterThan(0);
  });

  it("takes rows out and puts them back in order", () => {
    const { el, features, rows: view } = rows();
    view.show(list(5), 5, null);
    const kept = [...el.children];
    view.show([], 30, null);
    expect(el.children).toEqual([features]);
    expect(view.el(0)).toBeUndefined();
    view.show(list(5), 5, 2);
    expect(el.children).toEqual(kept);
    expect(kept.map((row) => row.classes.has("is-current"))).toEqual(
      [false, false, true, false, false].concat(false),
    );
    view.mark(4);
    expect([2, 4].map((at) => kept[at].classes.has("is-current"))).toEqual([false, true]);
  });

  it("chooses what was pressed, though the list was written again under the press", () => {
    const chosen: number[] = [];
    const { el, rows: view } = rows((r) => chosen.push(r.pageIndex));
    view.show([result(7), result(8)], 2, null);
    el.children[0].fire("pointerdown", { pointerId: 1 });
    view.show([result(3), result(7)], 2, null);
    el.children[0].fire("pointerleave");
    el.children[0].fire("click", { detail: 0 });
    el.children[0].fire("pointerdown", { pointerId: 1 });
    view.show([result(1), result(3)], 2, null);
    el.children[0].fire("click", { detail: 0 });
    expect(chosen).toEqual([3, 3]);
  });
});
