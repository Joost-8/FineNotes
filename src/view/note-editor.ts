/**
 * The page of a text note: its paragraphs, typed straight into, with the
 * handwriting sections and pictures between them.
 *
 * The paragraphs live in one editable element, so the caret, selection,
 * the keyboard, autocorrect, composition and Scribble are the browser's
 * own. The note (`model/text-note.ts`) stays the truth all the same:
 *
 * - Plain typing and deleting inside a paragraph is left to the browser,
 *   and read back from the page after every input (`note-dom.ts`).
 * - Everything that changes the note's structure (Return, Backspace at the
 *   start of a line, a selection across paragraphs, paste, a style) is
 *   stopped before the browser acts, done on the note, and drawn from it.
 *
 * Sections are islands the browser cannot edit. A tap selects one (then
 * Backspace removes it, a drag moves it, its handle sizes it); in drawing
 * mode the pen writes on the handwriting ones, and the text cannot be
 * edited at all, which also leaves the Pencil's Scribble nothing to write
 * into while it draws.
 */

import { Menu, setIcon } from "obsidian";
import { onEquationTypesetter, wantTypesetting } from "../canvas/equation-paint";
import { calloutLook, setCalloutType, toggleCallout, typedCallout } from "../model/note-callout";
import type { CalloutLook } from "../model/note-callout";
import {
  formulaText,
  linkPlace,
  withFormula,
  withLink,
  type LinkPlace,
} from "../model/note-link-edit";
import { groupAt, headingGroup, moveGroup, moveLines } from "../model/note-move";
import { decodeNote } from "../model/text-note-file";
import { relinkNotePaths } from "../model/note-files";
import {
  BOLD,
  CODE,
  HIGHLIGHTS,
  withMarkOn,
  INK_DEFAULT_HEIGHT,
  INK_GROW_ROOM,
  INK_WIDTH,
  ITALIC,
  STRIKE,
  TEXT_KINDS,
  UNDERLINE,
  backspaceAtStart,
  blockLength,
  blockText,
  captioned,
  clampInkHeight,
  clampPoint,
  closeCode,
  deleteAtEnd,
  deleteRange,
  hasMark,
  imageShare,
  imageWidthFor,
  indentBlocks,
  indexOfBlock,
  insertBlock,
  insertBlocksAt,
  insertText,
  foldPlan,
  headingRank,
  canIndent,
  codeEdges,
  listMarkers,
  isCollapsed,
  keepStarts,
  kindIn,
  levelIn,
  marksBefore,
  orderedRange,
  removeBlock,
  replaceBlock,
  setKind,
  shortcutKind,
  shortcutLevel,
  sliceRuns,
  splitBlock,
  textBlock,
  toggleChecked,
  toggleMark,
  typedFormula,
  typedRule,
  grownHeight,
  inkBottom,
  trimmedHeight,
  withTypingLine,
  INK_PAPERS,
  type AudioBlock,
  type HeadingLevel,
  type ImageBlock,
  type InkBlock,
  type InkPaper,
  type TableBlock,
  type Marks,
  type NoteBlock,
  type NotePoint,
  type NoteRange,
  type TextBlock,
  type TextKind,
  type TextNote,
  type TextRun,
} from "../model/text-note";
import { offsetOf, positionAt, readRuns } from "./note-dom";
import { NoteChanges, bothLines } from "./note-changes";
import { NoteClipboard } from "./note-clipboard";
import { codeText, languageName, leaveCode, setCodeLanguage, typedFence } from "../model/note-code";
import { hasContents } from "../model/note-contents";
import { CodePaint, codeHeadAt, copyCode, languageMenu } from "./note-code";
import { NearSections } from "./note-near";
import { DEFAULT_PEN_GESTURES, type PenGestures } from "../ink/pen-gestures";
import { pasted, pickedLook, recoloured, without } from "../model/note-ink-edit";
import { sameInk, splitInk, splitPlace, splitsAt } from "../model/note-ink-split";
import { InkSection, type InkSectionHost, type NotePen } from "./note-ink";
import { InkSplit } from "./note-ink-split";
import { NoteTableView, type TableLabel } from "./note-table-view";
import { emptyTable } from "../model/note-table";
import { marksKey, onlyAddress, openLinkAt, rankNames } from "../model/note-links";
import { calloutMenu, markCallouts } from "./note-callout";
import { NoteCaption } from "./note-caption";
import {
  OpenMarks,
  appendMarked,
  closedMarkAt,
  dressFormulas,
  isFormulaLine,
  marksIntact,
  marksOfLine,
} from "./note-marks";
import type { GraphSpecData, Stroke } from "../model/document";
import { makeGraph } from "../model/graph-element";
import type { GraphBlock } from "../model/text-note";
import {
  answerSuffix,
  noteAnswers,
  noteGraphs,
  withBlockAfter,
  type LineAnswer,
} from "../model/note-math";
import { NoteGraph } from "./note-graph";
import { InkMaths, type InkMathsHost } from "./note-ink-maths";
import { inkReadingHash, turnInkIntoText, withReading } from "../model/ink-reading";
import type { NoteHit } from "../search/note-find";

/** The name of the highlight a search lights typed words with (styles.css). */
const SEARCH_HIGHLIGHT = "finenotes-note-search";
/** The one of them being shown, of a search in the note. */
const CURRENT_HIGHLIGHT = "finenotes-note-current";

/** Handwriting copied with the lasso: one for every note in the app, so it goes between them. */
let copiedInk: readonly Stroke[] = [];
/** The section it was copied from. */
let copiedFrom = "";
/** Room over ink pasted into another drawing, section units. */
const PASTE_ROOM = 24;

/** A window with the CSS Custom Highlight API (Safari 17.2, Chrome 105); older ones light no text. */
type HighlightWindow = Window & {
  CSS?: { highlights?: HighlightRegistry };
  Highlight?: typeof Highlight;
};

/** What the editor needs from the view that holds it. */
export interface NoteEditorHost {
  pen(): NotePen;
  /** The eraser's radius, CSS px. */
  eraserSize(): number;
  /** The names of a handwriting section's papers, for its paper menu. */
  paperName(paper: InkPaper): string;
  /** The names of a table's buttons. */
  tableLabel(key: TableLabel): string;
  /** The names a `[[` link can point at: the vault's notes and notebooks. */
  linkNames?(): string[];
  /** Whether a link's target is something in the vault: a note, a file, a heading of either. */
  isNote?(target: string): boolean;
  /** Open what a link points at: `link` a note, `url` a web address. */
  openLink?(target: string, kind: "link" | "url"): void;
  /** Edit a formula (`""` for a new one); `done` gets the edited one. */
  editFormula?(tex: string, done: (tex: string) => void): void;
  /** A callout's kind by name. */
  calloutName(look: CalloutLook): string;
  /** The folded headings changed (by their text): keep them for the next time the note opens. */
  foldsChanged?(titles: string[]): void;
  pressure(): boolean;
  highlighterAlpha(): number;
  /** The notebooks' Pen gestures, by their switches; absent, as they come. */
  gestures?(): PenGestures;
  /** The notebooks' Make shapes is on; absent, it is. */
  holdShapes?(): boolean;
  dark(): boolean;
  fingerDraws(): boolean;
  /** A URL the picture at `path` can be shown from, or null when the vault has no such file. */
  imageUrl(path: string): string | null;
  /** Keep these picked or pasted pictures in the vault: each one's path and width in px. */
  saveImages(files: File[]): Promise<Array<{ path: string; width: number }>>;
  /** The note changed and should be saved. */
  changed(): void;
  /** The caret, the styles under it, undo or the mode changed: the bar may need redrawing. */
  stateChanged(): void;
  /** Texts shown on the page. */
  text(key: EditorText): string;
  /** Edit a graph in the calculator; `done` gets the edited one. Absent: graphs cannot be edited. */
  editGraph?: (spec: GraphSpecData, done: (spec: GraphSpecData) => void) => void;
  /**
   * What a handwriting section says, for "Turn into text": its reading,
   * read now when the one kept is out of date; null when nothing could be
   * read. Without it the section has no such button.
   */
  turnIntoText?(block: InkBlock): Promise<string | null>;
  /**
   * Handwritten sums work out after their "=" (`note-ink-maths.ts`).
   * Without it nothing is worked out.
   */
  maths?: InkMathsHost;
  /** Draw a recording's card into `card` (emptied first); again whenever its block changes. */
  drawAudio?: (card: HTMLElement, block: AudioBlock) => void;
}

export type EditorText =
  | "title"
  | "delete"
  | "missing"
  | "unreadable"
  | "paper"
  | "editGraph"
  | "toText"
  | "drawing"
  | "plainCode"
  | "copyFailed"
  | "caption"
  | "split"
  | "splitHere";

/** What the bar shows about the place the caret is. */
export interface NoteEditorState {
  kind: TextKind | null;
  /** A subheading's level below the usual three. */
  level: HeadingLevel | undefined;
  /** The caret is in a callout. */
  callout: boolean;
  /** The caret is in a link. */
  link: boolean;
  /** The note has headings to list. */
  contents: boolean;
  marks: Marks;
  drawing: boolean;
  canUndo: boolean;
  canRedo: boolean;
  /** A list item is under the caret: it can be indented. */
  inList: boolean;
  /** What the lasso picked: its one colour (null for several), and whether it is all highlighter. */
  picked: { color: string | null; marker: boolean } | null;
  /** The lasso copied something that can be put in. */
  canPasteInk: boolean;
}

interface BlockView {
  el: HTMLElement;
  block: NoteBlock;
  ink?: InkSection;
  table?: NoteTableView;
  caption?: NoteCaption;
}

interface Snapshot {
  note: TextNote;
  selection: NoteRange | null;
  typing: boolean;
  time: number;
}

interface Drag {
  /** Everything that moves, in order: a section, or a line with what belongs to it. */
  ids: readonly string[];
  pointer: number;
  touch: boolean;
  startX: number;
  startY: number;
  startScroll: number;
  lastY: number;
  lifted: boolean;
  timer: number;
  target: number;
}

const FORMAT_MARKS: Readonly<Record<string, Marks>> = {
  formatBold: BOLD,
  formatItalic: ITALIC,
  formatUnderline: UNDERLINE,
  formatStrikeThrough: STRIKE,
};

/** Typing within this long of the last keystroke undoes as one step. */
const TYPING_GROUP_MS = 1200;
const MAX_UNDO = 300;
/** How far a mouse or pen moves before a pressed section lifts, and a finger's leeway while it holds. */
const DRAG_SLOP_PX = 6;
const HOLD_SLOP_PX = 10;
const HOLD_MS = 280;
/** Near the top or foot of the note a lifted section scrolls it. */
const EDGE_SCROLL_PX = 64;

function sameRuns(a: readonly TextRun[], b: readonly TextRun[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i].text !== b[i].text || a[i].marks !== b[i].marks) return false;
  }
  return true;
}

function kindOf(raw: string | undefined): TextKind {
  return TEXT_KINDS.includes(raw as TextKind) ? (raw as TextKind) : "body";
}

/** A graph's spec as a note keeps it (as a notebook page would); null when it plots nothing. */
function storedSpec(spec: GraphSpecData): GraphSpecData | null {
  const stored = makeGraph({ id: "g", x: 0, y: 0, spec }).spec;
  return stored.expressions.length > 0 ? stored : null;
}

function touchIsStylus(event: TouchEvent): boolean {
  for (let i = 0; i < event.changedTouches.length; i++) {
    const touch = event.changedTouches[i] as Touch & { touchType?: string };
    if (touch.touchType === "stylus") return true;
  }
  return false;
}

export class NoteEditor {
  /** The scrolling pane. */
  readonly el: HTMLElement;
  private readonly column: HTMLElement;
  private readonly dateEl: HTMLElement;
  private readonly root: HTMLElement;
  private readonly tail: HTMLElement;
  private readonly dropBar: HTMLElement;
  private note: TextNote = { blocks: [] };
  private readonly views = new Map<string, BlockView>();
  private undoStack: Snapshot[] = [];
  private redoStack: Snapshot[] = [];
  private lastSelection: NoteRange | null = null;
  private selectionBefore: NoteRange | null = null;
  /** Marks switched at a caret, for the next character typed there. */
  private pending: { marks: Marks; at: NotePoint } | null = null;
  private selected: string | null = null;
  /** The line that shows where the selected drawing would be split. */
  private split: InkSplit | null = null;
  private active: string | null = null;
  private drawing = false;
  /** The section the lasso picked something in. */
  private pickedIn: string | null = null;
  private penIsDown = false;
  private lastDownType = "";
  private drag: Drag | null = null;
  private dragFrame = 0;
  private stateFrame = 0;
  private sequence = 0;
  /** Sections the pen grew this session, and those sized by hand: only the first are trimmed. */
  private readonly grown = new Set<string>();
  private readonly manual = new Set<string>();
  private readonly inkHost: InkSectionHost;
  /** Handwritten sums, worked out after their "=". */
  private readonly maths: InkMaths | null;
  private readonly stamp = Date.now().toString(36);
  /** The graphs shown, by block id, and the answers typed sums show. */
  private readonly graphs = new Map<string, NoteGraph>();
  private answers = new Map<string, LineAnswer>();
  /** The graphs function lines offer, by block id. */
  private offers = new Map<string, GraphSpecData>();
  /** The section written in last: it is read first. */
  private lastWritten: string | null = null;
  /** What a search found is lit, until the next touch or key. */
  private lit = false;
  private readonly clipboard: NoteClipboard;
  /** The lines the browser changed since the page was last read. */
  private readonly changes: NoteChanges;
  /** Lines typed in whose links are still to be drawn (null: any). */
  private undecorated: ReadonlySet<Node> | null = new Set();
  /** The handwriting sections close enough to the screen to hold a canvas. */
  private readonly near: NearSections;
  private readonly wetLayer: HTMLCanvasElement;
  private readonly code: CodePaint;
  /** The line that shows the title's placeholder. */
  private firstLine: HTMLElement | null = null;
  /** The link or formula that shows its source. */
  private readonly openMarks = new OpenMarks();
  /** The link or formula the last press landed on, while it did not show its source. */
  private pressed: HTMLElement | null = null;
  /** The selection at that press; null when the text had no caret. */
  private pressedFrom: NoteRange | null = null;
  /** A keyboard is composing a word: the page is not drawn under it, and no mark opens or closes. */
  private composing = false;
  /** The mouse is down on it: it stays closed, or its line would shift under the click. */
  private holdsMark = false;
  /** Lines were just moved: the click that ends the drag is not a tap. */
  private dragged = false;
  private readonly stopTypesetWatch: () => void;

