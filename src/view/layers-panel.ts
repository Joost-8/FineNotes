/**
 * The Layers panel of a board (FineNotes#440), opened from the Layers
 * button or from ⋯ › Layers:
 *
 *   Layers                         [+]
 *   ┌ Answers                    (eye) ┐   a row per layer, the top one first
 *   │ Labels                     (eye) │   the active one filled with the accent
 *   │ Cell                (lock) (eye) │   a lock only while locked
 *   └──────────────────────────────────┘
 *
 * A tap on a row makes it the layer the tools write on; a tap on the active
 * row opens its menu (Rename, Lock or Unlock). Holding a row and letting go
 * shows a red Delete block in place of its eye (the Delete key does the same
 * from the keyboard); a tap on the block deletes the layer, which undo brings
 * back. Holding a row and dragging moves it in the stack, as the toolbar and
 * Home do. The eye hides or shows the layer on this device only.
 *
 * It looks and closes as the ⋯ panel does (a sheet on `<body>`, gone on any
 * press outside it or Escape), and only reports what was chosen.
 */

import { Menu, setIcon } from "obsidian";
import { t } from "../i18n/translate";
import type { Page } from "../model/document";
import { MAX_LAYERS, layersOf } from "../model/layers";
import { menuAnchor, menuPlace, menuRoom } from "./bar-dock-model";
import { DialogKeyboard } from "./dialog-keyboard";
import { onEnterKey } from "./enter-key";
import { docOf, shownDoc, winOf } from "./host-window";
import { layerLabel, rowPressEnd } from "./layer-actions";
import { menuDrop } from "./menu-drop";

export interface LayersPanelActions {
  /** The board, read afresh at every render. */
  page(): Page | null;
  active(): string;
  hidden(): ReadonlySet<string>;
  setActive(id: string): void;
  setHidden(id: string, hidden: boolean): void;
  add(): void;
  rename(id: string, name: string): void;
  lock(id: string, locked: boolean): void;
  remove(id: string): void;
  /** Move the layer at `from` to `to`, both counted from the bottom. */
  move(from: number, to: number): void;
}

const PANEL_WIDTH = 280;
/** How long a row is held before it lifts to be dragged (ms), as the toolbar's hold. */
const HOLD_MS = 350;
/** A press that moves this far (px) before the hold is a tap gone astray, not a drag. */
const HOLD_SLOP = 8;

export class LayersPanel {
  private readonly el: HTMLElement;
  private readonly list: HTMLElement;
  private readonly keyboard: DialogKeyboard;
  private readonly dispose: Array<() => void> = [];
  private closed = false;
  /** A row's menu or rename is open: a press in it does not close the panel. */
  private menu: Menu | null = null;
  /** The layer whose row shows its Delete block, after a hold. */
  private revealed: string | null = null;

  constructor(
    private readonly anchor: HTMLElement,
    private readonly actions: LayersPanelActions,
  ) {
    this.el = shownDoc().body.createDiv({ cls: "goodobsidian-more goodobsidian-layers" });
    this.el.dataset.ignoreSwipe = "true";
    this.el.setAttribute("role", "dialog");
    const body = this.el.createDiv({ cls: "goodobsidian-more-body" });
    const head = body.createDiv({ cls: "goodobsidian-more-title goodobsidian-layers-head" });
    head.createSpan({ text: t("toolbar.layers.button") });
    this.el.setAttribute("aria-label", t("toolbar.layers.button"));
    const add = head.createEl("button", {
      cls: "goodobsidian-layers-add clickable-icon",
      attr: { "aria-label": t("toolbar.layers.add") },
    });
    setIcon(add, "plus");
    add.addEventListener("click", () => {
      if (!add.disabled) this.actions.add();
    });
    this.list = body.createDiv({ cls: "goodobsidian-more-group goodobsidian-layers-list" });
    this.keyboard = new DialogKeyboard(body);
    this.render();
    this.place();
    this.installDismiss();
  }

  get isOpen(): boolean {
    return !this.closed;
  }

  get anchorEl(): HTMLElement {
    return this.anchor;
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.menu?.hide();
    this.keyboard.end();
    for (const d of this.dispose) d();
    this.el.remove();
  }

