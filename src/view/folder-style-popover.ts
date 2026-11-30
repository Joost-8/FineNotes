/**
 * Combined Style popover for Home folders: colour swatches (plus FineNotes'
 * custom colour mixer) and icon previews in one anchored sheet
 * (`goodobsidian-addpage goodobsidian-folder-style`).
 * Tapping any colour or icon applies the change live in place without closing
 * the popover or rebuilding the Library view. The header shows a live preview
 * when the source folder is covered.
 */

import { setIcon } from "obsidian";
import { t } from "../i18n/translate";
import { contrastMark, parseHexColor, sameColor } from "../model/colors";
import {
  DEFAULT_FOLDER_COLOR,
  DEFAULT_FOLDER_ICON,
  FOLDER_COLORS,
  FOLDER_ICONS,
} from "../model/library-style";
import { renderColorMixer } from "./color-picker";
import { docOf, winOf } from "./host-window";

export interface FolderStylePopoverOptions {
  /** Folder name shown in the popover header. */
  name: string;
  /** Current folder colour hex, or undefined for the default. */
  color?: string;
  /** Current folder Lucide icon id, or undefined for the default. */
  icon?: string;
  /** Folder card or rail row to sit beside so the folder stays visible while styling. */
  anchorEl?: HTMLElement | null;
  /** Fallback viewport coordinates (client px) when `anchorEl` is unavailable. */
  anchor: { x: number; y: number };
  /** Document to mount the popover into. */
  doc?: Document;
  /** Fired immediately whenever a colour or icon is tapped. */
  onChange(change: { color?: string; icon?: string }): void;
  /** Fired once when the popover closes. */
  onClose?: () => void;
}

const POPOVER_MARGIN = 8;
const POPOVER_GAP = 12;

export class FolderStylePopover {
  readonly el: HTMLElement;
  private currentColor: string;
  private currentIcon: string;
  private readonly colorButtons = new Map<string, HTMLButtonElement>();
  private readonly iconButtons = new Map<string, HTMLButtonElement>();
  private previewEl!: HTMLElement;
  private colorsEl!: HTMLElement;
  private mainEl!: HTMLElement;
  private mixerEl!: HTMLElement;
  private customButton: HTMLButtonElement | null = null;
  private customColor: string | null = null;
  private readonly dispose: Array<() => void> = [];
  private closed = false;

  constructor(private readonly opts: FolderStylePopoverOptions) {
    this.currentColor = parseHexColor(opts.color ?? "") ?? DEFAULT_FOLDER_COLOR;
    this.currentIcon = opts.icon ?? DEFAULT_FOLDER_ICON;
    const doc = opts.doc ?? activeDocument;
    this.el = doc.body.createDiv({
      cls: "goodobsidian-addpage goodobsidian-color-picker goodobsidian-folder-style",
      attr: { role: "dialog", "aria-label": `${opts.name}: ${t("notebooks.home.style")}` },
    });
    this.render();
    this.place();
    this.installDismiss();
  }

  get isOpen(): boolean {
    return !this.closed;
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    for (const d of this.dispose) d();
    this.dispose.length = 0;
    this.el.remove();
    this.opts.onClose?.();
  }