  constructor(
    parent: HTMLElement,
    private readonly host: NoteEditorHost,
  ) {
    this.el = parent.createDiv({ cls: "finenotes-note-scroll", attr: { tabindex: "-1" } });
    // Obsidian's own swipes (sidebars, back) stay out of the note, as in a notebook.
    this.el.dataset.ignoreSwipe = "true";
    this.column = this.el.createDiv({ cls: "finenotes-note-column" });
    this.dateEl = this.column.createDiv({ cls: "finenotes-note-date" });
    this.root = this.column.createDiv({
      cls: "finenotes-note-doc",
      attr: {
        contenteditable: "true",
        spellcheck: "true",
        role: "textbox",
        "aria-multiline": "true",
      },
    });
    this.tail = this.column.createDiv({ cls: "finenotes-note-tail" });
    this.dropBar = this.column.createDiv({ cls: "finenotes-note-drop" });

    this.changes = new NoteChanges(this.root);
    this.near = new NearSections(this.el);
    this.code = new CodePaint(this.root, (id) => this.views.get(id)?.el);
    this.stopTypesetWatch = onEquationTypesetter(() => dressFormulas(this.root));
    this.wetLayer = createEl("canvas", { cls: "finenotes-note-ink-layer is-wet" });
    this.wetLayer.width = 0;
    this.wetLayer.height = 0;

    this.inkHost = {
      wetLayer: () => this.wetLayer,
      writing: () => this.isPenDown(),
      pen: () => host.pen(),
      eraserSize: () => host.eraserSize(),
      pressure: () => host.pressure(),
      highlighterAlpha: () => host.highlighterAlpha(),
      gestures: () => host.gestures?.() ?? DEFAULT_PEN_GESTURES,
      holdShapes: () => host.holdShapes?.() !== false,
      pickChanged: (id) => this.pickChanged(id),
      dark: () => host.dark(),
      fingerDraws: () => host.fingerDraws(),
      drawing: () => this.drawing,
      newStrokeId: () => this.newStrokeId(),
      penArrived: () => this.setDrawing(true, true),
      commit: (id, next, manual) => this.commitInk(id, next, manual === true),
      touched: (id) => {
        // The pen went elsewhere: what was picked in another section is let go.
        if (this.pickedIn !== id) this.clearPick();
        this.setActive(id);
      },
      penDown: (down) => {
        this.penIsDown = down;
        if (down) this.maths?.penDown();
      },
      strokeDrawn: (id) => this.maths?.strokeDrawn(id),
    };
    this.maths = host.maths
      ? new InkMaths(
          host.maths,
          {
            block: (id) => {
              const block = this.note.blocks[indexOfBlock(this.note, id)];
              return block?.type === "ink" ? block : null;
            },
            show: (id, answer) => this.views.get(id)?.ink?.showAnswer(answer),
            newStrokeId: () => this.newStrokeId(),
            commit: (id, next) => this.commitInk(id, next, false),
          },
          this.el.win,
        )
      : null;

    this.root.addEventListener("beforeinput", this.onBeforeInput);
    this.root.addEventListener("input", this.onInput);
    this.root.addEventListener("compositionstart", () => {
      this.composing = true;
    });
    this.root.addEventListener("compositionend", this.onComposed);
    this.root.addEventListener("blur", this.onComposed);
    this.clipboard = new NoteClipboard({
      note: () => this.note,
      range: () => this.clipRange(),
      remove: (range) => {
        if (this.selected) this.removeIsland(this.selected);
        else {
          const edit = deleteRange(this.note, range, this.newId);
          this.apply(edit.note, edit.caret);
        }
      },
      newId: this.newId,
      newStrokeId: () => this.newStrokeId(),
      drawingWord: () => host.text("drawing"),
    });
    // On the pane, not the text: a selected section's keys go there.
    this.el.addEventListener("copy", (event) => this.onCopy(event, false));
    this.el.addEventListener("cut", (event) => this.onCopy(event, true));
    this.el.addEventListener("paste", this.onPaste);
    this.root.addEventListener("drop", this.onDrop);
    this.root.addEventListener("dragover", this.onDragOver);
    this.root.addEventListener("dragstart", (event) => event.preventDefault());
    this.root.addEventListener("pointerdown", this.onRootDown);
    this.root.addEventListener("mousedown", this.onRootMouseDown);
    this.root.addEventListener("click", this.onRootClick);
    this.root.addEventListener("touchmove", this.onRootTouchMove, { passive: false });
    this.el.addEventListener("keydown", this.onKeyDown);
    this.el.addEventListener("touchstart", this.onPalm, { passive: false });
    this.el.addEventListener("touchmove", this.onPalm, { passive: false });
    this.tail.addEventListener("pointerdown", this.onTailDown);
    this.tail.addEventListener("click", this.onTailClick);
    this.tail.addEventListener("touchstart", this.onTailTouch, { passive: false });
    this.tail.addEventListener("touchmove", this.onTailTouch, { passive: false });
    this.el.doc.addEventListener("selectionchange", this.onSelectionChange);
    const touched = (): void => {
      if (!this.keepsHits) this.clearHits();
    };
    this.el.addEventListener("pointerdown", touched, { capture: true });
    this.el.addEventListener("keydown", touched, { capture: true });
  }

  destroy(): void {
    this.clearHits();
    this.stopTypesetWatch();
    this.el.doc.removeEventListener("selectionchange", this.onSelectionChange);
    this.endDrag(false);
    this.maths?.dispose();
    this.changes.stop();
    this.near.stop();
    this.code.destroy();
    this.wetLayer.width = 0;
    this.wetLayer.height = 0;
    this.el.win.cancelAnimationFrame(this.stateFrame);
    for (const view of this.views.values()) view.ink?.destroy();
    this.views.clear();
    this.sweepGraphs();
    this.el.remove();
  }

  // -------------------------------------------------------------- the note

  /** Show `note`, as a file just read: nothing to undo, nothing selected. */
  load(note: TextNote): void {
    this.endDrag(false);
    // A file read again numbers its blocks from one again: nothing drawn is carried over.
    for (const view of this.views.values()) this.dropInk(view);
    this.views.clear();
    this.root.empty();
    this.note = withTypingLine(note, this.newId);
    this.undoStack = [];
    this.redoStack = [];
    this.pending = null;
    this.selected = null;
    this.lastSelection = null;
    this.render();
    this.queueState();
  }

  /** A section leaves the page: its canvas is given back. */
  private dropInk(view: BlockView): void {
    if (!view.ink) return;
    this.near.remove(view.ink);
    view.ink.destroy();
  }

  current(): TextNote {
    return this.note;
  }

  /** Scroll so block `index` is at the top, out of any folded heading that holds it. */
  revealBlock(index: number): void {
    const block = this.note.blocks[index];
    this.unfoldOver(index);
    const el = block ? this.views.get(block.id)?.el : undefined;
    if (!el) return;
    const top = el.getBoundingClientRect().top - this.el.getBoundingClientRect().top;
    this.el.scrollTo({ top: Math.max(0, this.el.scrollTop + top - 16) });
    this.near.soon();
  }

  /** Open every folded heading block `index` is under. */
  private unfoldOver(index: number): void {
    const { blocks } = this.note;
    if (!blocks[index]) return;
    let under = headingRank(blocks[index]) || Infinity;
    let opened = false;
    for (let i = index - 1; i >= 0 && this.folded.size > 0; i--) {
      const rank = headingRank(blocks[i]);
      if (rank === 0 || rank >= under) continue;
      under = rank;
      opened = this.folded.delete(blocks[i].id) || opened;
    }
    if (!opened) return;
    this.markFolds();
    this.host.foldsChanged?.(this.foldedTitles());
  }

  /** The last block that starts at or above the top of what is on screen. */
  topBlock(): number {
    const line = this.el.getBoundingClientRect().top + 40;
    let found = 0;
    this.note.blocks.forEach((block, i) => {
      const el = this.views.get(block.id)?.el;
      if (el && !el.hasClass("is-folded-away") && el.getBoundingClientRect().top <= line) found = i;
    });
    return found;
  }

  /** The small line over the title: when the note was last changed, and its words if asked for. */
  setDate(text: string): void {
    if (this.dateEl.textContent !== text) this.dateEl.setText(text);
  }

  /** Make the date a button. */
  onDateTap(label: string, tap: () => void): void {
    this.dateEl.setAttribute("role", "button");
    this.dateEl.setAttribute("aria-label", label);
    this.dateEl.addEventListener("click", tap);
  }

  state(): NoteEditorState {
    const range = this.selection() ?? this.lastSelection;
    let marks: Marks = 0;
    let kind: TextKind | null = null;
    let inList = false;
    if (range) {
      kind = kindIn(this.note, range);
      inList = kind !== null && canIndent(kind);
      if (this.pending) marks = this.pending.marks;
      else {
        const all = [BOLD, ITALIC, UNDERLINE, STRIKE, CODE, ...HIGHLIGHTS.map((h) => h.mark)];
        for (const mark of all) if (hasMark(this.note, range, mark)) marks |= mark;
      }
    }
    return {
      kind,
      level: range ? levelIn(this.note, range) : undefined,
      callout: this.views.get(this.blockAt(range)?.id ?? "")?.el.dataset.callout !== undefined,
      link: range !== null && (linkPlace(this.note, range)?.target ?? "") !== "",
      contents: hasContents(this.note),
      marks,
      drawing: this.drawing,
      canUndo: this.undoStack.length > 0,
      canRedo: this.redoStack.length > 0,
      inList,
      picked: this.pickedSection()?.look ?? null,
      canPasteInk: copiedInk.length > 0,
    };
  }

  private blockAt(range: NoteRange | null): NoteBlock | undefined {
    return range ? this.note.blocks[range.start.block] : undefined;
  }

  /** New ids never repeat one the file brought: they carry this session's stamp. */
  private readonly newId = (): string => `b${this.stamp}${(++this.sequence).toString(36)}`;

  private newStrokeId(): string {
    return `n${this.stamp}${(++this.sequence).toString(36)}`;
  }

  private queueState(): void {
    if (this.stateFrame) return;
    this.stateFrame = this.el.win.requestAnimationFrame(() => {
      this.stateFrame = 0;
      this.code.follow(this.note.blocks);
      this.host.stateChanged();
    });
  }

  // -------------------------------------------------------------- drawing the note

  private render(): void {
    const seen = new Set<string>();
    let cursor: ChildNode | null = this.root.firstChild;
    for (const block of this.note.blocks) {
      seen.add(block.id);
      let view = this.views.get(block.id);
      if (!view) {
        view = this.createView(block);
        this.views.set(block.id, view);
      } else if (view.block !== block) {
        this.updateView(view, block);
      }
      if (cursor === view.el) cursor = cursor.nextSibling;
      else this.root.insertBefore(view.el, cursor);
    }
    while (cursor) {
      const next: ChildNode | null = cursor.nextSibling;
      cursor.remove();
      cursor = next;
    }
    for (const [id, view] of this.views) {
      if (seen.has(id)) continue;
      this.dropInk(view);
      this.views.delete(id);
    }
    this.markFirst();
    this.markLists();
    this.markFolds();
    this.markAnswers();
    this.sweepGraphs();
    this.changes.forget();
    if (this.selected && !seen.has(this.selected)) this.selected = null;
    if (this.active && !seen.has(this.active)) this.active = null;
  }

  /** Headings folded now, by block id. */
  private readonly folded = new Set<string>();

  /** The folded headings by their text, to keep across a reload (block ids are not kept). */
  foldedTitles(): string[] {
    return this.note.blocks
      .filter((b) => this.folded.has(b.id))
      .map((b) => blockText(b))
      .filter((text) => text !== "");
  }

  /** Fold the headings with these texts (after a load). */
  foldTitles(titles: readonly string[]): void {
    this.folded.clear();
    const wanted = new Set(titles);
    for (const block of this.note.blocks) {
      if (headingRank(block) > 0 && wanted.has(blockText(block))) this.folded.add(block.id);
    }
    this.markFolds();
  }

  /** Fold or unfold a heading; the caret leaves what it hides. */
  toggleFold(id: string): void {
    if (this.folded.has(id)) this.folded.delete(id);
    else this.folded.add(id);
    this.markFolds();
    const index = indexOfBlock(this.note, id);
    const range = this.selection();
    if (index >= 0 && range && this.folded.has(id) && range.start.block > index) {
      const view = this.views.get(this.note.blocks[range.start.block]?.id ?? "");
      if (view?.el.hasClass("is-folded-away")) {
        this.caretTo({ block: index, offset: blockLength(this.note.blocks[index]) });
      }
    }
    this.host.foldsChanged?.(this.foldedTitles());
  }

  /** Show a fold's chevron on headings that hold something, and hide what folded ones hold. */
  private markFolds(): void {
    const plan = foldPlan(this.note.blocks, this.folded);
    this.near.soon();
    this.note.blocks.forEach((block, i) => {
      const el = this.views.get(block.id)?.el;
      const step = plan[i];
      if (!el || !step) return;
      el.toggleClass("is-folded-away", step.hidden);
      if (step.foldable) el.dataset.foldable = step.folded ? "folded" : "open";
      else if (el.dataset.foldable !== undefined) delete el.dataset.foldable;
    });
    for (const id of Array.from(this.folded)) {
      if (!this.views.has(id)) this.folded.delete(id);
    }
  }

  /** The heading whose chevron (in the margin before it) is under the pointer. */
  private foldAt(event: MouseEvent): string | null {
    const node = event.target as Node | null;
    const line = node?.instanceOf(Element) ? node.closest(".finenotes-note-line") : null;
    if (!line?.instanceOf(HTMLElement) || line.dataset.foldable === undefined) return null;
    const rect = line.getBoundingClientRect();
    const rtl = this.root.win.getComputedStyle(line).direction === "rtl";
    const inMargin = rtl ? event.clientX > rect.right : event.clientX < rect.left;
    return inMargin ? (line.dataset.fnId ?? null) : null;
  }

