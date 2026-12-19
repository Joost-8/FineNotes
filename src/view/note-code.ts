/**
 * Code blocks on a text note's page: the colours of their words, and the
 * head over each (its language, and a copy button).
 *
 * The colours are Obsidian's own highlighter (`loadPrism`), laid over the
 * text as CSS highlights: not one element is added to a line, so typing,
 * the caret and autocorrect work as in any other line. Where a device has no
 * CSS highlights, code stays one colour.
 *
 * The head is drawn by the block's first line (its padding, `::before` and
 * `::after`) and a tap on it is found by its place, as a sum's answer is:
 * nothing that cannot be edited sits between the lines.
 */

import { Menu, Notice, loadPrism } from "obsidian";
import {
  CODE_COLOURS,
  CODE_LANGUAGES,
  codeBlockAt,
  codeLanguage,
  codeSpans,
  codeText,
  languageName,
  withLanguage,
  type CodeColour,
  type CodeToken,
} from "../model/note-code";
import type { NoteBlock, TextBlock } from "../model/text-note";
import { onWindowMoved, winOf } from "./host-window";

interface Prism {
  languages: Record<string, unknown>;
  tokenize(text: string, grammar: unknown): CodeToken[];
}

/** A window that can light ranges by name. */
interface LitWindow {
  CSS?: { highlights?: Map<string, Set<Range>> };
  Highlight?: new () => Set<Range>;
}

const NAME = "finenotes-code-";
/** A longer block stays one colour: reading it at every key would be felt. */
const MAX_CODE = 20_000;

/** Every coloured range this editor laid, by the block's first line. */
interface Painted {
  key: string;
  ranges: Array<[CodeColour, Range]>;
  /** The window's highlights they are in. */
  registry: Map<string, Set<Range>> | null;
}

export class CodePaint {
  private prism: Prism | null = null;
  private asked = false;
  private blocks: readonly NoteBlock[] = [];
  private readonly painted = new Map<string, Painted>();
  private readonly stopMoves: () => void;

  constructor(
    private readonly root: HTMLElement,
    private readonly lineOf: (id: string) => HTMLElement | undefined,
  ) {
    this.stopMoves = onWindowMoved(root, () => this.paint());
  }

  /** Colour the note's code blocks as they are now; blocks that did not change are left alone. */
  follow(blocks: readonly NoteBlock[]): void {
    if (blocks === this.blocks) return;
    this.blocks = blocks;
    this.paint();
  }

  /** Colour again what lost its colours: a pane that is moved empties every range in it. */
  paint(): void {
    const { blocks } = this;
    const seen = new Set<string>();
    for (let i = 0; i < blocks.length; i++) {
      const block = codeBlockAt(blocks, i);
      if (!block) continue;
      const first = blocks[block.from] as TextBlock;
      const language = codeLanguage(first.code);
      i = block.to;
      if (!language) continue;
      if (!this.prism) {
        this.load();
        return;
      }
      const text = codeText(blocks, block.from);
      const key = `${language}\n${text}`;
      const old = this.painted.get(first.id);
      seen.add(first.id);
      if (old?.key === key && old.ranges.every(([, range]) => !range.collapsed)) continue;
      this.clear(first.id);
      const grammar = this.prism.languages[language];
      if (!grammar || typeof grammar !== "object" || text.length > MAX_CODE) continue;
      const lines = blocks.slice(block.from, block.to + 1);
      const ranges = this.lay(lines, text, grammar);
      this.painted.set(first.id, { key, ranges, registry: this.highlights() });
    }
    for (const id of Array.from(this.painted.keys())) if (!seen.has(id)) this.clear(id);
  }

  destroy(): void {
    this.stopMoves();
    for (const id of Array.from(this.painted.keys())) this.clear(id);
  }

  private load(): void {
    if (this.asked || !this.highlights()) return;
    this.asked = true;
    void loadPrism().then(
      (prism: Prism) => {
        this.prism = prism;
        if (this.root.isConnected) this.paint();
      },
      (error: unknown) => console.error("FineNotes: no colours for code", error),
    );
  }

