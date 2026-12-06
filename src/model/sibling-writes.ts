/**
 * Views of one notebook open at once on this device (FineNotes#426): a split
 * pane, a second tab, a popout. Kept as page files (#274), they all write the
 * same files, the ones that end in this device's id, so each must know when
 * another one wrote: it reads the notebook again instead of taking those
 * files for its own writes, and it carries what it has not saved yet onto
 * them instead of writing over them.
 *
 * Each notebook (by its id, which names its page folder, so a move changes
 * nothing) has a count of the writes this device's views made to its files.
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
  private readonly queues = new Map<string, Promise<void>>();

  /**
   * Run `step` once every step queued before it for `notebook` is done: the
   * views of a notebook read and write its page folder one step at a time, so a
   * read never meets another view's write half done.
   */
  queue<T>(notebook: string, step: () => Promise<T>): Promise<T> {
    const ran = this.settled(notebook).then(step);
    const done = ran.then(
      () => undefined,
      () => undefined,
    );
    this.queues.set(notebook, done);
    void done.then(() => {
      if (this.queues.get(notebook) === done) this.queues.delete(notebook);
    });
    return ran;
  }

  /** Done once every step queued so far for `notebook` is. */
  settled(notebook: string): Promise<void> {
    return this.queues.get(notebook) ?? Promise.resolve();
  }

  /** How many writes this device's views have made to `notebook`'s page folder. */
  count(notebook: string): number {
    return this.counts.get(notebook) ?? 0;
  }

  /**
   * A view that has read up to `seen` writes to `notebook` writes once more:
   * the count it has read up to afterwards. It stays in step only if it was.
   */
  wrote(notebook: string, seen: number): number {
    const before = this.count(notebook);
    this.counts.set(notebook, before + 1);
    return seen === before ? before + 1 : seen;
  }

  /**
   * The clock every view of `notebook` makes this device's ids
   * with: the first one asked for, `given` (a notebook just moved to page
   * files brings its own) or a new one.
   */
  clock(notebook: string, device: string, given?: DotClock): DotClock {
    const key = `${device}\n${notebook}`;
    let clock = this.clocks.get(key);
    if (!clock) {
      clock = given?.device === device ? given : new DotClock(device);
      this.clocks.set(key, clock);
    }
    return clock;
  }
}

/** This app's views: every window of the vault shares one JavaScript world. */
export const siblingWrites = new SiblingWrites();