  /** Counted list items show their number or letter, as the file writes it. */
  private markLists(): void {
    const { blocks } = this.note;
    markCallouts(
      blocks,
      (id) => this.views.get(id)?.el,
      (look) => this.host.calloutName(look),
    );
    const markers = listMarkers(blocks);
    blocks.forEach((block, i) => {
      const el = this.views.get(block.id)?.el;
      if (!el) return;
      // A class, not a neighbour selector: those restyle every line of the note at each Enter.
      const edges = codeEdges(blocks, i);
      el.toggleClass("is-code-start", edges.start);
      el.toggleClass("is-code-end", edges.end);
      if (edges.start) {
        el.dataset.lang = languageName((block as TextBlock).code) || this.host.text("plainCode");
      } else if (el.dataset.lang !== undefined) delete el.dataset.lang;
      const marker = markers[i];
      if (marker === null) {
        if (el.dataset.marker !== undefined) delete el.dataset.marker;
      } else if (el.dataset.marker !== marker) {
        el.dataset.marker = marker;
      }
    });
  }

  /** The first line shows the title's placeholder while it is empty. */
  private markFirst(): void {
    const first = this.note.blocks[0];
    const words = first?.type === "text" && first.kind !== "mono";
    const line = words ? (this.views.get(first.id)?.el ?? null) : null;
    if (line === this.firstLine) return;
    if (this.firstLine) delete this.firstLine.dataset.placeholder;
    this.firstLine = line;
    if (line) line.dataset.placeholder = this.host.text("title");
  }

  private createView(block: NoteBlock): BlockView {
    if (block.type === "ink") {
      const ink = new InkSection(block, this.inkHost);
      ink.el.toggleClass("is-empty", block.strokes.length === 0);
      this.addIslandBar(ink.el, block.id, true);
      this.near.add(ink);
      this.near.soon();
      return { el: ink.el, block, ink };
    }
    if (block.type === "image") {
      const el = createDiv({
        cls: "finenotes-note-image",
        attr: { contenteditable: "false", "data-fn-id": block.id, "data-fn-island": "image" },
      });
      const frame = el.createDiv({ cls: "finenotes-note-picture" });
      frame.createEl("img", { attr: { draggable: "false", alt: "", decoding: "async" } });
      frame.createDiv({ cls: "finenotes-note-handle" });
      this.addIslandBar(el, block.id);
      const caption = new NoteCaption(el, {
        placeholder: this.host.text("caption"),
        typed: (text) => this.commitCaption(block.id, text),
        leave: () => this.leaveIsland(indexOfBlock(this.note, block.id), 1),
      });
      // Typing in the caption, the picture itself is not what the keys are for.
      el.addEventListener("focusin", () => this.selectIsland(null));
      const view: BlockView = { el, block, caption };
      this.drawImage(view, block);
      return view;
    }
    if (block.type === "rule") {
      const el = createDiv({
        cls: "finenotes-note-rule",
        attr: { contenteditable: "false", "data-fn-id": block.id, "data-fn-island": "rule" },
      });
      this.addIslandBar(el, block.id);
      return { el, block };
    }
    if (block.type === "table") {
      const table = new NoteTableView(block, {
        commit: (id, next, typing) => this.commitTable(id, next, typing),
        remove: (id) => this.removeIsland(id),
        label: (key) => this.host.tableLabel(key),
      });
      return { el: table.el, block, table };
    }
    if (block.type === "graph") return this.createGraphView(block);
    if (block.type === "audio") {
      const el = createDiv({
        cls: "finenotes-note-audio",
        attr: { contenteditable: "false", "data-fn-id": block.id, "data-fn-island": "audio" },
      });
      this.host.drawAudio?.(el.createDiv({ cls: "finenotes-note-audio-card" }), block);
      this.addIslandBar(el, block.id);
      return { el, block };
    }
    if (block.type === "raw") {
      const el = createDiv({
        cls: "finenotes-note-raw",
        attr: { contenteditable: "false", "data-fn-id": block.id, "data-fn-island": "raw" },
      });
      setIcon(el.createSpan({ cls: "finenotes-note-raw-icon" }), "file-question");
      el.createSpan({ text: this.host.text("unreadable") });
      this.addIslandBar(el, block.id);
      return { el, block };
    }
    const el = createDiv({ cls: "finenotes-note-line", attr: { "data-fn-id": block.id } });
    const view = { el, block };
    this.drawLine(el, block, true);
    return view;
  }

  private updateView(view: BlockView, block: NoteBlock): void {
    const previous = view.block;
    view.block = block;
    if (block.type === "ink" && view.ink) {
      view.ink.setBlock(block);
      if (this.selected === block.id) {
        if (previous.type !== "ink" || !sameInk(previous, block)) this.endSplit();
        this.markWhole(block);
      }
    } else if (block.type === "table" && view.table) {
      view.table.setBlock(block);
    } else if (block.type === "image") {
      this.drawImage(view, block);
    } else if (block.type === "graph") {
      this.graphs.get(block.id)?.setBlock(block);
    } else if (block.type === "audio") {
      this.drawAudioCard(view.el, block);
    } else if (block.type === "text") {
      this.drawLine(view.el, block, previous.type !== "text");
    }
  }

  /** A paragraph's attributes, and its text when the page does not already hold it. */
  private drawLine(el: HTMLElement, block: TextBlock, fresh: boolean): void {
    el.dataset.kind = block.kind;
    if (block.indent) el.dataset.indent = String(block.indent);
    else delete el.dataset.indent;
    el.spellcheck = block.kind !== "mono";
    if (block.level) el.dataset.level = String(block.level);
    else delete el.dataset.level;
    if (block.checked) el.dataset.checked = "true";
    else delete el.dataset.checked;
    el.toggleClass("is-blank", block.runs.length === 0);
    const marks = marksOfLine(block);
    const key = marksKey(marks);
    el.toggleClass("is-formula-line", isFormulaLine(block, marks));
    if (
      !fresh &&
      (el.dataset.marks ?? "") === key &&
      sameRuns(readRuns(el), block.runs) &&
      marksIntact(el, blockText(block), marks) &&
      (block.runs.length > 0 || el.firstChild)
    ) {
      return;
    }
    if (key) el.dataset.marks = key;
    else delete el.dataset.marks;
    el.empty();
    if (block.runs.length === 0) {
      el.createEl("br");
      return;
    }
    let at = 0;
    for (const run of block.runs) {
      let holder: HTMLElement = el;
      if (run.marks & BOLD) holder = holder.createEl("b");
      if (run.marks & ITALIC) holder = holder.createEl("i");
      if (run.marks & UNDERLINE) holder = holder.createEl("u");
      if (run.marks & STRIKE) holder = holder.createEl("s");
      const tint = HIGHLIGHTS.find((h) => (run.marks & h.mark) !== 0);
      if (tint) holder = holder.createEl("mark", { attr: { "data-tint": tint.name } });
      if (run.marks & CODE) holder = holder.createEl("code", { attr: { spellcheck: "false" } });
      appendMarked(holder, run.text, at, marks);
      at += run.text.length;
    }
  }

  /** Lines (all, or those given) whose links changed as they were typed: drawn again, the caret kept. */
  private redecorate(lines: ReadonlySet<Node> | null): void {
    const range = this.selection();
    let drawn = false;
    let formula = false;
    for (const view of this.views.values()) {
      const block = view.block;
      if (lines && !lines.has(view.el)) continue;
      if (block.type !== "text" || block.kind === "mono") continue;
      const marks = marksOfLine(block);
      const old = view.el.dataset.marks ?? "";
      // A key can land inside a link's element without changing the link.
      if (old === marksKey(marks) && marksIntact(view.el, blockText(block), marks)) continue;
      this.drawLine(view.el, block, true);
      drawn = true;
      const has = marks.some((mark) => mark.kind === "formula");
      formula ||= has && !/(?:^|,)f/.test(old);
    }
    if (!drawn) return;
    this.changes.forget();
    if (range) this.select(range);
    this.followMarks();
    // The first formula typed is when its better print may be offered.
    if (formula) wantTypesetting();
  }

  /** Show the source of the link or formula the caret is in, and close the one it left. */
  private followMarks(): void {
    // Closed while a word is composed in it, a mark would hide that word.
    if (this.holdsMark || this.composing) return;
    const range = this.drawing ? null : this.selection();
    const block = range && isCollapsed(range) ? this.note.blocks[range.start.block] : undefined;
    const line = block ? this.views.get(block.id)?.el : undefined;
    if (!range || block?.type !== "text" || !line) this.openMarks.at(null, null, 0);
    else this.openMarks.at(line, block, range.start.offset);
  }

  // -------------------------------------------------------------- [[ suggestions

  private suggest: {
    el: HTMLElement;
    names: string[];
    index: number;
    block: number;
    from: number;
  } | null = null;

  /** After typing: offer the vault's notes while a `[[` is open before the caret. */
  private updateSuggest(): void {
    const range = this.selection();
    const block = range ? this.note.blocks[range.start.block] : undefined;
    const open =
      range && isCollapsed(range) && block?.type === "text" && block.kind !== "mono"
        ? openLinkAt(blockText(block), range.start.offset)
        : null;
    // The vault's names are only asked for while a link is being typed.
    const names = open ? this.host.linkNames?.() : undefined;
    if (!range || !open || !names) {
      this.closeSuggest();
      return;
    }
    const ranked = rankNames(names, open.query);
    if (ranked.length === 0) {
      this.closeSuggest();
      return;
    }
    let el = this.suggest?.el;
    if (!el) {
      el = this.column.createDiv({ cls: "finenotes-note-suggest" });
      el.addEventListener("pointerdown", (event) => event.preventDefault());
      el.addEventListener("mousedown", (event) => event.preventDefault());
    }
    this.suggest = { el, names: ranked, index: 0, block: range.start.block, from: open.from };
    this.drawSuggest();
    // Under the caret.
    const caret = this.root.win.getSelection()?.getRangeAt(0).getBoundingClientRect();
    const column = this.column.getBoundingClientRect();
    if (caret) {
      el.setCssProps({
        "--fn-suggest-x": `${Math.max(0, caret.left - column.left)}px`,
        "--fn-suggest-y": `${caret.bottom - column.top + 6}px`,
      });
    }
  }

  private drawSuggest(): void {
    const suggest = this.suggest;
    if (!suggest) return;
    suggest.el.empty();
    suggest.names.forEach((name, i) => {
      const row = suggest.el.createDiv({ cls: "finenotes-note-suggest-row", text: name });
      row.toggleClass("is-selected", i === suggest.index);
      row.addEventListener("click", () => this.takeSuggest(i));
    });
  }

  private closeSuggest(): void {
    this.suggest?.el.remove();
    this.suggest = null;
  }

  /** Put the chosen name in as `[[Name]]`, the caret after it. */
  private takeSuggest(index: number): void {
    const suggest = this.suggest;
    const range = this.selection();
    if (!suggest || !range) return;
    const name = suggest.names[index];
    this.closeSuggest();
    if (!name) return;
    const block = this.note.blocks[suggest.block];
    const text = blockText(block);
    // A `]]` the browser already closed the link with is taken over, not doubled.
    const end = text.startsWith("]]", range.start.offset)
      ? range.start.offset + 2
      : range.start.offset;
    const removed = deleteRange(
      this.note,
      {
        start: { block: suggest.block, offset: suggest.from },
        end: { block: suggest.block, offset: end },
      },
      this.newId,
    );
    const marks = block.type === "text" ? marksBefore(block.runs, suggest.from) : 0;
    const edit = insertText(removed.note, removed.caret, `[[${name}]]`, marks);
    this.apply(edit.note, edit.caret);
  }

  /** The suggestion list's keys: up, down, Return or Tab to take one, Escape to close. */
  private suggestKey(event: KeyboardEvent): boolean {
    const suggest = this.suggest;
    if (!suggest) return false;
    const move = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
    if (move) {
      suggest.index = (suggest.index + move + suggest.names.length) % suggest.names.length;
      this.drawSuggest();
    } else if (event.key === "Enter" || event.key === "Tab") {
      this.takeSuggest(suggest.index);
    } else if (event.key === "Escape") {
      this.closeSuggest();
    } else {
      return false;
    }
    event.preventDefault();
    event.stopPropagation();
    return true;
  }

  /**
   * A tap on a link opens it, on a formula its editor. One that shows its
   * source is being edited: a tap there is the caret's.
   */
  private tapMark(event: MouseEvent): boolean {
    const el = this.pressed;
    this.pressed = null;
    if (!el?.isConnected || !el.contains(event.target as Node)) return false;
    const now = this.selection();
    // Words were selected with the mouse, across the link.
    if (this.lastDownType === "mouse" && now && !isCollapsed(now)) return false;
    const kind = el.dataset.fnKind;
    const target = el.dataset.fnTarget ?? "";
    if (kind === "link" || kind === "url") {
      event.preventDefault();
      // The mouse put the caret in the link: it goes back to where it was.
      if (this.pressedFrom) this.select(this.pressedFrom);
      else {
        this.root.win.getSelection()?.removeAllRanges();
        this.root.blur();
      }
      this.host.openLink?.(target, kind);
      return true;
    }
    const line = el.closest<HTMLElement>(".finenotes-note-line");
    const block = this.note.blocks[indexOfBlock(this.note, line?.dataset.fnId ?? "")];
    if (!line || block?.type !== "text" || !this.host.editFormula) return false;
    const from = offsetOf(line, el, 0);
    const mark = marksOfLine(block).find((m) => m.from === from && m.kind === "formula");
    if (!mark) return false;
    event.preventDefault();
    this.root.blur();
    this.host.editFormula(mark.target, (tex) => {
      const edit = withFormula(this.note, block.id, mark, tex, this.newId);
      if (edit) this.apply(edit.note);
    });
    return true;
  }

  /** Put a formula in: on a line of its own in an empty one, else in the text. */
  insertFormula(tex: string): void {
    if (this.drawing) this.setDrawing(false);
    const range = this.workingRange();
    const block = this.blockAt(range);
    const inText = range !== null && block?.type === "text" && blockLength(block) > 0;
    const text = formulaText(tex, !inText);
    this.insertBlocks([textBlock(this.newId(), "body", [{ text, marks: 0 }])], true);
  }

