/**
 * The renderer's view of which cover tapes act as one (`model/tape-groups`):
 * the groups a page's tiles are painted by, and which of them changed since
 * the page was last looked at, so their tiles are painted again whole.
 *
 * No DOM: the renderer paints.
 */

import { isTape } from "../model/cover-tape";
import type { Page, Stroke } from "../model/document";
import {
  type GroupsSeen,
  changedGroups,
  groupBox,
  groupsSeen,
  paintedGroups,
  tapeGroups,
} from "../model/tape-groups";
import type { TapeBox } from "../model/tape-union";

/** Tapes painted together: at the place of the last of them. */
export interface TapeGroup {
  tapes: Stroke[];
  last: Stroke;
  box: TapeBox;
}

/** How the view shows a tape. */
export interface TapeStates {
  /** Shown through. */
  revealed: (tape: Stroke) => boolean;
  /** Left out of its group: hidden, or faded, on its own. */
  alone: (tape: Stroke) => boolean;
}

/** The groups last worked out, for the tapes they were worked out from. */
interface Known {
  tapes: { stroke: Stroke; pts: number[]; size: number; color: string; revealed: boolean }[];
  groups: Map<Stroke, TapeGroup>;
}

/** Sets of tapes remembered at once: the pages and layers in view, and a drag. */
const KEPT = 12;

export class TapeSheets {
  private known: Known[] = [];
  private seen = new Map<string, GroupsSeen>();
  /** The tapes each page had when {@link changed} was last asked of it. */
  private asked = new Map<string, unknown[][]>();

  constructor(private readonly states: TapeStates) {}

  /**
   * The group of each tape among `strokes`, as a tile paints them; null
   * without any. A tape the eraser holds (`hidden`, `greyed`), or that is
   * hidden or faded, has none and is painted by itself. The tiles of a page
   * ask for the same tapes many times over, so the answer is kept.
   */
  groupsOf(
    strokes: readonly Stroke[],
    hidden?: ReadonlySet<string>,
    greyed?: ReadonlySet<string>,
  ): ReadonlyMap<Stroke, TapeGroup> | null {
    const { alone } = this.states;
    return this.groupsAmong(
      strokes.filter(
        (stroke) =>
          isTape(stroke) && !alone(stroke) && !hidden?.has(stroke.id) && !greyed?.has(stroke.id),
      ),
    );
  }

  /** The group of each tape among `strokes`, hidden ones too: a selection being dragged. */
  groupsAmong(strokes: readonly Stroke[]): ReadonlyMap<Stroke, TapeGroup> | null {
    const { revealed } = this.states;
    const tapes = strokes.filter(isTape).map((stroke) => ({
      stroke,
      pts: stroke.pts,
      size: stroke.size,
      color: stroke.color,
      revealed: revealed(stroke),
    }));
    if (tapes.length === 0) return null;
    const known = this.known.find(
      (each) =>
        each.tapes.length === tapes.length &&
        each.tapes.every((t, i) => {
          const u = tapes[i];
          return (
            t.stroke === u.stroke &&
            t.pts === u.pts &&
            t.size === u.size &&
            t.color === u.color &&
            t.revealed === u.revealed
          );
        }),
    );
    if (known) return known.groups;
    const groups = new Map<Stroke, TapeGroup>();
    for (const members of this.split(tapes.map((t) => t.stroke))) {
      const group = { tapes: members, last: members[members.length - 1], box: groupBox(members) };
      for (const tape of members) groups.set(tape, group);
    }
    this.known = [{ tapes, groups }, ...this.known].slice(0, KEPT);
    return groups;
  }

  /**
   * The areas of `page` whose tapes look different since this was last asked
   * of it; the first time, all of them.
   */
  changed(page: Page): TapeBox[] {
    const before = this.seen.get(page.id);
    const tapes = page.strokes.filter((stroke) => isTape(stroke) && !this.states.alone(stroke));
    if (tapes.length === 0 && !before) return [];
    const { revealed } = this.states;
    // Asked at every step of an erase: nothing is grouped again for tapes that stand as they were.
    const list = tapes.map((t) => [t.pts, t.size, t.color, t.layer, revealed(t)]);
    const was = this.asked.get(page.id);
    if (was?.length === list.length && was.every((t, i) => t.every((v, k) => v === list[i][k]))) {
      return [];
    }
    this.asked.set(page.id, list);
    const now = groupsSeen(this.split(tapes), (tape) => (revealed(tape) ? "shown" : "covered"));
    this.seen.set(page.id, now);
    return before ? changedGroups(before, now) : now.map((group) => group.box);
  }

  private split(tapes: readonly Stroke[]): Stroke[][] {
    const { revealed } = this.states;
    return paintedGroups(
      tapes,
      tapeGroups(tapes, (a, b) => revealed(a) !== revealed(b)),
    );
  }
}