  private render(): void {
    const head = this.el.createDiv({ cls: "goodobsidian-folder-style-head" });
    this.previewEl = head.createSpan({
      cls: "goodobsidian-folder-style-preview is-hidden",
      attr: { "aria-hidden": "true" },
    });
    this.updatePreview();
    head.createDiv({ cls: "goodobsidian-addpage-title", text: this.opts.name });
    const closeBtn = head.createEl("button", {
      cls: "clickable-icon goodobsidian-folder-style-close",
      attr: { type: "button", "aria-label": t("common.close") },
    });
    setIcon(closeBtn, "x");
    closeBtn.addEventListener("click", () => this.close());

    this.mainEl = this.el.createDiv({ cls: "goodobsidian-folder-style-main" });

    this.mainEl.createDiv({
      cls: "goodobsidian-popover-label",
      text: t("surface.selectionBar.colour"),
    });
    this.colorsEl = this.mainEl.createDiv({ cls: "goodobsidian-folder-style-colors" });
    for (const option of FOLDER_COLORS) {
      this.addSwatch(option.color, t(option.name));
    }
    if (!FOLDER_COLORS.some((c) => sameColor(c.color, this.currentColor))) {
      this.ensureCustomSwatch(this.currentColor);
    }

    const foot = this.mainEl.createDiv({ cls: "goodobsidian-color-picker-foot" });
    const customToggle = foot.createEl("button", {
      cls: "goodobsidian-color-custom-toggle clickable-icon",
      text: t("toolbar.color.customLink"),
      attr: { type: "button" },
    });
    customToggle.addEventListener("click", () => this.openCustom(true));

    this.mainEl.createDiv({
      cls: "goodobsidian-popover-label",
      text: t("notebooks.home.icon"),
    });
    const icons = this.mainEl.createDiv({ cls: "goodobsidian-folder-style-icons" });
    for (const option of FOLDER_ICONS) {
      const label = t(option.name);
      const btn = icons.createEl("button", {
        cls: "clickable-icon goodobsidian-folder-style-icon",
        attr: {
          type: "button",
          "aria-label": label,
          title: label,
          "aria-pressed": String(option.id === this.currentIcon),
        },
      });
      btn.toggleClass("is-active", option.id === this.currentIcon);
      setIcon(btn, option.id === "folder" ? "ban" : option.id);
      btn.addEventListener("click", () => this.pickIcon(option.id));
      this.iconButtons.set(option.id, btn);
    }

    this.mixerEl = this.el.createDiv({ cls: "is-hidden" });
  }

  private addSwatch(color: string, label: string): HTMLButtonElement {
    const active = sameColor(color, this.currentColor);
    const btn = this.colorsEl.createEl("button", {
      cls: "goodobsidian-color-swatch clickable-icon",
      attr: {
        type: "button",
        "aria-label": label,
        title: label,
        "aria-pressed": String(active),
      },
    });
    const disc = btn.createSpan({ cls: "goodobsidian-color-disc" });
    // The disc *is* the folder colour: a value, not chrome (same as color-picker.ts).
    disc.setCssStyles({ background: color });
    btn.toggleClass("is-active", active);
    btn.addEventListener("click", () => this.pickColor(color));
    this.colorButtons.set(color.toLowerCase(), btn);
    return btn;
  }

  private ensureCustomSwatch(hex: string): void {
    const normalized = hex.toLowerCase();
    if (this.colorButtons.has(normalized)) return;
    if (this.customButton && this.customColor) {
      this.colorButtons.delete(this.customColor);
      this.customButton.remove();
      this.customButton = null;
    }
    this.customColor = normalized;
    this.customButton = this.addSwatch(normalized, normalized.toUpperCase());
  }

  private openCustom(open: boolean): void {
    this.el.toggleClass("is-custom", open);
    this.mainEl.toggleClass("is-hidden", open);
    this.mixerEl.toggleClass("is-hidden", !open);
    if (open) {
      this.mixerEl.empty();
      renderColorMixer(
        this.mixerEl,
        this.currentColor,
        (hex) => {
          this.pickColor(hex);
          this.openCustom(false);
        },
        undefined,
        () => this.openCustom(false),
      );
    }
    this.place();
  }

  private pickColor(color: string): void {
    const hex = parseHexColor(color);
    if (!hex || sameColor(hex, this.currentColor)) return;
    if (!FOLDER_COLORS.some((c) => sameColor(c.color, hex))) {
      this.ensureCustomSwatch(hex);
    }
    this.currentColor = hex;
    this.updatePreview();
    for (const [key, btn] of this.colorButtons) {
      const active = sameColor(key, hex);
      btn.toggleClass("is-active", active);
      btn.setAttribute("aria-pressed", String(active));
    }
    this.opts.onChange({ color: hex });
  }

  private pickIcon(icon: string): void {
    if (icon === this.currentIcon) return;
    const prev = this.iconButtons.get(this.currentIcon);
    prev?.removeClass("is-active");
    prev?.setAttribute("aria-pressed", "false");
    this.currentIcon = icon;
    this.updatePreview();
    const next = this.iconButtons.get(icon);
    next?.addClass("is-active");
    next?.setAttribute("aria-pressed", "true");
    this.opts.onChange({ icon });
  }