  /** What the link button works on: the link at the caret, the selected words, or the caret. */
  linkHere(): LinkPlace | null {
    const range = this.drawing ? null : this.workingRange();
    return range ? linkPlace(this.note, range) : null;
  }

  /** What links the words at `place` to `to` ("" takes the link off); null when it leads nowhere. */
  linkTo(place: LinkPlace, to: string): (() => void) | null {
    const isNote = (name: string): boolean => this.host.isNote?.(name) ?? false;
    const edit = withLink(this.note, place, to, isNote, this.newId);
    if (!edit) return null;
    return () => {
      if (edit.note === this.note) this.caretTo(edit.caret);
      else this.apply(edit.note, edit.caret);
    };
  }

  private drawImage(view: BlockView, block: ImageBlock): void {
    const img = view.el.querySelector("img");
    const url = this.host.imageUrl(block.path);
    view.el.toggleClass("is-missing", url === null);
    view.el.setCssProps({ "--fn-share": String(imageShare(block)) });
    view.caption?.show(block.caption ?? "");
    if (img) {
      if (url === null) {
        img.removeAttribute("src");
        view.el.setAttribute("aria-label", `${this.host.text("missing")}: ${block.path}`);
      } else if (img.getAttribute("src") !== url) {
        img.setAttribute("src", url);
        view.el.removeAttribute("aria-label");
      }
    }
  }

  /** What a selected section shows: its paper (handwriting only), and remove it. */
  private addIslandBar(el: HTMLElement, id: string, ink = false): void {
    const bar = el.createDiv({ cls: "finenotes-note-island-bar" });
    if (ink) {
      const paper = bar.createEl("button", {
        cls: "clickable-icon finenotes-note-island-button",
        attr: { "aria-label": this.host.text("paper"), type: "button" },
      });
      setIcon(paper, "notebook-text");
      paper.addEventListener("pointerdown", (event) => {
        event.preventDefault();
        event.stopPropagation();
      });
      paper.addEventListener("pointerup", (event) => {
        event.preventDefault();
        event.stopPropagation();
        this.paperMenu(id, event);
      });
      const split = bar.createEl("button", {
        cls: "clickable-icon finenotes-note-island-button is-split",
        attr: { "aria-label": this.host.text("split"), type: "button" },
      });
      setIcon(split, "separator-horizontal");
      split.addEventListener("pointerdown", (event) => {
        event.preventDefault();
        event.stopPropagation();
      });
      split.addEventListener("pointerup", (event) => {
        event.preventDefault();
        event.stopPropagation();
        this.offerSplit(id);
      });
    }
    if (ink && this.host.turnIntoText) {
      const toText = bar.createEl("button", {
        cls: "clickable-icon finenotes-note-island-button",
        attr: { "aria-label": this.host.text("toText"), type: "button" },
      });
      setIcon(toText, "type");
      toText.addEventListener("pointerdown", (event) => {
        event.preventDefault();
        event.stopPropagation();
      });
      toText.addEventListener("pointerup", (event) => {
        event.preventDefault();
        event.stopPropagation();
        void this.turnIntoText(id);
      });
    }
    if (el.dataset.fnIsland === "image") {
      const caption = bar.createEl("button", {
        cls: "clickable-icon finenotes-note-island-button",
        attr: { "aria-label": this.host.text("caption"), type: "button" },
      });
      setIcon(caption, "captions");
      caption.addEventListener("pointerdown", (event) => {
        event.preventDefault();
        event.stopPropagation();
      });
      caption.addEventListener("pointerup", (event) => {
        event.preventDefault();
        event.stopPropagation();
        this.views.get(id)?.caption?.focus();
      });
    }
    const button = bar.createEl("button", {
      cls: "clickable-icon finenotes-note-island-button is-delete",
      attr: { "aria-label": this.host.text("delete"), type: "button" },
    });
    setIcon(button, "trash-2");
    // On pointerup: a Pencil's tap on a handwriting section makes no click.
    button.addEventListener("pointerdown", (event) => {
      event.preventDefault();
      event.stopPropagation();
    });
    button.addEventListener("pointerup", (event) => {
      event.preventDefault();
      event.stopPropagation();
      this.removeIsland(id);
    });
  }

  /** Show where a drawing would be split; tapped again, the line goes. */
  private offerSplit(id: string): void {
    if (this.split) {
      this.endSplit();
      return;
    }
    const ink = this.views.get(id)?.ink;
    const block = this.note.blocks[indexOfBlock(this.note, id)];
    const y = block?.type === "ink" ? splitPlace(block.strokes) : null;
    if (!ink || block?.type !== "ink" || y === null) return;
    this.split = new InkSplit({
      parent: ink.el,
      height: block.height,
      y,
      label: this.host.text("splitHere"),
      parts: (at) => splitsAt(block.strokes, at),
      done: (at) => {
        const edit = splitInk(this.note, indexOfBlock(this.note, id), at, this.newId);
        if (!edit) return;
        this.selectIsland(null);
        this.apply(edit.note, edit.caret);
      },
    });
  }

  /** A drawing no line can part has no split button. */
  private markWhole(block: InkBlock): void {
    this.views.get(block.id)?.el.toggleClass("is-whole", splitPlace(block.strokes) === null);
  }

  private endSplit(): void {
    this.split?.destroy();
    this.split = null;
  }

  private paperMenu(id: string, event: PointerEvent): void {
    const block = this.note.blocks.find((b) => b.id === id);
    if (!block || block.type !== "ink") return;
    const menu = new Menu();
    const icons: Record<InkPaper, string> = {
      blank: "square",
      lined: "align-justify",
      squared: "grid-3x3",
      dotted: "grip",
    };
    for (const paper of INK_PAPERS) {
      menu.addItem((item) =>
        item
          .setTitle(this.host.paperName(paper))
          .setIcon(icons[paper])
          .setChecked((block.paper ?? "blank") === paper)
          .onClick(() => this.setPaper(id, paper)),
      );
    }
    menu.showAtPosition({ x: event.clientX, y: event.clientY });
  }

  /** Give a handwriting section another paper; one undo step. */
  setPaper(id: string, paper: InkPaper): void {
    const block = this.note.blocks.find((b) => b.id === id);
    if (!block || block.type !== "ink" || (block.paper ?? "blank") === paper) return;
    const { paper: _old, ...rest } = block;
    const next: InkBlock = paper === "blank" ? rest : { ...rest, paper };
    this.apply(replaceBlock(this.note, indexOfBlock(this.note, id), next));
  }

  /** Pictures whose file has appeared, moved or gone: look them up again. */
  refreshImages(): void {
    for (const view of this.views.values()) {
      if (view.block.type === "image") this.drawImage(view, view.block);
    }
  }

  /** The theme or a pen setting changed. */
  /** The pane moved: the colours of its code went with the move. */
  refreshCode(): void {
    this.code.paint();
  }

  refreshInk(): void {
    for (const view of this.views.values()) view.ink?.redraw();
    for (const graph of this.graphs.values()) graph.redraw();
  }

  // -------------------------------------------------------------- selection

  private pointOf(node: Node | null, offset: number): NotePoint | null {
    if (!node || !this.root.contains(node)) return null;
    const count = this.note.blocks.length;
    if (count === 0) return null;
    if (node === this.root) {
      if (offset < count) return { block: offset, offset: 0 };
      return { block: count - 1, offset: blockLength(this.note.blocks[count - 1]) };
    }
    let el: Node = node;
    while (el.parentNode && el.parentNode !== this.root) el = el.parentNode;
    const id = el.instanceOf(HTMLElement) ? (el.dataset.fnId ?? "") : "";
    const drawn = this.views.get(id)?.el === el;
    // A line the browser made has no id of ours: it is found by its place.
    const index = drawn
      ? indexOfBlock(this.note, id)
      : Array.prototype.indexOf.call(this.root.childNodes, el);
    const block = this.note.blocks[index];
    if (!block) return null;
    if (block.type !== "text") return { block: index, offset: 0 };
    return clampPoint(this.note, { block: index, offset: offsetOf(el, node, offset) });
  }

  /** The selection inside the note, start before end; null when it is elsewhere. */
  selection(): NoteRange | null {
    const selection = this.root.win.getSelection();
    if (!selection || selection.rangeCount === 0) return null;
    const anchor = this.pointOf(selection.anchorNode, selection.anchorOffset);
    const focus = this.pointOf(selection.focusNode, selection.focusOffset);
    return anchor && focus ? orderedRange(anchor, focus) : null;
  }

  private domPoint(point: NotePoint): { node: Node; offset: number } {
    const at = clampPoint(this.note, point);
    const block = this.note.blocks[at.block];
    const el = block ? this.views.get(block.id)?.el : undefined;
    if (!el || !block || block.type !== "text") return { node: this.root, offset: at.block };
    return positionAt(el, at.offset);
  }

  private select(range: NoteRange, focus = true): void {
    const selection = this.root.win.getSelection();
    if (!selection) return;
    const start = this.domPoint(range.start);
    const end = this.domPoint(range.end);
    const dom = this.root.doc.createRange();
    try {
      dom.setStart(start.node, start.offset);
      dom.setEnd(end.node, end.offset);
    } catch {
      return;
    }
    if (focus && !this.drawing && this.root.doc.activeElement !== this.root) {
      this.root.focus({ preventScroll: true });
    }
    selection.removeAllRanges();
    selection.addRange(dom);
    this.lastSelection = range;
  }

  private caretTo(point: NotePoint): void {
    this.select({ start: point, end: point });
    const id = this.note.blocks[clampPoint(this.note, point).block]?.id ?? "";
    this.views.get(id)?.el.scrollIntoView({ block: "nearest" });
  }

  private readonly onSelectionChange = (): void => {
    if (this.suggest) {
      const at = this.selection();
      if (!at || at.start.block !== this.suggest.block) this.closeSuggest();
    }
    this.followMarks();
    const range = this.selection();
    if (!range) return;
    this.lastSelection = range;
    if (this.selected && !this.drag) this.selectIsland(null);
    if (
      this.pending &&
      (!isCollapsed(range) ||
        range.start.block !== this.pending.at.block ||
        range.start.offset !== this.pending.at.offset)
    ) {
      this.pending = null;
    }
    this.queueState();
  };

  // -------------------------------------------------------------- changing the note

  private record(note: TextNote, selection: NoteRange | null, typing: boolean): void {
    const now = Date.now();
    const top = this.undoStack[this.undoStack.length - 1];
    if (typing && top?.typing && now - top.time < TYPING_GROUP_MS) {
      top.time = now;
    } else {
      this.undoStack.push({ note, selection, typing, time: now });
      if (this.undoStack.length > MAX_UNDO) this.undoStack.shift();
    }
    this.redoStack = [];
  }

  /**
   * Make `next` the note. `caret` is where the caret goes; `silent` changes
   * are housekeeping the user did not ask for, and leave nothing to undo.
   */
  private apply(next: TextNote, caret?: NotePoint | NoteRange | null, silent = false): void {
    if (next !== this.note) {
      if (!silent) this.record(this.note, this.lastSelection, false);
      this.note = withTypingLine(keepStarts(this.note, next), this.newId);
      this.render();
      this.host.changed();
    }
    if (caret) {
      if ("block" in caret) this.caretTo(caret);
      else this.select(caret);
    }
    this.followMarks();
    this.queueState();
  }

  /** The note changed as a whole (words replaced): one step to undo. */
  change(next: TextNote): void {
    this.apply(next);
  }

  undo(): void {
    this.step(this.undoStack, this.redoStack);
  }

  redo(): void {
    this.step(this.redoStack, this.undoStack);
  }

  private step(from: Snapshot[], to: Snapshot[]): void {
    const snapshot = from.pop();
    if (!snapshot) return;
    to.push({ note: this.note, selection: this.lastSelection, typing: false, time: 0 });
    this.note = snapshot.note;
    this.pending = null;
    this.render();
    if (snapshot.selection && !this.drawing) this.select(snapshot.selection);
    this.host.changed();
    this.queueState();
  }

  /**
   * Read the paragraphs back from the page after the browser edited them.
   * Whatever it left that the editor did not draw (a paragraph it made, a
   * stray text node) becomes a proper line. True when the note changed.
   */
  private syncFromDom(lines: ReadonlySet<Node> | null): boolean {
    if (lines) return this.syncLines(lines);
    const before = this.selection();
    const blocks: NoteBlock[] = [];
    const seen = new Set<string>();
    let stray = false;
    for (const child of Array.from(this.root.childNodes)) {
      if (child.nodeType !== 1) {
        const text = child.nodeValue ?? "";
        if (child.nodeType === 3 && text.trim()) {
          const block = textBlock(this.newId(), "body", [{ text, marks: 0 }]);
          blocks.push(block);
        }
        stray = true;
        continue;
      }
      const el = child as HTMLElement;
      const id = el.dataset.fnId ?? "";
      const view = this.views.get(id);
      const known = view !== undefined && view.el === el && !seen.has(id);
      if (el.dataset.fnIsland) {
        if (known) {
          blocks.push(view.block);
          seen.add(id);
        } else stray = true;
        continue;
      }
      const runs = readRuns(el);
      if (known && view.block.type === "text") {
        const old = view.block;
        const block = sameRuns(old.runs, runs) ? old : textBlock(id, old.kind, runs, old);
        view.block = block;
        el.toggleClass("is-blank", runs.length === 0);
        blocks.push(block);
        seen.add(id);
        continue;
      }
      // A paragraph the browser made: keep its text, draw it as one of ours.
      blocks.push(
        textBlock(this.newId(), kindOf(el.dataset.kind), runs, {
          indent: Number(el.dataset.indent) || 0,
        }),
      );
      stray = true;
    }
    const next = withTypingLine({ blocks }, this.newId);
    const changed =
      next.blocks.length !== this.note.blocks.length ||
      next.blocks.some((block, i) => block !== this.note.blocks[i]);
    this.note = next;
    if (stray || next.blocks.length !== blocks.length) {
      for (const view of this.views.values()) {
        if (!seen.has(view.block.id)) this.dropInk(view);
      }
      for (const id of Array.from(this.views.keys())) if (!seen.has(id)) this.views.delete(id);
      // Only what is not ours goes: taking every line out costs a long note half a second.
      const ours = new Set<Node>(Array.from(this.views.values(), (view) => view.el));
      for (const child of Array.from(this.root.childNodes)) if (!ours.has(child)) child.remove();
      this.render();
      if (before) this.select(before);
    } else {
      for (const [id, view] of this.views) {
        if (seen.has(id)) continue;
        this.dropInk(view);
        this.views.delete(id);
      }
      this.markFirst();
      this.markLists();
      this.markAnswers();
      this.sweepGraphs();
    }
    return changed;
  }

