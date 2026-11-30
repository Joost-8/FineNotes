/**
 * The laser pointer's pill (FineNotes#25, #374): its mode note, its colour
 * (a row of swatches docked across the bar, else one button that opens the
 * picker) and its Hold switch.
 *
 * Which laser it sets: the default one (the pen menu's laser, `L`,
 * Present), kept in the settings through the host's callbacks, or a saved
 * laser in hand (`ToolbarState.laserPen`), changed in hand only, as a saved
 * pen's colour picked in the pen's pill changes the pen in hand and not the
 * saved one.
 */

import { setIcon } from "obsidian";
import { LASER_COLOR } from "../canvas/laser-trail";
import { t } from "../i18n/translate";
import { parseHexColor, sameColor } from "../model/colors";
import { type SavedLaser, laserHolds } from "../model/saved-laser";

/** The laser's colours in a docked bar: its own red first. */
export const LASER_COLORS: readonly string[] = [
  LASER_COLOR,
  "#ff9500",
  "#ffcc00",
  "#34c759",
  "#0a84ff",
  "#bf5af2",
];

/** What the pill needs of the tool bar it sits in. */
export interface LaserPillHost {
  /** The pill's element, emptied by the bar before it builds a tool's pill. */
  pill(): HTMLElement;
  /** The saved laser in hand, or `null` for the default laser. */
  inHand(): SavedLaser | null;
  /** Put a changed saved laser in hand (not saved). */
  setInHand(laser: SavedLaser): void;
  /** The default laser's colour and Hold, as the settings have them now. */
  defaultColor(): string | undefined;
  defaultHold(): boolean | undefined;
  /** The default laser's colour or Hold changed: the host keeps it. */
  onDefaultColor(color: string): void;
  onDefaultHold(on: boolean): void;
  /** Docked along the top or bottom: the colours are a row of the bar. */
  dockedAcross(): boolean;
  /** Whether the pill shows its one-line note (not docked, not upright). */
  showsNote(): boolean;
  toolNote(
    icon: string,
    text: string,
    reserveText?: string,
  ): { live: HTMLSpanElement; ghost: HTMLSpanElement | null } | null;
  colorRow(
    colors: readonly string[],
    current: string,
    pick: (color: string) => void,
    openPicker: (anchor: HTMLElement) => void,
  ): void;
  /** Open (or close) the colour picker for the laser on `anchor`. */
  togglePicker(anchor: HTMLElement, current: string, pick: (color: string) => void): void;
  /** Build the pill again and mark what is chosen. */
  rebuild(): void;
}

type NoteSpans = { live: HTMLSpanElement; ghost: HTMLSpanElement | null } | null;

export class LaserPill {
  /** Syncs the open pill's Hold switch and note when the shared setting changes. */
  private syncHoldUi: (() => void) | null = null;

  constructor(private readonly host: LaserPillHost) {}

  /** The laser's colour now: the one in hand, else the settings' (never the icon's, which stays grey). */
  color(): string {
    const inHand = this.host.inHand();
    if (inHand) return inHand.color;
    return parseHexColor(this.host.defaultColor() ?? "") ?? LASER_COLOR;
  }

  /** Whether the laser now holds its trail before fading. */
  hold(): boolean {
    const inHand = this.host.inHand();
    return inHand ? laserHolds(inHand) : (this.host.defaultHold() ?? true);
  }

  /** The pill was taken down (another tool's built). */
  forget(): void {
    this.syncHoldUi = null;
  }

  /** Keep an open pill's Hold switch in step when another pane changes the setting. */
  syncHold(): void {
    this.syncHoldUi?.();
  }

  /**
   * Build the pill: the mode note (reserving the longer mode's width so
   * switching Hold never resizes the pill), the colour, and Hold.
   */
  build(): void {
    const { host } = this;
    const hold = this.hold();
    const activeNote = t(hold ? "toolbar.laser.noteHold" : "toolbar.laser.note");
    const otherNote = t(hold ? "toolbar.laser.note" : "toolbar.laser.noteHold");
    const showNote = host.showsNote();
    const noteSpans = showNote ? host.toolNote("pointer", activeNote, otherNote) : null;
    if (showNote) host.pill().createDiv({ cls: "goodobsidian-sep" });
    const color = this.color();
    const pick = (picked: string): void => this.setColor(picked);
    if (host.dockedAcross()) {
      host.colorRow(LASER_COLORS, color, pick, (anchor) => host.togglePicker(anchor, color, pick));
      host.pill().createDiv({ cls: "goodobsidian-sep" });
      this.buildHold(noteSpans);
      return;
    }
    const button = host.pill().createEl("button", {
      cls: "goodobsidian-shape-color clickable-icon goodobsidian-laser-color",
    });
    button.createSpan({ cls: "goodobsidian-text-disc" }).setCssStyles({ background: color });
    setIcon(button.createSpan({ cls: "goodobsidian-text-caret" }), "chevron-down");
    button.setAttribute("aria-label", t("toolbar.laser.colourValue", { color }));
    button.setAttribute("title", t("toolbar.laser.colour"));
    button.addEventListener("click", () => host.togglePicker(button, color, pick));
    this.buildHold(noteSpans);
  }

  private buildHold(noteSpans: NoteSpans): void {
    const toggle = this.host.pill().createEl("button", { cls: "clickable-icon" });
    setIcon(toggle, "timer");
    const sync = (hold: boolean): void => {
      toggle.toggleClass("is-active", hold);
      toggle.setAttribute("aria-pressed", String(hold));
      if (noteSpans) {
        noteSpans.live.setText(t(hold ? "toolbar.laser.noteHold" : "toolbar.laser.note"));
        noteSpans.ghost?.setText(t(hold ? "toolbar.laser.note" : "toolbar.laser.noteHold"));
      }
    };
    this.syncHoldUi = () => sync(this.hold());
    this.syncHoldUi();
    toggle.setAttribute("aria-label", t("toolbar.laser.sustain"));
    toggle.setAttribute("title", t("toolbar.laser.sustain"));
    toggle.addEventListener("click", () => {
      const next = !this.hold();
      const inHand = this.host.inHand();
      if (inHand) this.host.setInHand({ ...inHand, hold: next });
      else this.host.onDefaultHold(next);
      sync(next);
    });
  }

  private setColor(color: string): void {
    const hex = parseHexColor(color);
    if (!hex || sameColor(hex, this.color())) return;
    const inHand = this.host.inHand();
    if (inHand) this.host.setInHand({ ...inHand, color: hex });
    else this.host.onDefaultColor(hex);
    this.host.rebuild();
  }
}
