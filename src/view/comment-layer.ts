/**
 * The comments on a page: a marker at the point of each, and the card a tap
 * on one opens beside it. The page behind is not dimmed: it still scrolls,
 * zooms and takes the pen.
 *
 * - A marker shows who wrote it (a speech bubble, the AI's with a spark);
 *   done, it is a small grey tick. Buttons in the paper, so they scroll with
 *   it; `onTap` takes finger, Pencil and mouse alike and keeps the pen from
 *   writing under one.
 * - The card says what the comment says, with Done, a pencil and a bin. The
 *   pencil makes the words a field where they stand; a new comment is typed
 *   in the same card. While the page moves the card keeps its side and goes
 *   along; at rest it settles on a side that is clear (`model/comment-card.ts`).
 * - A tap elsewhere on the page, another marker, writing, or leaving the
 *   notebook closes it, and what was typed is kept. Only its cross throws
 *   words away. A file read again under it leaves the words in the card.
 */

import { Notice, setIcon } from "obsidian";
import type { PageBox } from "../canvas/page-layout";
import { t } from "../i18n/translate";
import {
  AddComment,
  MAX_COMMENT_LENGTH,
  RemoveComment,
  SetCommentResolved,
  SetCommentText,
  nextCommentId,
} from "../model/comments";
import {
  type CardAround,
  type CardSide,
  followCard,
  inkAbout,
  placeCard,
} from "../model/comment-card";
import type { Command } from "../model/commands";
import { type Bounds, type InkDocument, type PageComment, pageById } from "../model/document";
import { DialogKeyboard } from "./dialog-keyboard";
import { docOf, onWindowMoved, winOf } from "./host-window";
import { keyboardHeight } from "./keyboard";
import { onTap } from "./selection-bar";

/** A marker's side, px. */
const MARKER = 30;
/** The page rests when it has not moved for this long, ms. */
const REST_MS = 160;
/** A touch that moves further, px, or lasts longer, ms, is no tap. */
const TAP_PX = 10;
const TAP_MS = 500;
/** How long "Comment deleted" offers Undo, ms. */
const DELETED_MS = 6000;
/** How long after the field takes focus the card watches for the keyboard, ms. */
const KEYBOARD_MS = 1200;

export interface CommentLayerHost {
  /** The view's own frame: the card stands in it. */
  surfaceEl: HTMLElement;
  /** Where the page is pressed. */
  scrollEl: HTMLElement;
  /** What moves with the pages: the markers stand in it. */
  paperEl: HTMLElement;
  doc(): InkDocument;
  /** Whether nothing may be changed now; not `quiet`, it says why. */
  locked(quiet: boolean): boolean;
  /** Make an edit of page `pageId` one undo step, and save it. */
  edit(pageId: string, command: Command): void;
  /** Whether `command` is still the last step, so that Undo takes it back. */
  isLatest(command: Command): boolean;
  undo(): void;
  /** Whether a tap on a marker opens its card (a notebook's own view). */
  opens(): boolean;
}

interface OpenCard {
  pageId: string;
  /** The comment shown; null for a new one. */
  comment: PageComment | null;
  at: { x: number; y: number };
  ink: Bounds | null;
  side: CardSide | null;
  editing: boolean;
  el: HTMLElement;
  field: HTMLTextAreaElement;
  buttons: HTMLElement;
  keyboard: DialogKeyboard;
}

type SyncArgs = [
  boxes: readonly PageBox[],
  pageAt: (index: number) => { id: string; comments?: PageComment[] } | null,
  scale: number,
];

export class CommentLayer {
  private readonly markersEl: HTMLElement;
  private readonly markers: HTMLButtonElement[] = [];
  /** What each marker in the pool stands for now; `comment` null: one being typed. */
  private targets: Array<{ pageId: string; comment: PageComment | null }> = [];
  private last: SyncArgs | null = null;
  private card: OpenCard | null = null;
  private restTimer = 0;
  private keyboardTimer = 0;
  private touch: { id: number; x: number; y: number; at: number } | null = null;
  private deleted: { el: HTMLElement; command: Command; timer: number } | null = null;
  private readonly dispose: Array<() => void> = [];

  constructor(private readonly host: CommentLayerHost) {
    this.markersEl = host.paperEl.createDiv({ cls: "goodobsidian-comment-markers is-hidden" });
    this.watchPage();
  }

  // --- Markers ----------------------------------------------------------------