  /** Read back only these lines: all that a key inside a paragraph changes. */
  private syncLines(lines: ReadonlySet<Node>): boolean {
    let blocks: NoteBlock[] | null = null;
    let sums = false;
    for (const line of lines) {
      const el = line as HTMLElement;
      const view = this.views.get(el.dataset?.fnId ?? "");
      // Not a line of ours: read the whole page.
      if (!view || view.el !== el) return this.syncFromDom(null);
      const old = view.block;
      if (old.type !== "text") continue;
      const runs = readRuns(el);
      if (sameRuns(old.runs, runs)) continue;
      const block = textBlock(old.id, old.kind, runs, old);
      const index = this.note.blocks.indexOf(old);
      if (index < 0) return this.syncFromDom(null);
      blocks ??= this.note.blocks.slice();
      blocks[index] = block;
      view.block = block;
      el.toggleClass("is-blank", runs.length === 0);
      // Answers and graphs come only from lines with an "=".
      sums ||= blockText(old).includes("=") || blockText(block).includes("=");
    }
    if (!blocks) return false;
    this.note = { blocks };
    if (sums) this.markAnswers();
    return true;
  }

  // -------------------------------------------------------------- typing

  private touchesIsland(range: NoteRange): boolean {
    for (let i = range.start.block; i <= range.end.block; i++) {
      if (this.note.blocks[i]?.type !== "text") return true;
    }
    return false;
  }

  private readonly onBeforeInput = (event: InputEvent): void => {
    if (this.drawing) {
      event.preventDefault();
      return;
    }
    const type = event.inputType;
    if (this.inCell(event.target) && !type.startsWith("history")) return;
    const range = this.selection();
    this.selectionBefore = range;
    if (type === "historyUndo" || type === "historyRedo") {
      event.preventDefault();
      if (type === "historyUndo") this.undo();
      else this.redo();
      return;
    }
    if (type in FORMAT_MARKS) {
      event.preventDefault();
      this.toggleMark(FORMAT_MARKS[type]);
      return;
    }
    if (
      type.startsWith("format") ||
      type === "insertFromDrop" ||
      type.startsWith("insertFromPaste")
    ) {
      // Paste and drop are handled by their own events; other formats are not offered.
      event.preventDefault();
      return;
    }
    if (!range || event.isComposing) return;
    const collapsed = isCollapsed(range);
    const across = range.start.block !== range.end.block || this.touchesIsland(range);

    if (type === "insertParagraph" || type === "insertLineBreak") {
      event.preventDefault();
      const here = this.note.blocks[range.end.block];
      if (here && this.folded.has(here.id)) this.toggleFold(here.id);
      // "```python" and Return opens a code block, as in Markdown.
      const fence =
        collapsed && here?.type === "text" && here.kind === "body"
          ? typedFence(blockText(here))
          : null;
      if (here && fence !== null && range.end.offset === blockLength(here)) {
        const line = textBlock(here.id, "mono", [], { code: fence, opens: true });
        const at = { block: range.end.block, offset: 0 };
        this.apply(replaceBlock(this.note, at.block, line), at);
        return;
      }
      // "---" and Return draws a line.
      const rule =
        collapsed && here && range.end.offset === blockLength(here)
          ? (typedRule(this.note, range.end.block, this.newId) ??
            typedFormula(this.note, range.end.block, this.newId))
          : null;
      if (rule) {
        this.apply(rule.note, rule.caret);
        return;
      }
      // The closing fence, or a second empty line, and Return ends it.
      const left = collapsed ? leaveCode(this.note, range.start) : null;
      if (left) {
        this.apply(left.note, left.caret);
        return;
      }
      let note = this.note;
      let at = range.start;
      if (!collapsed) ({ note, caret: at } = deleteRange(note, range, this.newId));
      const edit = splitBlock(note, at, this.newId);
      this.apply(edit.note, edit.caret);
      return;
    }

    if (type.startsWith("delete")) {
      if (!collapsed) {
        if (!across) return;
        event.preventDefault();
        const edit = deleteRange(this.note, range, this.newId);
        this.apply(edit.note, edit.caret);
        return;
      }
      const block = this.note.blocks[range.start.block];
      if (type.endsWith("Backward") && range.start.offset === 0) {
        event.preventDefault();
        this.backspace(range.start.block);
        return;
      }
      if (type.endsWith("Forward") && range.start.offset === blockLength(block)) {
        event.preventDefault();
        const edit = deleteAtEnd(this.note, range.start.block);
        const next = this.note.blocks[range.start.block + 1];
        if (edit) this.apply(edit.note, edit.caret);
        else if (next && next.type !== "text") this.selectIsland(next.id);
      }
      return;
    }

    if (type !== "insertText" && type !== "insertReplacementText") return;
    const data = event.data ?? "";
    if (across) {
      event.preventDefault();
      const removed = deleteRange(this.note, range, this.newId);
      const edit = insertText(removed.note, removed.caret, data, 0);
      this.apply(edit.note, edit.caret);
      return;
    }
    const block = this.note.blocks[range.start.block];
    if (!collapsed || type !== "insertText" || block.type !== "text") return;
    if (data === " ") {
      // "[!tip] " makes the line a callout, as it does in Obsidian.
      const callout = typedCallout(this.note, range.start.block, range.start.offset);
      if (callout) {
        event.preventDefault();
        this.apply(callout, { block: range.start.block, offset: 0 });
        return;
      }
      // "- " at the start of a line makes it a bullet, as Markdown users expect.
      const typed = blockText(block).slice(0, range.start.offset);
      const kind = typed.length <= 6 ? shortcutKind(block.kind, typed) : null;
      if (kind) {
        event.preventDefault();
        const rest = sliceRuns(block.runs, range.start.offset);
        const level = shortcutLevel(typed);
        const line = textBlock(block.id, kind, rest, { level });
        const next = replaceBlock(this.note, range.start.block, line);
        this.apply(next, { block: range.start.block, offset: 0 });
        return;
      }
    }
    // The second ` of a pair turns what is between them into code; typing goes on after it.
    const code = data === "`" ? closeCode(this.note, range.start) : null;
    if (code) {
      event.preventDefault();
      const marks = marksBefore(block.runs, range.start.offset) & ~CODE;
      this.apply(code.note, code.caret);
      this.pending = { marks, at: code.caret };
      return;
    }
    if (this.pending && data) {
      event.preventDefault();
      const marks = this.pending.marks;
      this.pending = null;
      const before = this.note;
      const edit = insertText(before, range.start, data, marks);
      this.record(before, range, true);
      this.apply(edit.note, edit.caret, true);
    }
  };

  private readonly onInput = (event: Event): void => {
    if (this.inCell(event.target)) return;
    const before = this.note;
    const lines = this.changes.take();
    this.undecorated = bothLines(this.undecorated, lines);
    if (this.syncFromDom(lines)) {
      this.record(before, this.selectionBefore, true);
      this.host.changed();
    }
    // A composing keyboard's words wait: drawing the line again would end the composition.
    if (!(event as InputEvent).isComposing) {
      this.redecorate(this.undecorated);
      this.undecorated = new Set();
      this.updateSuggest();
    }
    this.queueState();
  };

  /** The composed word is there: what waited for it is drawn now. */
  private readonly onComposed = (): void => {
    if (!this.composing) return;
    this.composing = false;
    this.redecorate(this.undecorated);
    this.undecorated = new Set();
    this.followMarks();
    this.updateSuggest();
  };

  private backspace(index: number): void {
    const result = backspaceAtStart(this.note, index);
    if (result.kind === "edited") this.apply(result.note, result.caret);
    else if (result.kind === "select") this.selectIsland(this.note.blocks[result.block].id);
  }

  private readonly onKeyDown = (event: KeyboardEvent): void => {
    if (this.suggestKey(event)) return;
    const mod = event.ctrlKey || event.metaKey;
    const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
    const handled = (): void => {
      event.preventDefault();
      event.stopPropagation();
    };
    if (mod && !event.altKey && (key === "z" || key === "y")) {
      handled();
      if (key === "y" || event.shiftKey) this.redo();
      else this.undo();
      return;
    }
    if (this.inCell(event.target)) return;
    if (event.altKey && !mod && !event.shiftKey && (key === "ArrowUp" || key === "ArrowDown")) {
      if (this.drawing) return;
      handled();
      this.moveBy(key === "ArrowUp" ? -1 : 1);
      return;
    }
    if (this.selected) {
      const index = indexOfBlock(this.note, this.selected);
      if (key === "Backspace" || key === "Delete") {
        handled();
        this.removeIsland(this.selected);
      } else if (key === "Enter") {
        handled();
        const edit = splitBlock(this.note, { block: index, offset: 0 }, this.newId);
        this.selectIsland(null);
        this.apply(edit.note, edit.caret);
      } else if (key === "ArrowUp" || key === "ArrowLeft") {
        handled();
        this.leaveIsland(index, -1);
      } else if (key === "ArrowDown" || key === "ArrowRight") {
        handled();
        this.leaveIsland(index, 1);
      } else if (key === "Escape") {
        handled();
        this.selectIsland(null);
      }
      return;
    }
    if (this.drawing && this.inkKey(key, mod)) {
      handled();
      return;
    }
    if (key === "Escape" && this.drawing) {
      handled();
      this.setDrawing(false);
      return;
    }
    if (this.drawing) return;
    if (mod && !event.altKey) {
      const mark = key === "b" ? BOLD : key === "i" ? ITALIC : key === "u" ? UNDERLINE : 0;
      const strike = key === "x" && event.shiftKey ? STRIKE : 0;
      if (mark || strike) {
        handled();
        this.toggleMark(mark || strike);
      }
      return;
    }
    if (key === "Tab") {
      const range = this.selection();
      if (!range) return;
      const next = indentBlocks(this.note, range, event.shiftKey ? -1 : 1);
      // Tab only means something in a list; elsewhere it stays Obsidian's.
      if (next === this.note && !this.state().inList) return;
      handled();
      this.apply(next, range);
    }
  };

  /** Alt and an arrow: the lines of the selection, or the selected section, a step up or down. */
  private moveBy(direction: -1 | 1): void {
    const id = this.selected;
    const range = id ? this.clipRange() : this.selection();
    const moved = range ? moveLines(this.note, range, direction, this.folded) : null;
    if (!moved) return;
    this.apply(moved.note, id ? null : moved.range);
    // Moved into a folded section, it would be gone from the page.
    this.unfoldOver(moved.range.start.block);
    const shown = id ?? this.note.blocks[moved.range.start.block]?.id ?? "";
    this.views.get(shown)?.el.scrollIntoView({ block: "nearest" });
  }

  /** From a selected section to the text beside it. */
  private leaveIsland(index: number, direction: -1 | 1): void {
    for (let i = index + direction; i >= 0 && i < this.note.blocks.length; i += direction) {
      const block = this.note.blocks[i];
      if (block.type !== "text") continue;
      this.selectIsland(null);
      this.caretTo({ block: i, offset: direction < 0 ? blockLength(block) : 0 });
      return;
    }
  }

  // -------------------------------------------------------------- styles

  private workingRange(): NoteRange | null {
    return this.selection() ?? this.lastSelection;
  }

  toggleMark(mark: Marks): void {
    const range = this.workingRange();
    if (!range || this.drawing) return;
    if (isCollapsed(range)) {
      const block = this.note.blocks[range.start.block];
      if (!block || block.type !== "text" || block.kind === "mono") return;
      const base = this.pending?.marks ?? marksBefore(block.runs, range.start.offset);
      const marks = (base & mark) !== 0 ? base & ~mark : withMarkOn(base, mark);
      this.pending = { marks, at: range.start };
      this.select(range);
      this.queueState();
      return;
    }
    this.apply(toggleMark(this.note, range, mark), range);
  }

  setKind(kind: TextKind, level?: HeadingLevel): void {
    const range = this.workingRange();
    if (!range || this.drawing) return;
    this.apply(setKind(this.note, range, kind, level), range);
  }

  /** The callout button: the lines of the selection in one, or out of it. */
  toggleCallout(): void {
    const range = this.workingRange();
    if (!range || this.drawing) return;
    this.apply(toggleCallout(this.note, range), range);
  }

  /** Draw a line across the note at the caret. */
  insertRule(): void {
    if (!this.drawing) this.insertBlocks([{ type: "rule", id: this.newId() }], true);
  }

  indent(delta: number): void {
    const range = this.workingRange();
    if (!range || this.drawing) return;
    this.apply(indentBlocks(this.note, range, delta), range);
  }

  // -------------------------------------------------------------- paste and pictures

  /** Blocks put in at the caret: in place of the selected words, or `after` them. */
  private insertBlocks(blocks: readonly NoteBlock[], after = false): void {
    if (blocks.length === 0) return;
    const last = this.note.blocks.length - 1;
    const end = { block: last, offset: blockLength(this.note.blocks[last]) };
    const section = this.selected ? this.clipRange() : null;
    let range = section ?? this.workingRange() ?? { start: end, end };
    if (after && !section) range = { start: range.end, end: range.end };
    this.selectIsland(null);
    let note = this.note;
    let at = range.start;
    if (!isCollapsed(range)) ({ note, caret: at } = deleteRange(note, range, this.newId));
    const edit = insertBlocksAt(note, at, blocks, this.newId);
    this.apply(edit.note, edit.caret);
  }

  /** Put pictures in at the caret (or at the end, with none). */
  async insertImages(files: File[]): Promise<void> {
    const saved = await this.host.saveImages(files);
    // A picture narrower than the column is shown at its own size, not blown up.
    const blocks = saved.map(({ path, width }): ImageBlock => {
      const fitted = width > 0 ? imageWidthFor(width / INK_WIDTH) : undefined;
      return { type: "image", id: this.newId(), path, ...(fitted ? { width: fitted } : {}) };
    });
    if (this.drawing) this.setDrawing(false);
    this.insertBlocks(blocks);
  }

