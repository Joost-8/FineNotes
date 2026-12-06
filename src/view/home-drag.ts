/**
 * Dragging Home's notebooks and folders into folders, by our own hand.
 *
 * iPadOS lifts an HTML5 `draggable` with a snapshot it draws itself, on a
 * black backing no CSS reaches (Joost's screenshot, 2026-12-04), so Home
 * no longer uses one. A hold lifts a copy of the picture (the folder, or the
 * notebook's cover) that follows the finger; holding it still for
 * `hold-rest.ts`'s PICK_MS puts it back and picks the item instead
 * ({@link HomeDragHost.pick}). Input is {@link PressDrag}: a finger holds,
 * a mouse drags at once, the Pencil does either.
 */

import { swallowGhostClick } from "./ghost-click";
import { isElement } from "./host-window";
import { edgeScrollSpeed } from "./page-drag-model";
import { PressDrag } from "./press-drag";

export interface HomeDragHost {
  /** The unit `key` moves as (a notebook's own folder, when it has one). */
  unit(key: string): string;
  /** Whether `unit` may go into `folder`. */
  canMove(unit: string, folder: string): boolean;
  /** Move what `key` names into `folder`. */
  move(key: string, folder: string): void;
  /** Held still: pick it (Select items). */
  pick(key: string): void;
}

interface Drag {
  card: HTMLElement;
  key: string;
  unit: string;
  ghost: HTMLElement;
  grabX: number;
  grabY: number;
  over: HTMLElement | null;
  /** The edge scroll's animation frame. */
  frame: number;
}

/** What a card lifts: its picture, never the box around it or its name (a folder's art sits inside its cover box). */
const PICTURES = [".goodobsidian-library-folder-art", ".goodobsidian-library-cover"];
/** How big the lifted picture is against the card's. */
const LIFT_SCALE = 0.62;
/** What scrolls on Home. */
const SCROLLER = ".goodobsidian-library-body";

export class HomeDrag {
  private readonly input: PressDrag<HTMLElement>;
  private readonly targets = new WeakMap<HTMLElement, () => string>();
  private drag: Drag | null = null;
  /** The click a Pencil tap is turned into is being sent: it is a tap, not a drag's end. */
  private penClick = false;

  constructor(
    private readonly root: HTMLElement,
    private readonly host: HomeDragHost,
  ) {
    this.input = new PressDrag<HTMLElement>(root, {
      canDrag: () => true,
      itemAt: (target) => this.cardAt(target),
      begin: (card, x, y) => this.begin(card, x, y),
      moveTo: (x, y) => this.moveTo(x, y),
      end: (drop) => this.end(drop),
      onPenTap: (_card, target, event) => {
        // The Pencil's touchstart was cancelled, so no click comes: make it.
        // PressDrag swallows clicks for a moment after a Pencil tap (the
        // click Android may still send); this one is let through.
        this.penClick = true;
        target.dispatchEvent(
          new MouseEvent("click", {
            bubbles: true,
            cancelable: true,
            clientX: event.clientX,
            clientY: event.clientY,
            detail: 1,
          }),
        );
        this.penClick = false;
      },
      onRest: (card) => {
        const key = card.dataset.holdKey;
        if (key === undefined) return;
        host.pick(key);
        // The finger is still down: the click its lift makes is the hold's,
        // or it would pick the card straight out again.
        const up = (event: PointerEvent): void => {
          off();
          swallowGhostClick(root.doc, event);
        };
        const off = (): void => {
          root.doc.removeEventListener("pointerup", up, true);
          root.doc.removeEventListener("pointercancel", off, true);
        };
        root.doc.addEventListener("pointerup", up, true);
        root.doc.addEventListener("pointercancel", off, true);
      },
    });
    // The long press's menu (each card has its own): not while a card is
    // held or dragged, nor just after a hold picked. Capture, before the card's.
    root.addEventListener(
      "contextmenu",
      (event) => {
        if (!this.busy && !this.input.consumeClick()) return;
        event.preventDefault();
        event.stopPropagation();
      },
      { capture: true },
    );
    // A cover is an <img>, which a mouse (and iPadOS) would drag natively.
    root.addEventListener("dragstart", (event) => {
      if (this.cardAt(event.target)) event.preventDefault();
    });
  }

  /** A place a dragged item can be let go on: a folder card, a rail row, the Up arrow. */
  dropTarget(el: HTMLElement, folder: string | (() => string)): void {
    this.targets.set(el, typeof folder === "function" ? folder : () => folder);
  }

  /** True for the click a drag, or a hold that picked, ends with. */
  consumeClick(): boolean {
    return !this.penClick && this.input.consumeClick();
  }

  /**
   * A card is pressed or dragged: Home must not paint its cards again now,
   * or the card the touch began on leaves the page and the touch is lost
   * (ipad-input.md, 2026-11-27).
   */
  get busy(): boolean {
    return this.drag !== null || this.input.point !== null;
  }