  /** A marker on every comment of `boxes`' pages (layout px × `scale` = CSS px). */
  sync(...args: SyncArgs): void {
    this.last = args;
    const [boxes, pageAt, scale] = args;
    this.followEdits();
    if (this.deleted && !this.host.isLatest(this.deleted.command)) this.hideDeleted();
    const { card } = this;
    this.targets = [];
    for (const box of boxes) {
      const page = pageAt(box.index);
      if (!page) continue;
      for (const comment of page.comments ?? []) {
        this.mark(page.id, comment, comment, box, scale);
      }
      // A new comment has its marker while its words are typed.
      if (card && !card.comment && card.pageId === page.id) {
        this.mark(page.id, null, card.at, box, scale);
      }
    }
    const used = this.targets.length;
    for (const marker of this.markers.slice(used)) marker.addClass("is-hidden");
    this.markersEl.toggleClass("is-hidden", used === 0);
    this.moved();
  }

  private mark(
    pageId: string,
    comment: PageComment | null,
    at: { x: number; y: number },
    box: PageBox,
    scale: number,
  ): void {
    const i = this.targets.length;
    this.targets.push({ pageId, comment });
    let marker = this.markers[i];
    if (!marker) {
      marker = this.markersEl.createEl("button", {
        cls: "goodobsidian-comment-marker clickable-icon",
      });
      // The pool slot, not the comment: what it stands for is read at tap time.
      onTap(marker, () => this.tapped(i));
      this.markers.push(marker);
    }
    const done = comment?.resolved === true;
    const icon = done ? "check" : comment?.author === "ai" ? "sparkles" : "message-square";
    if (marker.dataset.icon !== icon) {
      marker.dataset.icon = icon;
      setIcon(marker, icon);
    }
    marker.removeClass("is-hidden");
    marker.toggleClass("is-ai", comment?.author === "ai");
    marker.toggleClass("is-resolved", done);
    marker.setAttribute("aria-label", t("surface.comment.marker", { text: comment?.text ?? "" }));
    marker.setCssStyles({
      left: `${(box.x + at.x) * scale}px`,
      top: `${(box.y + at.y) * scale}px`,
    });
  }

  /** A marker was tapped: its card opens, or closes when it is the one open. */
  private tapped(slot: number): void {
    const target = this.targets[slot];
    if (!target?.comment || !this.host.opens()) return;
    const { pageId, comment } = target;
    const same = this.card?.comment === comment;
    this.close();
    if (!same && !this.card) this.open(pageId, comment, comment);
  }

  // --- The card -----------------------------------------------------------------

  /** A new comment at `at` (page px) of page `pageId`: its marker shows at once, and its card. */
  add(pageId: string, at: { x: number; y: number }): void {
    const page = pageById(this.host.doc(), pageId);
    if (!page || this.host.locked(false)) return;
    this.close();
    if (this.card) return;
    const { width, height } = page.geometry;
    const x = Math.min(Math.max(0, at.x), width);
    const y = Math.min(Math.max(0, at.y), height);
    this.open(pageId, null, { x, y });
  }