  /** What a copy takes: the selected section, else the selected text. */
  private clipRange(): NoteRange | null {
    const block = this.selected ? indexOfBlock(this.note, this.selected) : -1;
    if (block >= 0) return { start: { block, offset: 0 }, end: { block, offset: 0 } };
    return this.selection();
  }

  private onCopy(event: ClipboardEvent, cut: boolean): void {
    if (this.drawing || this.inCell(event.target)) return;
    this.clipboard.take(event, cut);
  }

  private readonly onPaste = (event: ClipboardEvent): void => {
    event.preventDefault();
    const data = event.clipboardData;
    if (!data || this.drawing) return;
    const files = Array.from(data.files).filter((file) => file.type.startsWith("image/"));
    if (files.length > 0) {
      void this.insertImages(files);
      return;
    }
    const text = data.getData("text/plain");
    // An address pasted over words makes them a link to it.
    const address = onlyAddress(text);
    const range = address ? this.selection() : null;
    const place = range && !isCollapsed(range) ? linkPlace(this.note, range) : null;
    const words = place !== null && place.shown.to > place.shown.from;
    const link = address && words ? this.linkTo(place, address) : null;
    if (link) {
      link();
      return;
    }
    this.insertBlocks(this.clipboard.read(text));
  };

  private readonly onDragOver = (event: DragEvent): void => {
    if (event.dataTransfer?.types.includes("Files")) event.preventDefault();
  };

  private readonly onDrop = (event: DragEvent): void => {
    event.preventDefault();
    const files = Array.from(event.dataTransfer?.files ?? []).filter((file) =>
      file.type.startsWith("image/"),
    );
    if (files.length > 0) void this.insertImages(files);
  };

  // -------------------------------------------------------------- sections

  private selectIsland(id: string | null): void {
    if (this.selected === id) return;
    this.endSplit();
    if (this.selected) this.views.get(this.selected)?.el.removeClass("is-selected");
    this.selected = id;
    if (id) {
      const view = this.views.get(id);
      view?.el.addClass("is-selected");
      if (view?.block.type === "ink") this.markWhole(view.block);
      this.root.win.getSelection()?.removeAllRanges();
      // The pane takes the keys (Backspace, the arrows) without raising a keyboard.
      this.el.focus({ preventScroll: true });
    }
  }

  private setActive(id: string | null): void {
    if (this.active === id) return;
    if (this.active) this.views.get(this.active)?.el.removeClass("is-active");
    this.active = id;
    if (id) this.views.get(id)?.el.addClass("is-active");
  }

  private removeIsland(id: string): void {
    const index = indexOfBlock(this.note, id);
    if (index < 0) return;
    this.selectIsland(null);
    const next = removeBlock(this.note, index);
    const at = Math.min(index, next.blocks.length - 1);
    const block = next.blocks[at];
    this.apply(next, !this.drawing && block?.type === "text" ? { block: at, offset: 0 } : null);
  }

  /** A picture's caption was typed in; "" takes it off. */
  private commitCaption(id: string, text: string): void {
    const index = indexOfBlock(this.note, id);
    const block = this.note.blocks[index];
    if (block?.type !== "image" || (block.caption ?? "") === text) return;
    this.record(this.note, this.lastSelection, true);
    this.note = replaceBlock(this.note, index, captioned(block, text));
    this.render();
    this.host.changed();
    this.queueState();
  }

  /** A table's cells or shape changed; typing in a cell groups with the typing around it. */
  private commitTable(id: string, next: TableBlock, typing: boolean): void {
    const index = indexOfBlock(this.note, id);
    if (index < 0) return;
    this.record(this.note, this.lastSelection, typing);
    this.note = replaceBlock(this.note, index, next);
    this.render();
    this.host.changed();
    this.queueState();
  }

  /** Put a new table in at the caret, its first cell ready to type in. */
  insertTable(): void {
    if (this.drawing) return;
    const table = emptyTable(this.newId());
    this.insertBlocks([table]);
    this.views.get(table.id)?.table?.focusCell({ row: 0, column: 0 });
  }

  /** Whether an event happened in a field of a section's own (a table's cell, a caption). */
  private inCell(target: EventTarget | null): boolean {
    const node = target as Node | null;
    const el = node?.instanceOf(Element) ? node : node?.parentElement;
    return el?.closest(".finenotes-note-table [data-row], .finenotes-note-caption") != null;
  }

  private commitInk(id: string, next: InkBlock, manual: boolean): void {
    const index = indexOfBlock(this.note, id);
    if (index < 0) return;
    if (manual) this.manual.add(id);
    else this.grown.add(id);
    this.lastWritten = id;
    this.apply(replaceBlock(this.note, index, next));
  }

  // -------------------------------------------------------------- the lasso

  private pickChanged(id: string): void {
    const pick = this.views.get(id)?.ink?.pick;
    if (pick?.any) {
      if (this.pickedIn !== id) this.clearPick();
      this.pickedIn = id;
      // The pane takes the keys (Delete, copy) without raising a keyboard.
      this.el.focus({ preventScroll: true });
    } else if (this.pickedIn === id) this.pickedIn = null;
    this.queueState();
  }

  /** The section with picked ink, what is picked, and how it looks. */
  private pickedSection(): {
    ink: InkSection;
    block: InkBlock;
    ids: ReadonlySet<string>;
    look: { color: string | null; marker: boolean };
  } | null {
    const ink = this.pickedIn ? this.views.get(this.pickedIn)?.ink : undefined;
    const block = this.note.blocks[indexOfBlock(this.note, this.pickedIn ?? "")];
    if (!ink?.pick.any || block?.type !== "ink") return null;
    const ids = ink.pick.picked;
    return { ink, block, ids, look: pickedLook(block.strokes, ids) };
  }

  clearPick(): void {
    const id = this.pickedIn;
    this.pickedIn = null;
    if (id) this.views.get(id)?.ink?.pick.clear();
  }

  recolourPicked(color: string): void {
    const on = this.pickedSection();
    if (!on) return;
    const strokes = recoloured(on.block.strokes, on.ids, color);
    this.commitInk(on.block.id, { ...on.block, strokes }, false);
  }

  deletePicked(): void {
    const on = this.pickedSection();
    if (!on) return;
    const strokes = without(on.block.strokes, on.ids);
    this.commitInk(on.block.id, { ...on.block, strokes }, false);
  }

  copyPicked(): void {
    const on = this.pickedSection();
    if (!on) return;
    copiedInk = on.block.strokes.filter((stroke) => on.ids.has(stroke.id));
    copiedFrom = on.block.id;
    this.queueState();
  }

  /** Put the copied ink in the section in use, where it was or a step beside it, picked. */
  pasteInk(): void {
    if (copiedInk.length === 0) return;
    const used = [this.pickedIn, this.active, this.lastWritten].find(
      (id) => id !== null && this.views.get(id)?.ink,
    );
    if (!used) this.openSection(null);
    const id = used ?? this.active;
    const block = this.note.blocks[indexOfBlock(this.note, id ?? "")];
    if (!id || block?.type !== "ink") return;
    const ink = this.views.get(id)?.ink;
    const there = copiedFrom === id && inkBottom(copiedInk) <= block.height;
    const top = there ? undefined : (ink?.viewTop ?? 0) + PASTE_ROOM;
    const copies = pasted(block.strokes, copiedInk, () => this.newStrokeId(), top);
    const strokes = [...block.strokes, ...copies];
    const height = grownHeight(block.height, inkBottom(copies));
    this.commitInk(id, { ...block, strokes, height }, false);
    this.setActive(id);
    this.views.get(id)?.ink?.pick.set(new Set(copies.map((stroke) => stroke.id)));
  }

  /** The keys that work on picked ink. */
  private inkKey(key: string, mod: boolean): boolean {
    if (mod && key === "v" && copiedInk.length > 0) {
      this.pasteInk();
      return true;
    }
    if (!this.pickedSection()) return false;
    if (key === "Escape") this.clearPick();
    else if (key === "Delete" || key === "Backspace") this.deletePicked();
    else if (mod && key === "c") this.copyPicked();
    else if (mod && key === "x") {
      this.copyPicked();
      this.deletePicked();
    } else return false;
    return true;
  }

  // -------------------------------------------------------------- readings and search

  /** The section written in last, if it is still there. */
  lastInk(): string | null {
    return this.lastWritten && indexOfBlock(this.note, this.lastWritten) >= 0
      ? this.lastWritten
      : null;
  }

  /** Whether a stroke is open: nothing should change the note under the pen. */
  isPenDown(): boolean {
    return this.penIsDown;
  }

  /**
   * Keep what the device read a section as (null: no reading), when its
   * ink is still the ink that was read (`of`). Nothing to undo: it is
   * housekeeping, as saving the file is. False when the section has gone
   * or its ink changed meanwhile.
   */
  setReading(id: string, reading: { text: string; of: string } | null): boolean {
    const index = indexOfBlock(this.note, id);
    const block = this.note.blocks[index];
    if (!block || block.type !== "ink") return false;
    if (reading && inkReadingHash(block.strokes) !== reading.of) return false;
    const next = withReading(block, reading);
    if (next !== block) this.apply(replaceBlock(this.note, index, next), null, true);
    return true;
  }

  /** Replace a handwriting section with typed paragraphs of what it says: one undo step. */
  private async turnIntoText(id: string): Promise<void> {
    const block = this.note.blocks.find((b) => b.id === id);
    if (!block || block.type !== "ink" || !this.host.turnIntoText) return;
    const text = await this.host.turnIntoText(block);
    // The section may have changed or gone while it was read (a reading kept meanwhile is no change).
    const index = indexOfBlock(this.note, id);
    const now = this.note.blocks[index];
    if (text === null || now?.type !== "ink" || now.strokes !== block.strokes) return;
    const edit = turnInkIntoText(this.note, index, text, this.newId);
    if (!edit) return;
    this.selectIsland(null);
    if (this.drawing) this.setDrawing(false);
    this.apply(edit.note, edit.caret);
  }

  /**
   * Light what a search found: typed words with a highlight over the text
   * (the browser's own, so neither the caret nor the keyboard moves), and
   * the sections that hold it with an outline, until `markInk` lights
   * their words. The first hit is scrolled into view.
   */
  showHits(hits: readonly NoteHit[], current: number | null, scroll: boolean): void {
    this.clearHits();
    const ranges: Range[] = [];
    const now: Range[] = [];
    hits.forEach((hit, i) => {
      const view = this.views.get(this.note.blocks[hit.block]?.id ?? "");
      if (hit.kind === "ink" || hit.kind === "caption") {
        // Two places in one caption are one outline, and either makes it the current one.
        view?.el.addClass("is-search-hit");
        if (i === current) view?.el.addClass("is-current-hit");
        return;
      }
      const range = this.rangeOf(hit, view);
      if (!range) return;
      (i === current ? now : ranges).push(range);
      // Found in what a link or a formula hides: it shows its source while it is lit.
      const inside = range.startContainer.parentElement?.closest(".finenotes-note-syntax");
      inside?.parentElement?.addClass("is-found");
    });
    const win = this.root.win as HighlightWindow;
    const registry = win.CSS?.highlights;
    if (registry && win.Highlight) {
      if (ranges.length > 0) registry.set(SEARCH_HIGHLIGHT, new win.Highlight(...ranges));
      if (now.length > 0) registry.set(CURRENT_HIGHLIGHT, new win.Highlight(...now));
    }
    this.lit = hits.length > 0;
    const shown = hits[current ?? 0];
    if (shown && scroll) this.bringIn(shown, now[0] ?? null);
  }

  /** The characters of a hit, on the page; null where the page has not drawn them. */
  private rangeOf(
    hit: Exclude<NoteHit, { kind: "ink" | "caption" }>,
    view: BlockView | undefined,
  ): Range | null {
    if (hit.kind === "cell") {
      return view?.table?.rangeOf(hit.row, hit.column, hit.start, hit.end) ?? null;
    }
    const start = this.domPoint({ block: hit.block, offset: hit.start });
    const end = this.domPoint({ block: hit.block, offset: hit.end });
    const range = this.root.doc.createRange();
    try {
      range.setStart(start.node, start.offset);
      range.setEnd(end.node, end.offset);
      return range;
    } catch {
      return null;
    }
  }

  /** Scroll a hit to the middle, unless it can be seen already; a fold over it opens. */
  private bringIn(hit: NoteHit, range: Range | null): void {
    this.unfoldOver(hit.block);
    const el = this.views.get(this.note.blocks[hit.block]?.id ?? "")?.el;
    if (!el) return;
    const at = (range ?? el).getBoundingClientRect();
    const pane = this.el.getBoundingClientRect();
    if (at.top < pane.top + 8 || at.bottom > pane.bottom - 8) {
      const middle = at.top + at.height / 2 - (pane.top + pane.height / 2);
      this.el.scrollTo({ top: Math.max(0, this.el.scrollTop + middle) });
    }
    this.near.soon();
  }

  /** A search in the note is on: what it found stays lit while the note is written in. */
  keepsHits = false;

  /** Light the words a search found in a section, each its strokes. */
  markInk(id: string, groups: readonly (readonly string[])[]): void {
    const view = this.views.get(id);
    if (!view?.ink || groups.length === 0) return;
    view.ink.setHits(groups);
    view.el.removeClass("is-search-hit");
    this.lit = true;
  }

  clearHits(): void {
    if (!this.lit) return;
    this.lit = false;
    const registry = (this.root.win as HighlightWindow).CSS?.highlights;
    registry?.delete(SEARCH_HIGHLIGHT);
    registry?.delete(CURRENT_HIGHLIGHT);
    for (const view of this.views.values()) {
      view.el.removeClasses(["is-search-hit", "is-current-hit"]);
      view.ink?.setHits(null);
    }
    this.root.querySelectorAll(".is-found").forEach((el) => el.removeClass("is-found"));
  }

  private islandAt(target: EventTarget | null): BlockView | null {
    const node = target as Node | null;
    const el = node?.instanceOf(Element) ? node.closest("[data-fn-island]") : null;
    const id = el?.instanceOf(HTMLElement) ? (el.dataset.fnId ?? "") : "";
    return this.views.get(id) ?? null;
  }