  /** Draw the rows again from the board as it is now. */
  render(): void {
    const page = this.actions.page();
    if (!page) return this.close();
    const layers = layersOf(page, t("toolbar.layers.layerN", { n: 1 }));
    const active = this.actions.active();
    const hidden = this.actions.hidden();
    const add = this.el.querySelector<HTMLButtonElement>(".goodobsidian-layers-add");
    if (add) {
      add.disabled = layers.length >= MAX_LAYERS;
      add.setAttribute(
        "aria-label",
        add.disabled ? t("toolbar.layers.full", { max: MAX_LAYERS }) : t("toolbar.layers.add"),
      );
    }
    this.list.empty();
    const deletable = layers.length > 1;
    if (!layers.some((layer) => layer.id === this.revealed)) this.revealed = null;
    // Top of the stack first, as Procreate and Goodnotes list them.
    [...layers].reverse().forEach((layer, row) => {
      const from = layers.length - 1 - row;
      const isActive = layer.id === active;
      const off = hidden.has(layer.id);
      const el = this.list.createDiv({
        cls: "goodobsidian-more-row goodobsidian-layer-row",
        attr: { role: "button", tabindex: "0", "aria-pressed": String(isActive) },
      });
      el.toggleClass("is-active", isActive);
      el.toggleClass("is-off", off);
      el.dataset.index = String(from);
      el.createSpan({ cls: "goodobsidian-more-label", text: layerLabel(page, layer) });
      if (layer.locked) {
        const lock = el.createSpan({ cls: "goodobsidian-layer-lock" });
        setIcon(lock, "lock");
      }
      const revealed = deletable && this.revealed === layer.id;
      if (revealed) this.deleteBlock(el, layer.id);
      else {
        const eye = el.createEl("button", {
          cls: "goodobsidian-layer-eye clickable-icon",
          attr: { "aria-label": off ? t("toolbar.layers.show") : t("toolbar.layers.hide") },
        });
        setIcon(eye, off ? "eye-off" : "eye");
        eye.addEventListener("pointerdown", (event) => event.stopPropagation());
        eye.addEventListener("click", (event) => {
          event.stopPropagation();
          this.actions.setHidden(layer.id, !off);
        });
      }
      this.bindRow(el, layer.id, from, { active: isActive, revealed, deletable });
    });
  }

  /** Show layer `id`'s Delete block in its row (null: none), focused for the keyboard. */
  revealDelete(id: string | null): void {
    this.revealed = id;
    this.render();
    if (id) this.list.querySelector<HTMLElement>(".goodobsidian-layer-delete")?.focus();
  }

  /** The red block that deletes layer `id`, where its eye was. */
  private deleteBlock(row: HTMLElement, id: string): void {
    const block = row.createEl("button", {
      cls: "goodobsidian-layer-delete clickable-icon mod-warning",
      attr: { "aria-label": t("toolbar.layers.delete") },
    });
    setIcon(block, "trash-2");
    block.addEventListener("pointerdown", (event) => event.stopPropagation());
    block.addEventListener("click", (event) => {
      event.stopPropagation();
      this.revealed = null;
      this.actions.remove(id);
    });
  }

  /**
   * Tap: make it active, or its menu when it is. Hold and let go: its Delete
   * block. Hold and drag: move it in the stack (`rowPressEnd`).
   */
  private bindRow(
    el: HTMLElement,
    id: string,
    from: number,
    row: { active: boolean; revealed: boolean; deletable: boolean },
  ): void {
    el.setCssStyles({ touchAction: "none" });
    let start: { x: number; y: number } | null = null;
    let timer = 0;
    let lifted = false;
    let dragged = false;
    const win = winOf(this.el);
    const stop = (): void => {
      win.clearTimeout(timer);
      start = null;
    };
    el.addEventListener("pointerdown", (event) => {
      if (event.button !== 0) return;
      start = { x: event.clientX, y: event.clientY };
      lifted = false;
      dragged = false;
      el.setPointerCapture(event.pointerId);
      timer = win.setTimeout(() => {
        lifted = true;
        el.addClass("is-lifted");
      }, HOLD_MS);
    });
    el.addEventListener("pointermove", (event) => {
      if (!start) return;
      const far = Math.hypot(event.clientX - start.x, event.clientY - start.y) > HOLD_SLOP;
      if (!lifted) {
        if (far) stop();
        return;
      }
      if (far) dragged = true;
      // The lifted row goes where the pen is among the others.
      const rows = Array.from(this.list.children) as HTMLElement[];
      const over = rows.find((row) => {
        const box = row.getBoundingClientRect();
        return row !== el && event.clientY >= box.top && event.clientY <= box.bottom;
      });
      if (!over) return;
      const below = rows.indexOf(over) > rows.indexOf(el);
      this.list.insertBefore(el, below ? over.nextSibling : over);
    });
    const end = (event: PointerEvent, cancelled: boolean): void => {
      const wasLifted = lifted;
      const pressed = start !== null;
      stop();
      lifted = false;
      el.removeClass("is-lifted");
      if (el.hasPointerCapture(event.pointerId)) el.releasePointerCapture(event.pointerId);
      if (cancelled || !pressed) return;
      const count = this.list.children.length;
      const to = count - 1 - Array.from(this.list.children).indexOf(el);
      const outcome = rowPressEnd({
        lifted: wasLifted,
        dragged,
        moved: to !== from,
        ...row,
      });
      if (outcome === "move") return this.actions.move(from, to);
      if (outcome === "drop") return this.render();
      if (outcome === "reveal") return this.revealDelete(id);
      if (outcome === "dismiss") return this.revealDelete(null);
      this.revealed = null;
      if (outcome === "menu") this.openRowMenu(el, id);
      else this.actions.setActive(id);
    };
    el.addEventListener("pointerup", (event) => end(event, false));
    el.addEventListener("pointercancel", (event) => end(event, true));
    el.addEventListener("keydown", (event) => {
      if ((event.key === "Delete" || event.key === "Backspace") && row.deletable) {
        event.preventDefault();
        this.revealDelete(id);
        return;
      }
      if (event.key !== "Enter" && event.key !== " ") return;
      event.preventDefault();
      if (row.active) this.openRowMenu(el, id);
      else this.actions.setActive(id);
    });
  }

