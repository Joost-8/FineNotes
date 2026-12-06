/**
 * Views of one notebook open at once on this device (FineNotes#426): a split
 * pane, a second tab, a popout. Kept as page files (#274), they all write the
 * same files, the ones that end in this device's id, so each must know when
 * another one wrote: it reads the notebook again instead of taking those
 * files for its own writes, and it carries what it has not saved yet onto
 * them instead of writing over them.
 *
 * Each page folder has a count of the writes this device's views made to it.
 * A view remembers the count it has read up to; it is in step while the two
 * agree. Its own writes keep it in step, another view's do not.
 *
 * The views of one notebook also share one {@link DotClock}: two clocks of
 * one device would hand out the same ids.
 *
 * Pure: no DOM, no Obsidian.
 */

import { DotClock } from "./dot-ids";

export class SiblingWrites {
  private readonly counts = new Map<string, number>();
  private readonly clocks = new Map<string, DotClock>();

  /** How many writes this device's views have made to `folder`. */
  count(folder: string): number {
    return this.counts.get(folder) ?? 0;
  }

  /**
   * A view that has read up to `seen` writes to `folder` writes once more:
   * the count it has read up to afterwards. It stays in step only if it was.
   */
  wrote(folder: string, seen: number): number {
    const before = this.count(folder);
    this.counts.set(folder, before + 1);
    return seen === before ? before + 1 : seen;
  }

  /** The clock every view of the notebook in `folder` makes this device's ids with. */
  clock(folder: string, device: string): DotClock {
    const key = `${device}\n${folder}`;
    let clock = this.clocks.get(key);
    if (!clock) {
      clock = new DotClock(device);
      this.clocks.set(key, clock);
    }
    return clock;
  }
}

/** This app's views: every window of the vault shares one JavaScript world. */
export const siblingWrites = new SiblingWrites();