  private readonly onRootDown = (event: PointerEvent): void => {
    this.lastDownType = event.pointerType;
    this.dragged = false;
    this.pressed = this.drawing ? null : closedMarkAt(this.root, event.target);
    const typing = this.root.doc.activeElement === this.root;
    this.pressedFrom = typing ? this.lastSelection : null;
    const view = this.islandAt(event.target);
    if (!view) {
      if (this.selected) this.selectIsland(null);
      // A tap on the text with a finger or the mouse ends drawing: typing is what was meant.
      if (this.drawing) {
        if (event.pointerType !== "pen") this.setDrawing(false);
        return;
      }
      if (event.pointerType === "mouse" && event.button !== 0) return;
      if (this.pressed && event.pointerType === "mouse") this.holdMark();
      const grip = this.gripAt(event);
      if (grip) this.beginDrag(grip, event);
      return;
    }
    if (this.drawing) return;
    if (event.pointerType === "mouse" && event.button !== 0) return;
    const target = event.target as HTMLElement;
    if (target.closest(".finenotes-note-island-bar, .finenotes-note-ink-edge")) return;
    // A press in a table's cell puts the caret there; the table's edge selects and drags it.
    if (this.inCell(target)) {
      if (this.selected) this.selectIsland(null);
      return;
    }
    if (target.closest(".finenotes-note-handle") && view.block.type === "image") {
      event.preventDefault();
      this.selectIsland(view.block.id);
      this.resizeImage(view, event);
      return;
    }
    if (event.pointerType !== "touch") event.preventDefault();
    this.selectIsland(view.block.id);
    this.beginDrag([view.block.id], event);
  };

  /** Until the mouse is let go, the link under it keeps its words. */
  private holdMark(): void {
    this.holdsMark = true;
    const { win, doc } = this.el;
    const done = (): void => {
      doc.removeEventListener("pointerup", done);
      doc.removeEventListener("pointercancel", done);
      // After the click this ends in.
      win.setTimeout(() => {
        this.holdsMark = false;
        if (this.root.isConnected) this.followMarks();
      }, 0);
    };
    doc.addEventListener("pointerup", done);
    doc.addEventListener("pointercancel", done);
  }

  /** What a press on a list item's marker or a heading's chevron can drag, by id; else null. */
  private gripAt(event: MouseEvent): string[] | null {
    const { blocks } = this.note;
    const heading = this.foldAt(event);
    const id = heading ?? this.markerAt(event)?.dataset.fnId ?? "";
    const index = indexOfBlock(this.note, id);
    if (index < 0) return null;
    const { from, to } = heading ? headingGroup(blocks, index) : groupAt(blocks, index);
    return blocks.slice(from, to + 1).map((block) => block.id);
  }

  /** A press on a checklist item's box, or on a section, must not move the caret. */
  private readonly onRootMouseDown = (event: MouseEvent): void => {
    if (this.inCell(event.target)) return;
    if (
      this.markerAt(event) !== null ||
      this.foldAt(event) ||
      codeHeadAt(event) ||
      this.calloutAt(event) ||
      // A finger on a link opens it: no caret, no keyboard.
      (this.pressed !== null && this.lastDownType !== "mouse") ||
      this.islandAt(event.target)
    ) {
      event.preventDefault();
    }
  };

  private readonly onRootClick = (event: MouseEvent): void => {
    if (this.drawing) return;
    if (this.dragged) {
      this.dragged = false;
      event.preventDefault();
      return;
    }
    const fold = this.foldAt(event);
    if (fold) {
      event.preventDefault();
      this.toggleFold(fold);
      return;
    }
    const head = codeHeadAt(event);
    if (head) {
      event.preventDefault();
      this.tapCode(event, head);
      return;
    }
    const callout = this.calloutAt(event);
    if (callout) {
      event.preventDefault();
      this.tapCallout(event, callout);
      return;
    }
    if (this.tapMark(event)) return;
    if (this.takeAnswer(event)) return;
    const marker = this.markerAt(event);
    const index = indexOfBlock(this.note, marker?.dataset.fnId ?? "");
    if (!marker || index < 0) return;
    event.preventDefault();
    if (marker.dataset.kind !== "check") {
      this.caretTo({ block: index, offset: 0 });
      return;
    }
    const range = this.lastSelection;
    this.apply(toggleChecked(this.note, index));
    if (range && this.root.doc.activeElement === this.root) this.select(range);
  };

  /** The callout whose icon is under the pointer: its first line. */
  private calloutAt(event: MouseEvent): HTMLElement | null {
    const node = event.target as Node | null;
    const line = node?.instanceOf(Element) ? node.closest(".finenotes-note-line") : null;
    if (!line?.instanceOf(HTMLElement) || !line.hasClass("is-callout-start")) return null;
    return this.inGutter(line, event) ? line : null;
  }

  /** A tap on a callout's icon: choose what kind it is. */
  private tapCallout(event: MouseEvent, line: HTMLElement): void {
    const id = line.dataset.fnId ?? "";
    const block = this.note.blocks[indexOfBlock(this.note, id)];
    if (block?.type !== "text" || !block.callout) return;
    calloutMenu(
      event,
      calloutLook(block.callout.type),
      (look) => this.host.calloutName(look),
      (look) => {
        const at = indexOfBlock(this.note, id);
        if (at >= 0) this.apply(setCalloutType(this.note, at, look));
      },
    );
  }

  /** A tap on a code block's head: copy it, or choose its language. */
  private tapCode(event: MouseEvent, head: { line: HTMLElement; part: "name" | "copy" }): void {
    const id = head.line.dataset.fnId ?? "";
    const index = indexOfBlock(this.note, id);
    const block = this.note.blocks[index];
    if (block?.type !== "text") return;
    if (head.part === "copy") {
      const text = codeText(this.note.blocks, index);
      void copyCode(head.line, text, this.host.text("copyFailed"));
      return;
    }
    languageMenu(event, block.code, this.host.text("plainCode"), (code) => {
      const at = indexOfBlock(this.note, id);
      if (at >= 0) this.apply(setCodeLanguage(this.note, at, code));
    });
  }

  /** The list item whose bullet, number or box is under the pointer; else null. */
  private markerAt(event: MouseEvent): HTMLElement | null {
    const node = event.target as Node | null;
    const line = node?.instanceOf(Element) ? node.closest(".finenotes-note-line") : null;
    if (!line?.instanceOf(HTMLElement) || !canIndent(kindOf(line.dataset.kind))) return null;
    return this.inGutter(line, event) ? line : null;
  }

  /** Whether the pointer is in the room a line keeps before its text. */
  private inGutter(line: HTMLElement, event: MouseEvent): boolean {
    const rect = line.getBoundingClientRect();
    const style = this.root.win.getComputedStyle(line);
    const rtl = style.direction === "rtl";
    const gutter = parseFloat(rtl ? style.paddingRight : style.paddingLeft) || 0;
    return rtl ? event.clientX > rect.right - gutter : event.clientX < rect.left + gutter;
  }

  private resizeImage(view: BlockView, down: PointerEvent): void {
    const handle = down.target as HTMLElement;
    const block = view.block as ImageBlock;
    const column = this.root.clientWidth || 1;
    const startWidth = view.el.getBoundingClientRect().width;
    const rtl = this.root.win.getComputedStyle(this.root).direction === "rtl";
    let share = imageShare(block);
    try {
      handle.setPointerCapture(down.pointerId);
    } catch {
      // A pointer that is already gone cannot be captured.
    }
    view.el.addClass("is-resizing");
    const move = (event: PointerEvent): void => {
      if (event.pointerId !== down.pointerId) return;
      const dx = (event.clientX - down.clientX) * (rtl ? -1 : 1);
      const width = imageWidthFor((startWidth + dx) / column);
      share = width === undefined ? 1 : width / INK_WIDTH;
      view.el.setCssProps({ "--fn-share": String(share) });
    };
    const up = (event: PointerEvent): void => {
      if (event.pointerId !== down.pointerId) return;
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("pointerup", up);
      handle.removeEventListener("pointercancel", up);
      view.el.removeClass("is-resizing");
      const width = imageWidthFor(share);
      const index = indexOfBlock(this.note, block.id);
      if (index < 0 || width === block.width) return;
      const { width: _old, ...rest } = block;
      this.apply(replaceBlock(this.note, index, width === undefined ? rest : { ...rest, width }));
    };
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", up);
    handle.addEventListener("pointercancel", up);
  }

  // -------------------------------------------------------------- moving sections and lines

  private beginDrag(ids: readonly string[], event: PointerEvent): void {
    this.endDrag(false);
    const touch = event.pointerType === "touch";
    const drag: Drag = {
      ids,
      pointer: event.pointerId,
      touch,
      startX: event.clientX,
      startY: event.clientY,
      startScroll: this.el.scrollTop,
      lastY: event.clientY,
      lifted: false,
      timer: 0,
      target: -1,
    };
    this.drag = drag;
    // A finger that rests on a section lifts it; one that moves at once is scrolling.
    if (touch) drag.timer = this.el.win.setTimeout(() => this.lift(), HOLD_MS);
    const doc = this.el.doc;
    doc.addEventListener("pointermove", this.onDragMove);
    doc.addEventListener("pointerup", this.onDragEnd);
    doc.addEventListener("pointercancel", this.onDragEnd);
  }

  /** The elements of what is dragged. */
  private draggedEls(drag: Drag): HTMLElement[] {
    return drag.ids.flatMap((id) => this.views.get(id)?.el ?? []);
  }

  private lift(): void {
    const drag = this.drag;
    const els = drag ? this.draggedEls(drag) : [];
    if (!drag || els.length === 0 || drag.lifted) return;
    drag.lifted = true;
    for (const el of els) el.addClass("is-lifted");
    this.el.addClass("is-moving");
    this.placeDrag();
    const tick = (): void => {
      if (!this.drag?.lifted) return;
      const rect = this.el.getBoundingClientRect();
      const y = this.drag.lastY;
      let speed = 0;
      if (y < rect.top + EDGE_SCROLL_PX) speed = -(rect.top + EDGE_SCROLL_PX - y) / 4;
      else if (y > rect.bottom - EDGE_SCROLL_PX) speed = (y - (rect.bottom - EDGE_SCROLL_PX)) / 4;
      if (speed !== 0) {
        this.el.scrollTop += Math.max(-18, Math.min(18, speed));
        this.placeDrag();
      }
      this.dragFrame = this.el.win.requestAnimationFrame(tick);
    };
    this.dragFrame = this.el.win.requestAnimationFrame(tick);
  }

  /** Move the lifted section with the pointer and show where it would land. */
  private placeDrag(): void {
    const drag = this.drag;
    const els = drag ? this.draggedEls(drag) : [];
    if (!drag || els.length === 0) return;
    const dy = drag.lastY - drag.startY + (this.el.scrollTop - drag.startScroll);
    for (const el of els) el.setCssProps({ "--fn-lift": `${dy}px` });
    const children = Array.from(this.root.children) as HTMLElement[];
    const from = children.indexOf(els[0]);
    const to = from + els.length - 1;
    let target = children.length;
    for (let i = 0; i < children.length; i++) {
      // What moves, and what a folded heading hides, is no place to land.
      if ((i >= from && i <= to) || children[i].hasClass("is-folded-away")) continue;
      const rect = children[i].getBoundingClientRect();
      if (drag.lastY < rect.top + rect.height / 2) {
        target = i;
        break;
      }
    }
    // A line does not go over the title.
    const first = this.note.blocks[0];
    if (target === 0 && first?.type === "text" && first.kind === "title") target = 1;
    drag.target = target;
    const idle = target >= from && target <= to + 1;
    this.dropBar.toggleClass("is-shown", !idle);
    if (idle) return;
    const columnTop = this.column.getBoundingClientRect().top;
    const shown = children.filter((el) => !el.hasClass("is-folded-away") && !els.includes(el));
    const y =
      target < children.length
        ? children[target].getBoundingClientRect().top
        : shown[shown.length - 1].getBoundingClientRect().bottom;
    this.dropBar.setCssProps({ "--fn-drop": `${y - columnTop}px` });
  }

