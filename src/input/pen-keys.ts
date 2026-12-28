/**
 * A pen whose side buttons are keys (discussion #612). Xiaomi's pens pair as
 * a Bluetooth keyboard: one button sends Page Up, the other Page Down, down
 * while it is held, with Android's key repeats in between. No pointer event
 * carries them, so a notebook took them for a keyboard's and turned the page.
 *
 * A page cannot see which device sent a key, so nothing here guesses: only
 * with the user's setting on (`penPageKeys`, Android) are the two keys the
 * side button. Then a press let go again is its click (`stylus-click.ts`),
 * and a pen touching down or erasing in the air while one is held has the
 * button held (`pen-modifiers.ts`).
 *
 * Pure: no DOM, no Obsidian.
 */

import type { PressInput } from "./pen-modifiers";
import { CLICK_MAX_MS } from "./stylus-click";

/**
 * A held key not heard from for this long (ms) counts as let go: Android
 * repeats one after about half a second and then many times a second, so
 * silence is a key-up that went elsewhere. Otherwise the pen would erase on.
 */
export const KEY_SILENT_MS = 1500;

/** `buttons` bit of a pen's side button. */
const SIDE_BIT = 2;

/** The parts of a `KeyboardEvent` this module reads. */
export interface PenKeyReading {
  key: string;
  repeat: boolean;
  metaKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
}

/** Whether a key press can be such a pen's button: Page Up or Page Down, on its own. */
export function isPenKey(event: Omit<PenKeyReading, "repeat">): boolean {
  if (event.key !== "PageUp" && event.key !== "PageDown") return false;
  return !event.metaKey && !event.ctrlKey && !event.altKey && !event.shiftKey;
}

interface HeldKey {
  key: string;
  /** When it went down, and when it was last heard, ms. */
  t: number;
  heard: number;
  /** The pen used it for a press, or was already writing: letting go is no click. */
  spent: boolean;
}

/** One page's pen keys. */
export class PenKeys {
  private down: HeldKey | null = null;

  /** `key` went down or repeated at `t` (ms); `writing` while the pen is on the page. */
  press(key: string, repeat: boolean, t: number, writing: boolean): void {
    const down = this.down;
    if (down?.key === key && (repeat || this.held(t))) {
      down.heard = t;
      return;
    }
    // A repeat of a press this page never heard is held, but no click.
    this.down = { key, t, heard: t, spent: writing || repeat };
  }

  /** `key` was let go at `t`: whether that was a click of the button. */
  release(key: string, t: number): boolean {
    const down = this.down;
    if (!down || down.key !== key) return false;
    this.down = null;
    return !down.spent && t - down.t <= CLICK_MAX_MS;
  }

  /** A button is held at `t`. */
  held(t: number): boolean {
    return this.down !== null && t - this.down.heard <= KEY_SILENT_MS;
  }

  /** The pen came down on the page: a button held now is held for that. */
  touched(): void {
    if (this.down) this.down.spent = true;
  }

  /** The key-up cannot arrive any more (the window lost focus). */
  reset(): void {
    this.down = null;
  }

  /** A pen's press at `t`, with the side button in it while one of the keys is held. */
  onto<T extends PressInput>(press: T, t: number): T {
    if (press.pointerType !== "pen" || !this.held(t)) return press;
    return { ...press, buttons: press.buttons | SIDE_BIT };
  }
}