  private highlights(): Map<string, Set<Range>> | null {
    return (winOf(this.root) as unknown as LitWindow).CSS?.highlights ?? null;
  }

  private lay(
    lines: readonly NoteBlock[],
    text: string,
    grammar: unknown,
  ): Array<[CodeColour, Range]> {
    const registry = this.highlights();
    const { Highlight } = winOf(this.root) as unknown as LitWindow;
    if (!registry || !Highlight || !this.prism) return [];
    const out: Array<[CodeColour, Range]> = [];
    for (const span of codeSpans(this.prism.tokenize(text, grammar))) {
      const line = this.lineOf(lines[span.line]?.id ?? "");
      const range = line ? rangeIn(line, span.from, span.to) : null;
      if (!range) continue;
      let lit = registry.get(NAME + span.colour);
      if (!lit) {
        lit = new Highlight();
        registry.set(NAME + span.colour, lit);
      }
      lit.add(range);
      out.push([span.colour, range]);
    }
    return out;
  }

  private clear(id: string): void {
    const old = this.painted.get(id);
    if (!old) return;
    this.painted.delete(id);
    for (const [colour, range] of old.ranges) old.registry?.get(NAME + colour)?.delete(range);
  }
}

/** The characters `from` to `to` of a code line; it is one or more bare text nodes. */
function rangeIn(line: HTMLElement, from: number, to: number): Range | null {
  const range = line.doc.createRange();
  let at = 0;
  let started = false;
  for (const node of Array.from(line.childNodes)) {
    if (node.nodeType !== 3) continue;
    const length = node.nodeValue?.length ?? 0;
    if (!started && from < at + length) {
      range.setStart(node, from - at);
      started = true;
    }
    if (started && to <= at + length) {
      range.setEnd(node, to - at);
      return range;
    }
    at += length;
  }
  return null;
}

/** The names of the CSS highlights, for a test to hold the stylesheet to. */
export const CODE_HIGHLIGHTS = CODE_COLOURS.map((colour) => NAME + colour);

// ---------------------------------------------------------------- the head

/** How high a code block's head is, and how wide its copy button, CSS px (`styles.css`). */
const HEAD_HEIGHT = 32;
const COPY_WIDTH = 48;

/** What of a code block's head is under the pointer. */
export function codeHeadAt(event: MouseEvent): { line: HTMLElement; part: "name" | "copy" } | null {
  const node = event.target as Node | null;
  const line = node?.instanceOf(Element) ? node.closest(".finenotes-note-line") : null;
  if (!line?.instanceOf(HTMLElement) || !line.hasClass("is-code-start")) return null;
  const rect = line.getBoundingClientRect();
  if (event.clientY > rect.top + HEAD_HEIGHT) return null;
  // The head reads left to right, as the code under it does.
  return { line, part: event.clientX > rect.right - COPY_WIDTH ? "copy" : "name" };
}

/** Copy a code block; its button shows a check for a moment, or a notice says it failed. */
export async function copyCode(line: HTMLElement, text: string, failed: string): Promise<void> {
  const win = winOf(line);
  try {
    await win.navigator.clipboard.writeText(text);
  } catch (error) {
    console.error("FineNotes: the code was not copied", error);
    new Notice(failed);
    return;
  }
  line.addClass("is-copied");
  win.setTimeout(() => line.removeClass("is-copied"), 1400);
}

/** The languages, the block's own ticked. */
export function languageMenu(
  event: MouseEvent,
  now: string | undefined,
  plain: string,
  pick: (code: string) => void,
): void {
  const menu = new Menu();
  const current = codeLanguage(now);
  const known = CODE_LANGUAGES.some(([id]) => id === current);
  const rows: Array<[string, string]> = [["", plain], ...CODE_LANGUAGES];
  if (current && !known) rows.push([now ?? current, languageName(now)]);
  for (const [id, name] of rows) {
    menu.addItem((item) =>
      item
        .setTitle(name)
        .setChecked(codeLanguage(id) === current)
        .onClick(() => {
          if (codeLanguage(id) !== current) pick(withLanguage(now, id));
        }),
    );
  }
  menu.showAtMouseEvent(event);
}