  cancel(): void {
    this.input.cancel();
  }

  destroy(): void {
    this.input.destroy();
  }

  private cardAt(target: EventTarget | null): HTMLElement | null {
    if (!isElement(target) || target.closest("button, input, a")) return null;
    const card = target.closest<HTMLElement>("[data-hold-key]");
    return card && this.root.contains(card) ? card : null;
  }

  private begin(card: HTMLElement, x: number, y: number): void {
    const key = card.dataset.holdKey;
    if (key === undefined) return;
    const picture =
      PICTURES.map((s) => card.querySelector<HTMLElement>(s)).find((el) => el !== null) ?? card;
    const rect = picture.getBoundingClientRect();
    const ghost = liftedCopy(picture, rect);
    card.doc.body.appendChild(ghost);
    card.addClass("is-dragging");
    this.drag = {
      card,
      key,
      unit: this.host.unit(key),
      ghost,
      grabX: x - rect.left,
      grabY: y - rect.top,
      over: null,
      frame: 0,
    };
    card.win.navigator.vibrate?.(30);
    this.autoScroll();
  }

  private moveTo(x: number, y: number): void {
    const drag = this.drag;
    if (!drag) return;
    drag.ghost.setCssStyles({
      // Smaller than the card, around the finger, so the folder under it shows its ring.
      transform: `translate(${x - drag.grabX}px, ${y - drag.grabY}px) scale(${LIFT_SCALE}) rotate(-2deg)`,
      transformOrigin: `${drag.grabX}px ${drag.grabY}px`,
    });
    const over = this.targetAt(x, y, drag.unit);
    if (over === drag.over) return;
    drag.over?.removeClass("is-drop");
    over?.addClass("is-drop");
    drag.over = over;
  }

  /** The drop target under (`x`, `y`) that can take `unit`, if any. */
  private targetAt(x: number, y: number, unit: string): HTMLElement | null {
    // Not `instanceof HTMLElement`: Home may sit in a popout window.
    let el = this.root.doc.elementFromPoint(x, y) as HTMLElement | null;
    while (el && !this.targets.has(el)) el = el.parentElement;
    if (!el) return null;
    const folder = this.targets.get(el)?.();
    return folder !== undefined && this.host.canMove(unit, folder) ? el : null;
  }

  /** Scroll the list while the finger rests near its top or bottom edge. */
  private autoScroll(): void {
    const drag = this.drag;
    if (!drag) return;
    drag.frame = this.root.win.requestAnimationFrame(() => {
      if (this.drag !== drag) return;
      const press = this.input.point;
      const list = this.root.querySelector<HTMLElement>(SCROLLER);
      if (press && list) {
        const box = list.getBoundingClientRect();
        const within = press.x >= box.left && press.x <= box.right;
        const speed = within ? edgeScrollSpeed(press.y, box.top, box.bottom) : 0;
        if (speed !== 0) {
          const before = list.scrollTop;
          list.scrollTop += speed;
          if (list.scrollTop !== before) this.moveTo(press.x, press.y);
        }
      }
      this.autoScroll();
    });
  }

  private end(drop: boolean): void {
    const drag = this.drag;
    if (!drag) return;
    this.drag = null;
    this.root.win.cancelAnimationFrame(drag.frame);
    drag.ghost.remove();
    drag.card.removeClass("is-dragging");
    drag.over?.removeClass("is-drop");
    if (!drop || !drag.over) return;
    const folder = this.targets.get(drag.over)?.();
    if (folder !== undefined) this.host.move(drag.key, folder);
  }
}

/**
 * A copy of the picture that follows the finger. The folder's colour is a
 * custom property set on its cover, so the cover's inline style comes along;
 * canvases are copied by their pixels, which `cloneNode` leaves blank.
 */
function liftedCopy(picture: HTMLElement, rect: DOMRect): HTMLElement {
  const ghost = createDiv({ cls: "goodobsidian-library-ghost" });
  const colour = picture
    .closest<HTMLElement>(".goodobsidian-library-cover")
    ?.style.getPropertyValue("--gob-folder");
  if (colour) ghost.style.setProperty("--gob-folder", colour);
  ghost.setCssStyles({
    width: `${rect.width}px`,
    height: `${rect.height}px`,
    transform: `translate(${rect.left}px, ${rect.top}px)`,
  });
  const copy = picture.cloneNode(true) as HTMLElement;
  copy.removeClass("is-selected");
  const from = picture.querySelectorAll("canvas");
  copy.querySelectorAll("canvas").forEach((canvas, i) => {
    const source = from[i];
    if (!source || source.width === 0 || source.height === 0) return;
    canvas.width = source.width;
    canvas.height = source.height;
    canvas.getContext("2d")?.drawImage(source, 0, 0);
  });
  ghost.appendChild(copy);
  return ghost;
}