  private readonly onDragMove = (event: PointerEvent): void => {
    const drag = this.drag;
    if (!drag || event.pointerId !== drag.pointer) return;
    drag.lastY = event.clientY;
    const moved = Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY);
    if (!drag.lifted) {
      if (drag.touch) {
        if (moved > HOLD_SLOP_PX) this.endDrag(false);
        return;
      }
      if (moved < DRAG_SLOP_PX) return;
      this.lift();
    }
    event.preventDefault();
    this.placeDrag();
  };

  private readonly onDragEnd = (event: PointerEvent): void => {
    if (!this.drag || event.pointerId !== this.drag.pointer) return;
    this.endDrag(event.type === "pointerup");
  };

  private endDrag(drop: boolean): void {
    const drag = this.drag;
    if (!drag) return;
    this.drag = null;
    this.el.win.clearTimeout(drag.timer);
    this.el.win.cancelAnimationFrame(this.dragFrame);
    const doc = this.el.doc;
    doc.removeEventListener("pointermove", this.onDragMove);
    doc.removeEventListener("pointerup", this.onDragEnd);
    doc.removeEventListener("pointercancel", this.onDragEnd);
    for (const el of this.draggedEls(drag)) {
      el.removeClass("is-lifted");
      el.setCssProps({ "--fn-lift": "0px" });
    }
    this.el.removeClass("is-moving");
    this.dropBar.removeClass("is-shown");
    if (!drag.lifted) return;
    this.dragged = true;
    if (!drop || drag.target < 0) return;
    const from = indexOfBlock(this.note, drag.ids[0]);
    const to = indexOfBlock(this.note, drag.ids[drag.ids.length - 1]);
    // Lines came or went under the drag (a sync): nothing is moved by guess.
    if (from < 0 || to - from !== drag.ids.length - 1) return;
    this.apply(moveGroup(this.note, { from, to }, drag.target));
  }

  /** A lifted section holds the page still under the finger that moves it. */
  private readonly onRootTouchMove = (event: TouchEvent): void => {
    if (this.drag?.lifted && event.cancelable) event.preventDefault();
  };

  /** While the pen writes, a hand resting on the glass does not scroll the note. */
  private readonly onPalm = (event: TouchEvent): void => {
    if (this.penIsDown && !touchIsStylus(event) && event.cancelable) event.preventDefault();
  };

  // -------------------------------------------------------------- drawing mode

  isDrawing(): boolean {
    return this.drawing;
  }

  /**
   * Turn drawing mode on or off. Turning it on by hand, with no handwriting
   * in sight, opens an empty section where the caret was; `byPen` (the pen
   * touched a section) never does. Turning it off tidies up: sections left
   * empty go, and those the pen grew are trimmed to what they hold.
   */
  setDrawing(on: boolean, byPen = false): void {
    if (on === this.drawing) return;
    const range = this.lastSelection;
    this.drawing = on;
    this.el.toggleClass("is-drawing", on);
    this.root.setAttribute("contenteditable", on ? "false" : "true");
    this.pending = null;
    if (on) {
      this.selectIsland(null);
      this.root.win.getSelection()?.removeAllRanges();
      this.root.blur();
      if (!byPen && !this.inkInSight()) this.openSection(range);
    } else {
      this.clearPick();
      this.setActive(null);
      this.tidy();
    }
    this.grown.clear();
    this.queueState();
  }

  private inkInSight(): boolean {
    const pane = this.el.getBoundingClientRect();
    for (const view of this.views.values()) {
      if (!view.ink) continue;
      const rect = view.el.getBoundingClientRect();
      if (rect.bottom > pane.top + 24 && rect.top < pane.bottom - 24) return true;
    }
    return false;
  }

  /** The index a new section at the note's end goes to: before a last line left empty. */
  private endIndex(): number {
    const count = this.note.blocks.length;
    const last = this.note.blocks[count - 1];
    return count > 1 && last?.type === "text" && blockLength(last) === 0 ? count - 1 : count;
  }

  private openSection(range: NoteRange | null): void {
    const block: InkBlock = {
      type: "ink",
      id: this.newId(),
      height: INK_DEFAULT_HEIGHT,
      strokes: [],
    };
    const caretBlock = range ? this.note.blocks[range.end.block] : undefined;
    // Under the line the caret is on; an empty line gives its place to the section.
    let index = this.endIndex();
    if (range && caretBlock) {
      const empty = caretBlock.type === "text" && blockLength(caretBlock) === 0;
      index = empty && range.end.block > 0 ? range.end.block : range.end.block + 1;
    }
    this.apply(insertBlock(this.note, index, block), null, true);
    this.setActive(block.id);
    this.views.get(block.id)?.el.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }

  private tidy(): void {
    let changed = false;
    const blocks: NoteBlock[] = [];
    for (const block of this.note.blocks) {
      if (block.type !== "ink") {
        blocks.push(block);
        continue;
      }
      if (block.strokes.length === 0) {
        changed = true;
        continue;
      }
      const height =
        this.grown.has(block.id) && !this.manual.has(block.id)
          ? trimmedHeight(block)
          : block.height;
      if (height !== block.height) changed = true;
      blocks.push(height === block.height ? block : { ...block, height });
    }
    if (changed) this.apply({ blocks }, null, true);
  }

  /** The section a pen landing under the note writes on: the last one grown to reach it, or a new one. */
  private sectionUnder(clientY: number): InkSection | null {
    const scale = (this.root.clientWidth || INK_WIDTH) / INK_WIDTH;
    const index = this.endIndex();
    const before = this.note.blocks[index - 1];
    if (before?.type === "ink") {
      const view = this.views.get(before.id);
      if (!view?.ink) return null;
      const top = view.el.getBoundingClientRect().top;
      const height = clampInkHeight((clientY - top) / scale + INK_GROW_ROOM);
      if (height > before.height) {
        this.grown.add(before.id);
        this.apply(replaceBlock(this.note, index - 1, { ...before, height }), null, true);
      }
      return this.views.get(before.id)?.ink ?? null;
    }
    const anchor = this.root.children[index] ?? null;
    const top = anchor
      ? anchor.getBoundingClientRect().top
      : this.root.getBoundingClientRect().bottom;
    const block: InkBlock = {
      type: "ink",
      id: this.newId(),
      height: clampInkHeight(Math.max(INK_DEFAULT_HEIGHT, (clientY - top) / scale + INK_GROW_ROOM)),
      strokes: [],
    };
    this.grown.add(block.id);
    this.apply(insertBlock(this.note, index, block), null, true);
    return this.views.get(block.id)?.ink ?? null;
  }

  private readonly onTailTouch = (event: TouchEvent): void => {
    if ((touchIsStylus(event) || this.lastDownType === "pen") && event.cancelable) {
      event.preventDefault();
    }
  };

  /** The pen landing in the empty space under the note starts writing there. */
  private readonly onTailDown = (event: PointerEvent): void => {
    this.lastDownType = event.pointerType;
    if (event.pointerType === "mouse" && event.button !== 0) return;
    const pen = event.pointerType === "pen";
    const draws = this.drawing ? event.pointerType !== "touch" || this.host.fingerDraws() : pen;
    if (!draws) return;
    event.preventDefault();
    if (!this.drawing) this.setDrawing(true, true);
    if (this.host.pen().tool === "lasso") {
      // Nothing to pick under the note: a tap there lets go.
      this.clearPick();
      return;
    }
    this.sectionUnder(event.clientY)?.beginStroke(event);
  };

  /** A tap under the note puts the caret on its last line. */
  private readonly onTailClick = (): void => {
    if (this.lastDownType === "pen") return;
    if (this.drawing) {
      if (this.lastDownType === "touch" && !this.host.fingerDraws()) this.setDrawing(false);
      else return;
    }
    this.focusEnd();
  };

  /** Put the caret at the end of the note's last line. */
  focusEnd(): void {
    const last = this.note.blocks.length - 1;
    if (last < 0) return;
    this.selectIsland(null);
    this.caretTo({ block: last, offset: blockLength(this.note.blocks[last]) });
  }

  /** Put the caret in the title (a new note opens ready to type). */
  focusStart(): void {
    if (this.note.blocks[0]?.type === "text") this.caretTo({ block: 0, offset: 0 });
  }

  // -------------------------------------------------------------- maths and graphs

  /**
   * A line that ends in "=" shows its answer after it (a mark drawn by CSS
   * from `data-answer`, so the page's text stays the note's): the
   * notebook's calculation notes, on typed text.
   */
  private markAnswers(): void {
    this.answers = noteAnswers(this.note.blocks);
    this.offers = noteGraphs(this.note.blocks, this.answers);
    for (const view of this.views.values()) {
      if (view.block.type !== "text") continue;
      // A function line shows a graph mark after it; a tap puts its graph in under it.
      const offers = this.offers.has(view.block.id);
      if (offers && view.el.dataset.graph === undefined) view.el.dataset.graph = "";
      else if (!offers && view.el.dataset.graph !== undefined) delete view.el.dataset.graph;
      const shown = this.answers.get(view.block.id)?.shown;
      if (shown === undefined) {
        if (view.el.dataset.answer !== undefined) delete view.el.dataset.answer;
      } else if (view.el.dataset.answer !== shown) {
        view.el.dataset.answer = shown;
      }
    }
  }

  /** A tap on a line's answer types it in after the "=": one undo step. */
  private takeAnswer(event: MouseEvent): boolean {
    const node = event.target as Node | null;
    const line = node?.instanceOf(Element) ? node.closest(".finenotes-note-line") : null;
    if (!line?.instanceOf(HTMLElement)) return false;
    if (line.dataset.answer === undefined && line.dataset.graph === undefined) return false;
    const index = indexOfBlock(this.note, line.dataset.fnId ?? "");
    const block = this.note.blocks[index];
    const answer = block ? this.answers.get(block.id) : undefined;
    const offer = block ? this.offers.get(block.id) : undefined;
    if (!block || block.type !== "text" || (!answer && !offer)) return false;
    // The answer is drawn after the line's last character: a tap past it.
    const range = this.root.doc.createRange();
    range.selectNodeContents(line);
    const rects = range.getClientRects();
    const last = rects[rects.length - 1];
    if (!last || event.clientY < last.top || event.clientY > last.bottom) return false;
    const rtl = this.root.win.getComputedStyle(line).direction === "rtl";
    if (rtl ? event.clientX >= last.left : event.clientX <= last.right) return false;
    event.preventDefault();
    if (!answer && offer) {
      const stored = storedSpec(offer);
      if (!stored) return false;
      const graph: GraphBlock = { type: "graph", id: this.newId(), spec: stored };
      this.apply(withBlockAfter(this.note, index, graph));
      this.selectIsland(graph.id);
      return true;
    }
    if (!answer) return false;
    const text = blockText(block);
    const edit = insertText(
      this.note,
      { block: index, offset: text.length },
      answerSuffix(text, answer),
      0,
    );
    this.apply(edit.note, edit.caret);
    return true;
  }

  private createGraphView(block: GraphBlock): BlockView {
    this.graphs.get(block.id)?.destroy();
    const graph = new NoteGraph(block, { dark: () => this.host.dark() });
    this.graphs.set(block.id, graph);
    this.addIslandBar(graph.el, block.id);
    const edit = this.host.editGraph;
    if (edit) {
      const bar = graph.el.querySelector(".finenotes-note-island-bar");
      const button = createEl("button", {
        cls: "clickable-icon finenotes-note-island-button",
        attr: { "aria-label": this.host.text("editGraph"), type: "button" },
      });
      setIcon(button, "pencil");
      bar?.prepend(button);
      button.addEventListener("pointerdown", (event) => {
        event.preventDefault();
        event.stopPropagation();
      });
      button.addEventListener("pointerup", (event) => {
        event.preventDefault();
        event.stopPropagation();
        this.editGraph(block.id);
      });
    }
    return { el: graph.el, block };
  }

  /** Graphs no longer in the note let go of their canvas and their size watch. */
  private sweepGraphs(): void {
    for (const [id, graph] of this.graphs) {
      if (this.views.get(id)?.el === graph.el) continue;
      graph.destroy();
      this.graphs.delete(id);
    }
  }

  /** Open graph `id` in the calculator; what comes back replaces it, one undo step. */
  editGraph(id: string): void {
    const block = this.note.blocks.find((b) => b.id === id);
    if (!block || block.type !== "graph" || !this.host.editGraph) return;
    this.host.editGraph(structuredClone(block.spec), (spec) => {
      const index = indexOfBlock(this.note, id);
      const now = this.note.blocks[index];
      const stored = storedSpec(spec);
      if (index < 0 || now?.type !== "graph" || !stored) return;
      this.apply(replaceBlock(this.note, index, { ...now, spec: stored }));
    });
  }

  /** Put a graph in at the caret (or at the end, with none), selected. */
  insertGraph(spec: GraphSpecData): boolean {
    const stored = storedSpec(spec);
    if (!stored) return false;
    if (this.drawing) this.setDrawing(false);
    const block: GraphBlock = { type: "graph", id: this.newId(), spec: stored };
    this.insertBlocks([block]);
    this.selectIsland(block.id);
    return true;
  }

  /** Put text in at the caret as if it were pasted: lines become paragraphs. */
  insertText(text: string): void {
    if (this.drawing) this.setDrawing(false);
    const clean = text.replace(/\r\n?/g, "\n").replace(/\n+$/, "");
    if (clean) this.insertBlocks(decodeNote(clean, this.newId).blocks);
  }
  // -------------------------------------------------------------- recordings and moved files

  private drawAudioCard(el: HTMLElement, block: AudioBlock): void {
    const card = el.querySelector<HTMLElement>(".finenotes-note-audio-card");
    if (!card) return;
    card.empty();
    this.host.drawAudio?.(card, block);
  }

  /** Draw every recording's card again (a transcript arrived, a job's state changed). */
  refreshAudio(): void {
    for (const view of this.views.values()) {
      if (view.block.type === "audio") this.drawAudioCard(view.el, view.block);
    }
  }

  /** Put Markdown (an AI answer) in at the caret, read as the note reads its file; one undo step. */
  insertMarkdown(text: string): boolean {
    const blocks = decodeNote(text.trim(), this.newId).blocks;
    if (blocks.length === 0) return false;
    if (this.drawing) this.setDrawing(false);
    this.insertBlocks(blocks);
    return true;
  }

  /** Put a recording in at the caret (or at the end, with none); one undo step. */
  insertAudio(path: string, duration?: number): void {
    const block: AudioBlock = {
      type: "audio",
      id: this.newId(),
      path,
      ...(duration !== undefined && duration > 0 ? { duration } : {}),
    };
    if (this.drawing) this.setDrawing(false);
    this.insertBlocks([block]);
  }

  /**
   * Put `text` in as paragraphs right after the block `id` (a recording's
   * transcript under it); one undo step. False when there is no such block.
   */
  insertTextAfter(id: string, text: string): boolean {
    const index = indexOfBlock(this.note, id);
    if (index < 0) return false;
    const lines = text
      .split(/\n{2,}/)
      .map((line) => line.replace(/\s*\n\s*/g, " ").trim())
      .filter((line) => line !== "");
    if (lines.length === 0) return false;
    const added = lines.map((line) => textBlock(this.newId(), "body", [{ text: line, marks: 0 }]));
    const blocks = [
      ...this.note.blocks.slice(0, index + 1),
      ...added,
      ...this.note.blocks.slice(index + 1),
    ];
    const last = index + added.length;
    this.apply({ ...this.note, blocks }, { block: last, offset: blockLength(blocks[last]) });
    return true;
  }

  /**
   * Point pictures and recordings at where their files are now (`relink`
   * gives a new path, or `undefined` to keep one). Not an undo step: undo
   * must not point back at a file that moved, so the steps are relinked too.
   */
  relinkPaths(relink: (path: string) => string | undefined): boolean {
    const next = relinkNotePaths(this.note, relink);
    if (!next) return false;
    const follow = (snapshot: Snapshot): Snapshot => ({
      ...snapshot,
      note: relinkNotePaths(snapshot.note, relink) ?? snapshot.note,
    });
    this.undoStack = this.undoStack.map(follow);
    this.redoStack = this.redoStack.map(follow);
    this.note = next;
    this.render();
    this.host.changed();
    return true;
  }
}