  /** Rename, Lock or Unlock: the active row's menu. Delete is the row's hold. */
  private openRowMenu(row: HTMLElement, id: string): void {
    const page = this.actions.page();
    const layer = page ? layersOf(page).find((each) => each.id === id) : undefined;
    if (!page || !layer) return;
    const menu = new Menu();
    menu.addItem((item) =>
      item
        .setTitle(t("toolbar.layers.rename"))
        .setIcon("pencil")
        .onClick(() => this.renameRow(row, id, layer.name || layerLabel(page, layer))),
    );
    menu.addItem((item) =>
      item
        .setTitle(layer.locked ? t("toolbar.layers.unlock") : t("toolbar.layers.lock"))
        .setIcon(layer.locked ? "unlock" : "lock")
        .onClick(() => this.actions.lock(id, layer.locked !== true)),
    );
    menu.onHide(() => {
      if (this.menu === menu) this.menu = null;
    });
    this.menu = menu;
    const box = row.getBoundingClientRect();
    menu.showAtPosition({ x: box.left + 12, y: box.bottom + 4 }, docOf(this.el));
  }

  /** The row's name becomes a field; Return or leaving it keeps the name. */
  private renameRow(row: HTMLElement, id: string, name: string): void {
    const label = row.querySelector<HTMLElement>(".goodobsidian-more-label");
    if (!label) return;
    const field = createEl("input", {
      cls: "goodobsidian-layer-name",
      type: "text",
      value: name,
      attr: { enterkeyhint: "done", "aria-label": t("toolbar.layers.rename") },
    });
    label.replaceWith(field);
    let done = false;
    const commit = (): void => {
      if (done) return;
      done = true;
      const next = field.value.replace(/\s+/g, " ").trim();
      if (next && next !== name) this.actions.rename(id, next);
      else this.render();
    };
    field.addEventListener("pointerdown", (event) => event.stopPropagation());
    field.addEventListener("blur", commit);
    onEnterKey(field, commit);
    this.keyboard.watch(field, row);
    field.focus();
    field.select();
  }

  private place(): void {
    const win = winOf(this.el);
    const width = Math.min(PANEL_WIDTH, win.innerWidth - 16);
    const { side, box } = menuAnchor(this.anchor);
    const room = { width: win.innerWidth, height: win.innerHeight };
    if (side !== "down") {
      const maxHeight = Math.max(160, menuRoom(side, box, room, 6, 8));
      this.el.setCssStyles({ width: `${width}px`, maxHeight: `${maxHeight}px` });
      const size = { width, height: Math.min(this.el.offsetHeight, maxHeight) };
      const at = menuPlace(side, box, size, room, "end", 6, 8);
      this.el.setCssStyles({ left: `${at.left}px`, top: `${at.top}px` });
      return;
    }
    const r = this.anchor.getBoundingClientRect();
    const left = Math.max(8, Math.min(r.right - width, win.innerWidth - width - 8));
    const top = r.bottom + 6;
    this.el.setCssStyles({
      left: `${left}px`,
      top: `${top}px`,
      width: `${width}px`,
      maxHeight: `${Math.max(160, win.innerHeight - top - menuDrop(this.el) - 8)}px`,
    });
  }

  private installDismiss(): void {
    const doc = docOf(this.el);
    const win = winOf(this.el);
    const outside = (event: Event): void => {
      const target = event.target as Node | null;
      if (target && (this.el.contains(target) || this.anchor.contains(target))) return;
      // A press in the row's menu belongs to the panel.
      if (this.menu && (target as Element | null)?.closest?.(".menu")) return;
      this.close();
    };
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === "Escape" && !this.menu) this.close();
    };
    const onResize = (): void => {
      if (this.anchor.isConnected) this.place();
      else this.close();
    };
    doc.addEventListener("pointerdown", outside, true);
    doc.addEventListener("wheel", outside, { capture: true, passive: true });
    doc.addEventListener("keydown", onKey);
    win.addEventListener("resize", onResize);
    this.dispose.push(() => {
      doc.removeEventListener("pointerdown", outside, true);
      doc.removeEventListener("wheel", outside, true);
      doc.removeEventListener("keydown", onKey);
      win.removeEventListener("resize", onResize);
    });
  }
}