  private updatePreview(): void {
    this.previewEl.setCssStyles({
      backgroundColor: this.currentColor,
      color: contrastMark(this.currentColor),
    });
    this.previewEl.empty();
    if (this.currentIcon !== "folder") setIcon(this.previewEl, this.currentIcon);
  }

  private place(): void {
    const win = winOf(this.el);
    const width = this.el.offsetWidth || 264;
    const height = this.el.offsetHeight || 300;
    const maxLeft = Math.max(POPOVER_MARGIN, win.innerWidth - width - POPOVER_MARGIN);
    const maxTop = Math.max(POPOVER_MARGIN, win.innerHeight - height - POPOVER_MARGIN);

    const anchorEl = this.opts.anchorEl;
    const rect = anchorEl?.isConnected ? anchorEl.getBoundingClientRect() : null;
    if (rect && (rect.width > 0 || rect.height > 0)) {
      let left: number;
      let top: number;
      const rightX = rect.right + POPOVER_GAP;
      const leftX = rect.left - width - POPOVER_GAP;
      const belowY = rect.bottom + POPOVER_MARGIN;
      const aboveY = rect.top - height - POPOVER_MARGIN;

      if (rightX + width <= win.innerWidth - POPOVER_MARGIN) {
        left = rightX;
        top = Math.max(POPOVER_MARGIN, Math.min(rect.top, maxTop));
      } else if (leftX >= POPOVER_MARGIN) {
        left = leftX;
        top = Math.max(POPOVER_MARGIN, Math.min(rect.top, maxTop));
      } else if (belowY + height <= win.innerHeight - POPOVER_MARGIN) {
        left = Math.max(POPOVER_MARGIN, Math.min(rect.left + rect.width / 2 - width / 2, maxLeft));
        top = belowY;
      } else if (aboveY >= POPOVER_MARGIN) {
        left = Math.max(POPOVER_MARGIN, Math.min(rect.left + rect.width / 2 - width / 2, maxLeft));
        top = aboveY;
      } else {
        const spaceRight = win.innerWidth - rect.right;
        const spaceLeft = rect.left;
        left = spaceRight >= spaceLeft ? maxLeft : POPOVER_MARGIN;
        top = Math.max(POPOVER_MARGIN, Math.min(rect.top, maxTop));
      }
      const overlaps =
        left < rect.right &&
        left + width > rect.left &&
        top < rect.bottom &&
        top + height > rect.top;
      this.previewEl.toggleClass("is-hidden", !overlaps);
      this.el.setCssStyles({ left: `${Math.round(left)}px`, top: `${Math.round(top)}px` });
      return;
    }

    this.previewEl.removeClass("is-hidden");
    const left = Math.max(POPOVER_MARGIN, Math.min(this.opts.anchor.x - width / 2, maxLeft));
    const below = this.opts.anchor.y + POPOVER_MARGIN;
    const top =
      below + height <= win.innerHeight - POPOVER_MARGIN
        ? Math.max(POPOVER_MARGIN, below)
        : Math.max(POPOVER_MARGIN, Math.min(this.opts.anchor.y - height - POPOVER_MARGIN, maxTop));
    this.el.setCssStyles({ left: `${Math.round(left)}px`, top: `${Math.round(top)}px` });
  }

  private installDismiss(): void {
    const doc = docOf(this.el);
    const win = winOf(this.el);
    const outside = (event: Event): void => {
      const target = event.target as Node | null;
      if (target && this.el.contains(target)) return;
      this.close();
    };
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === "Escape") {
        event.preventDefault();
        this.close();
      }
    };
    const onResize = (): void => this.place();
    // Defer outside-click listener one tick so the menu click that opened this popover does not close it.
    const timer = win.setTimeout(() => {
      if (this.closed) return;
      doc.addEventListener("pointerdown", outside, true);
      doc.addEventListener("keydown", onKey);
      win.addEventListener("resize", onResize);
      this.dispose.push(() => {
        doc.removeEventListener("pointerdown", outside, true);
        doc.removeEventListener("keydown", onKey);
        win.removeEventListener("resize", onResize);
      });
    }, 0);
    this.dispose.push(() => win.clearTimeout(timer));
  }
}