  private open(pageId: string, comment: PageComment | null, at: { x: number; y: number }): void {
    this.hideDeleted();
    const el = this.host.surfaceEl.createDiv({ cls: "goodobsidian-comment-card" });
    el.setAttribute("role", "dialog");
    el.setAttribute(
      "aria-label",
      comment?.author === "ai" ? t("view.comment.fromAi") : t("view.comment.title"),
    );
    el.dataset.ignoreSwipe = "true";
    // One field for reading and typing: the pencil moves nothing.
    const field = el.createEl("textarea", {
      cls: "goodobsidian-comment-words",
      attr: {
        rows: "1",
        "aria-label": t("view.comment.title"),
        placeholder: t("view.comment.placeholder"),
        maxlength: String(MAX_COMMENT_LENGTH),
      },
    });
    field.value = comment?.text ?? "";
    const buttons = el.createDiv({ cls: "goodobsidian-comment-buttons" });
    const keyboard = new DialogKeyboard(el, { pad: true });
    keyboard.watch(field, field);
    const ink = inkAbout(pageById(this.host.doc(), pageId)?.strokes ?? [], at.x, at.y);
    this.card = {
      pageId,
      comment,
      at: { x: at.x, y: at.y },
      ink,
      side: null,
      editing: comment === null,
      el,
      field,
      buttons,
      keyboard,
    };
    field.addEventListener("input", () => {
      this.syncSave();
      this.settle();
    });
    field.addEventListener("focus", () => this.watchKeyboard());
    el.addEventListener("keydown", (event) => {
      event.stopPropagation();
      if (event.isComposing) return;
      if (event.key === "Escape") {
        event.preventDefault();
        this.close();
      } else if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
        event.preventDefault();
        this.close();
      }
    });
    const stop = (event: Event): void => event.stopPropagation();
    for (const type of ["pointerdown", "pointermove", "pointerup", "wheel", "contextmenu"]) {
      el.addEventListener(type, stop);
    }
    for (const type of ["touchstart", "touchmove"]) {
      el.addEventListener(type, stop, { passive: true });
    }
    this.render();
    // The marker of a new comment, and then the card beside it.
    if (this.last) this.sync(...this.last);
    this.settle();
  }

  /** The buttons and the field, for reading or for typing. */
  private render(): void {
    const { card } = this;
    if (!card) return;
    const { comment, editing, field, buttons, el } = card;
    const locked = this.host.locked(true);
    field.readOnly = !editing;
    el.toggleClass("is-editing", editing);
    el.toggleClass("is-new", comment === null);
    el.toggleClass("is-resolved", comment?.resolved === true);
    buttons.empty();
    buttons.toggleClass("is-hidden", locked && !editing);
    if (editing) {
      this.button("check", comment ? t("common.save") : t("view.comment.add"), "is-main", () =>
        this.close(),
      );
      this.button("x", t("common.cancel"), "", () => this.cancel());
      this.syncSave();
      // At once, while the press still counts as the user's: else the iPad shows no keyboard.
      field.focus({ preventScroll: true });
    } else {
      const done = comment?.resolved === true;
      this.button(
        done ? "rotate-ccw" : "check",
        done ? t("view.comment.reopen") : t("common.done"),
        "is-main",
        () => this.resolve(!done),
      );
      this.button("pencil", t("view.comment.edit"), "", () => this.startEditing());
      this.button("trash-2", t("common.delete"), "", () => this.remove());
    }
  }

  private button(icon: string, label: string, cls: string, run: () => void): void {
    const { card } = this;
    if (!card) return;
    const button = card.buttons.createEl("button", {
      cls: `goodobsidian-comment-button clickable-icon ${cls}`.trim(),
      attr: { "aria-label": label },
    });
    setIcon(button.createSpan({ cls: "goodobsidian-comment-icon" }), icon);
    if (cls === "is-main") button.createSpan({ text: label });
    onTap(button, run);
  }

  /** Nothing typed, nothing to save. */
  private syncSave(): void {
    const { card } = this;
    const save = card?.buttons.querySelector<HTMLButtonElement>("button.is-main");
    if (card?.editing && save) save.disabled = !card.field.value.trim();
  }

  private startEditing(): void {
    const { card } = this;
    if (!card || this.host.locked(false)) return;
    card.editing = true;
    // Focused already, read-only: the iPad brings its keyboard for a new focus only.
    card.field.blur();
    this.render();
    card.field.setSelectionRange(card.field.value.length, card.field.value.length);
    this.settle();
  }

  /** The cross: a new comment goes, an old one reads as it did. */
  private cancel(): void {
    const { card } = this;
    if (!card?.comment) return this.drop();
    card.field.value = card.comment.text;
    card.editing = false;
    card.field.blur();
    this.render();
    this.settle();
  }

  private resolve(resolved: boolean): void {
    const { card } = this;
    if (!card?.comment || this.host.locked(false)) return;
    const { pageId, comment } = card;
    this.drop();
    this.host.edit(pageId, new SetCommentResolved(pageId, comment, resolved));
  }

  private remove(): void {
    const { card } = this;
    if (!card?.comment || this.host.locked(false)) return;
    const { pageId, comment } = card;
    this.drop();
    const command = new RemoveComment(pageId, comment);
    this.host.edit(pageId, command);
    this.showDeleted(command);
  }

  /**
   * The card closes, and words typed in it are kept. Emptied, an old comment
   * stays as it was and a new one is not pinned. When nothing can be written
   * now the card stays, with its words.
   */
  close(): void {
    // The file may have been read again while nothing was laid out.
    this.followEdits();
    const { card } = this;
    if (!card) return;
    const text = card.field.value.trim();
    const { pageId, comment, at } = card;
    if (!card.editing || !text || text === comment?.text) return this.drop();
    if (this.host.locked(false)) return;
    this.drop();
    const doc = this.host.doc();
    this.host.edit(
      pageId,
      comment
        ? new SetCommentText(pageId, comment, text)
        : new AddComment(pageId, {
            id: nextCommentId(doc),
            ...at,
            text: text.slice(0, MAX_COMMENT_LENGTH),
            author: "you",
            created: Date.now(),
          }),
    );
  }

  /**
   * The notebook is left: words typed are kept, and the card goes whatever
   * happens. Where nothing can be written now, the words stay on the screen.
   */
  leave(): void {
    this.close();
    const text = this.card?.field.value.trim();
    if (text) new Notice(t("surface.comment.notSaved", { text }), 0);
    this.drop();
    this.hideDeleted();
  }

  /** Take the card away, keeping nothing. */
  private drop(): void {
    const { card } = this;
    if (!card) return;
    this.card = null;
    const win = winOf(card.el);
    win.clearTimeout(this.restTimer);
    win.clearInterval(this.keyboardTimer);
    card.field.blur();
    card.keyboard.end();
    card.el.remove();
    // A new comment's marker goes with it.
    if (!card.comment && this.last) this.sync(...this.last);
  }

  /**
   * An undo, the AI, another device or a file read again changed the pages:
   * the card shows its comment as it is now, or goes with it. Words being
   * typed stay, as a new comment when theirs is gone.
   */
  private followEdits(): void {
    const { card } = this;
    if (!card) return;
    const doc = this.host.doc();
    const typed = card.editing && card.field.value.trim() !== "";
    const page = pageById(doc, card.pageId);
    const comments = page?.comments ?? [];
    const was = card.comment;
    const now = was && (comments.includes(was) ? was : comments.find((c) => c.id === was.id));
    if (page && (was === null || now)) {
      if (!now) return;
      card.comment = now;
      card.at = { x: now.x, y: now.y };
      if (!card.editing && card.field.value !== now.text) card.field.value = now.text;
      if (card.el.hasClass("is-resolved") !== (now.resolved === true)) this.render();
      return;
    }
    const home = page ?? doc.pages[0];
    if (!typed || !home) return this.drop();
    card.comment = null;
    card.pageId = home.id;
    this.render();
  }

  // --- Where it stands ------------------------------------------------------------

  private around(): CardAround | null {
    const { card, last } = this;
    if (!card || !last) return null;
    const [boxes, pageAt, scale] = last;
    const box = boxes.find((b) => pageAt(b.index)?.id === card.pageId);
    if (!box) return null;
    const { surfaceEl, paperEl } = this.host;
    const view = surfaceEl.getBoundingClientRect();
    const paper = paperEl.getBoundingClientRect();
    const x = (px: number): number => paper.left - view.left + (box.x + px) * scale;
    const y = (py: number): number => paper.top - view.top + (box.y + py) * scale;
    const { at, ink } = card;
    const keyboard = keyboardHeight();
    const foot = keyboard > 0 ? winOf(surfaceEl).innerHeight - keyboard : view.bottom;
    return {
      marker: { minX: x(at.x), minY: y(at.y) - MARKER, maxX: x(at.x) + MARKER, maxY: y(at.y) },
      ink: ink && {
        minX: x(ink.minX),
        minY: y(ink.minY),
        maxX: x(ink.maxX),
        maxY: y(ink.maxY),
      },
      room: { minX: 0, minY: 0, maxX: view.width, maxY: Math.min(view.height, foot - view.top) },
    };
  }

  /** The page moved under the card: it goes along, on its side. */
  moved(): void {
    const { card } = this;
    if (!card?.side) return;
    const around = this.around();
    card.el.toggleClass("is-hidden", !around);
    if (!around) return;
    const size = { w: card.el.offsetWidth, h: card.el.offsetHeight };
    this.stand(card, followCard(size, around, card.side, card.editing), false);
    const win = winOf(card.el);
    win.clearTimeout(this.restTimer);
    this.restTimer = win.setTimeout(() => this.settle(), REST_MS);
  }

  /** The page rests, the keyboard came or went, or the words grew: it goes where it stands best. */
  private settle(): void {
    const { card } = this;
    const around = card && this.around();
    if (!card || !around) return;
    // As tall as its words; the stylesheet has the least and the most.
    card.field.setCssStyles({ height: "auto" });
    card.field.setCssStyles({ height: `${card.field.scrollHeight}px` });
    const size = { w: card.el.offsetWidth, h: card.el.offsetHeight };
    const spot = placeCard(size, around, card.side, card.editing);
    // Words that grow a line do not glide; a change of side does.
    const glide = card.side !== null && card.side !== spot.side;
    card.side = spot.side;
    this.stand(card, spot, glide);
  }

  private stand(card: OpenCard, at: { x: number; y: number }, glide: boolean): void {
    card.el.toggleClass("is-gliding", glide);
    card.el.setCssStyles({ translate: `${Math.round(at.x)}px ${Math.round(at.y)}px` });
  }

  /** The keyboard slides in after the focus: keep the card above it. */
  private watchKeyboard(): void {
    const { card } = this;
    if (!card) return;
    const win = winOf(card.el);
    win.clearInterval(this.keyboardTimer);
    const until = Date.now() + KEYBOARD_MS;
    let height = keyboardHeight();
    this.keyboardTimer = win.setInterval(() => {
      if (Date.now() > until) win.clearInterval(this.keyboardTimer);
      if (keyboardHeight() === height) return;
      height = keyboardHeight();
      this.settle();
    }, 50);
  }

  // --- A press elsewhere -------------------------------------------------------------

  /**
   * Watches the page's presses without taking them: the page does with each
   * what it always does. The pen and the mouse close the card as they land,
   * so its words are a step of their own before the ink; a finger, which may
   * be scrolling, when it proves a tap.
   */
  private watchPage(): void {
    const { scrollEl, surfaceEl } = this.host;
    const down = (event: PointerEvent): void => {
      this.touch = null;
      if (!this.card || this.onMarker(event)) return;
      if (event.pointerType !== "touch") return this.close();
      if (!event.isPrimary) return;
      const { pointerId: id, clientX: x, clientY: y } = event;
      this.touch = { id, x, y, at: event.timeStamp };
    };
    const up = (event: PointerEvent): void => {
      const { touch } = this;
      if (touch?.id !== event.pointerId) return;
      this.touch = null;
      const still = Math.hypot(event.clientX - touch.x, event.clientY - touch.y) <= TAP_PX;
      if (still && event.timeStamp - touch.at <= TAP_MS) this.close();
    };
    // The app goes to the background: words being typed are in the notebook before it is saved.
    const hidden = (): void => {
      if (this.card?.editing && docOf(surfaceEl).visibilityState === "hidden") this.close();
    };
    // The document of the window the notebook is in, which may change.
    let doc = docOf(surfaceEl);
    const listen = (): void => {
      doc.removeEventListener("visibilitychange", hidden, true);
      doc = docOf(surfaceEl);
      doc.addEventListener("visibilitychange", hidden, true);
    };
    scrollEl.addEventListener("pointerdown", down, true);
    scrollEl.addEventListener("pointerup", up, true);
    listen();
    this.dispose.push(onWindowMoved(surfaceEl, listen));
    this.dispose.push(() => {
      scrollEl.removeEventListener("pointerdown", down, true);
      scrollEl.removeEventListener("pointerup", up, true);
      doc.removeEventListener("visibilitychange", hidden, true);
    });
  }

  private onMarker(event: Event): boolean {
    return this.markersEl.contains(event.target as Node | null);
  }

  // --- "Comment deleted" --------------------------------------------------------------

  private showDeleted(command: Command): void {
    this.hideDeleted();
    const el = this.host.surfaceEl.createDiv({ cls: "goodobsidian-offpage" });
    el.setAttribute("role", "status");
    el.createSpan({ cls: "goodobsidian-offpage-label", text: t("surface.comment.deleted") });
    const undo = el.createEl("button", {
      cls: "goodobsidian-offpage-undo clickable-icon",
      text: t("common.undo"),
    });
    onTap(undo, () => {
      const last = this.host.isLatest(command);
      this.hideDeleted();
      if (last) this.host.undo();
    });
    const timer = winOf(el).setTimeout(() => this.hideDeleted(), DELETED_MS);
    this.deleted = { el, command, timer };
  }

  private hideDeleted(): void {
    const { deleted } = this;
    if (!deleted) return;
    this.deleted = null;
    winOf(deleted.el).clearTimeout(deleted.timer);
    deleted.el.remove();
  }

  destroy(): void {
    this.leave();
    for (const d of this.dispose.splice(0)) d();
  }
}
