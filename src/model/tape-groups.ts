/**
 * Cover tapes that touch act as one (discussion #612): one tap shows them
 * all through, another covers them, and they are drawn without lines
 * between them.
 *
 * A group is never stored. It is worked out from where the tapes lie, so a
 * tape moved away, or erased, leaves its group by itself, and the file and
 * older versions know nothing of it. Tapes of different colours, or on
 * different layers of a board, are separate pieces even where they touch:
 * a second colour is how two touching lines are kept apart.
 *
 * PURE: no DOM, no Obsidian.
 */

import { TOOTH_DEPTH, type TapePt, isTape } from "./cover-tape";
import type { Stroke } from "./document";
import {
  type TapeBox,
  tapeCoverBox,
  tapeOutline,
  tapeRunsOverItself,
  tapesTouch,
} from "./tape-union";

/** What of a stroke decides its group. */
export type GroupedTape = Pick<Stroke, "pts" | "size" | "color" | "layer">;

/** Whether two tapes may be one piece: the same colour, on the same layer. */
function samePiece(a: GroupedTape, b: GroupedTape): boolean {
  return a.layer === b.layer && a.color.toLowerCase() === b.color.toLowerCase();
}

/**
 * `tapes` in groups of those that touch, directly or through others. Groups
 * are in the order of their last tape, the tapes of each in their own order.
 * `apart` can keep two that touch in different groups (one shown, one covered).
 */
export function tapeGroups<T extends GroupedTape>(
  tapes: readonly T[],
  apart: (a: T, b: T) => boolean = () => false,
): T[][] {
  const root = tapes.map((_, i) => i);
  const find = (i: number): number => {
    while (root[i] !== i) {
      root[i] = root[root[i]];
      i = root[i];
    }
    return i;
  };
  // Swept from left to right, so a tape meets only those beside it.
  const order = tapes
    .map((tape, i) => ({ i, box: tapeCoverBox(tape) }))
    .filter(({ box }) => box.minX <= box.maxX)
    .sort((a, b) => a.box.minX - b.box.minX);
  let open: typeof order = [];
  for (const item of order) {
    open = open.filter((other) => other.box.maxX + 4 >= item.box.minX);
    for (const other of open) {
      const a = tapes[item.i];
      const b = tapes[other.i];
      if (find(item.i) === find(other.i)) continue;
      if (samePiece(a, b) && !apart(a, b) && tapesTouch(a, b)) root[find(item.i)] = find(other.i);
    }
    open.push(item);
  }
  const members = new Map<number, T[]>();
  for (let i = tapes.length - 1; i >= 0; i--) {
    const r = find(i);
    const list = members.get(r);
    if (list) list.push(tapes[i]);
    else members.set(r, [tapes[i]]);
  }
  return [...members.values()].reverse().map((list) => list.reverse());
}

/** How far two tapes lie over each other, at least, for their order to show, page px. */
const LIES_OVER = 1;

/**
 * `groups` (of `tapes`, from {@link tapeGroups}) as they are painted: each at
 * the place of its last tape. A group is cut where that would lift a tape of
 * it over another laid on that tape: the other would vanish under it, while
 * a tap there still found it.
 */
export function paintedGroups<T extends GroupedTape>(
  tapes: readonly T[],
  groups: readonly (readonly T[])[],
): T[][] {
  const at = new Map(tapes.map((tape, i) => [tape, i]));
  const place = (tape: T): number => at.get(tape) ?? 0;
  const out: T[][] = [];
  for (const group of groups) {
    const own = new Set(group);
    let run: T[] = [];
    group.forEach((tape, k) => {
      run.push(tape);
      const next = group[k + 1];
      if (!next) return;
      for (let i = place(tape) + 1; i < place(next); i++) {
        const other = tapes[i];
        if (own.has(other) || !run.some((mine) => tapesTouch(mine, other, -LIES_OVER))) continue;
        out.push(run);
        run = [];
        break;
      }
    });
    if (run.length > 0) out.push(run);
  }
  return out.sort((a, b) => place(a[a.length - 1]) - place(b[b.length - 1]));
}

/** The tapes that act as one with `tape`, itself among them. */
export function tapesWith<T extends GroupedTape & Pick<Stroke, "tool">>(
  strokes: readonly T[],
  tape: T,
): T[] {
  const left = new Set(strokes.filter((s) => isTape(s) && s !== tape && samePiece(s, tape)));
  const found = [tape];
  for (let i = 0; i < found.length; i++) {
    for (const other of left) {
      if (!tapesTouch(found[i], other)) continue;
      left.delete(other);
      found.push(other);
    }
  }
  return found;
}

/**
 * The keys of every tape that acts as one with `tape` on `page`, followed
 * over joined pages: a tape over a join is on both (`keyOf` names it the
 * same on each), and what touches it on either page goes with it.
 */
export function tapeGroupKeys<T extends GroupedTape & Pick<Stroke, "tool">>(
  pages: readonly { strokes: readonly T[] }[],
  page: { strokes: readonly T[] },
  tape: T,
  keyOf: (tape: T) => string,
): Set<string> {
  const keys = new Set<string>();
  const queue: { page: { strokes: readonly T[] }; tape: T }[] = [{ page, tape }];
  const seen = new Set<T>();
  for (let next = queue.shift(); next; next = queue.shift()) {
    if (seen.has(next.tape)) continue;
    const added: string[] = [];
    for (const each of tapesWith(next.page.strokes, next.tape)) {
      seen.add(each);
      const key = keyOf(each);
      if (!keys.has(key)) added.push(key);
      keys.add(key);
    }
    if (added.length === 0) continue;
    for (const other of pages) {
      if (other === next.page) continue;
      for (const each of other.strokes) {
        if (isTape(each) && !seen.has(each) && added.includes(keyOf(each))) {
          queue.push({ page: other, tape: each });
        }
      }
    }
  }
  return keys;
}

interface KnownOutline {
  tapes: readonly { pts: readonly number[]; size: number }[];
  loops: TapePt[][] | null;
}

/** The last outline worked out for a group, under its first tape's points. */
const outlines = new WeakMap<readonly number[], KnownOutline>();

/**
 * The outline a group is drawn by, or null when it is drawn tape by tape:
 * one tape that does not run over itself, or a group too large for one.
 * Kept until a tape of the group changes: a page's tiles all ask for it.
 */
export function groupOutline(group: readonly GroupedTape[]): TapePt[][] | null {
  if (group.length === 0) return null;
  if (group.length === 1 && !tapeRunsOverItself(group[0])) return null;
  const known = outlines.get(group[0].pts);
  if (
    known &&
    known.tapes.length === group.length &&
    known.tapes.every((t, i) => t.pts === group[i].pts && t.size === group[i].size)
  ) {
    return known.loops;
  }
  const loops = tapeOutline(group);
  outlines.set(group[0].pts, {
    tapes: group.map(({ pts, size }) => ({ pts, size })),
    loops,
  });
  return loops;
}

/** The area a group covers, page px. */
export function groupBox(group: readonly GroupedTape[]): TapeBox {
  const out: TapeBox = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  for (const tape of group) {
    const box = tapeCoverBox(tape);
    out.minX = Math.min(out.minX, box.minX);
    out.minY = Math.min(out.minY, box.minY);
    out.maxX = Math.max(out.maxX, box.maxX);
    out.maxY = Math.max(out.maxY, box.maxY);
  }
  return out;
}

/** How far a joined outline lies past the tapes it is drawn round, at most, page px. */
const OUTLINE_REACH = 2;

/** The area a group is drawn on: what it covers, a joined outline's edge and freehand's torn ends. */
function drawnBox(group: readonly GroupedTape[]): TapeBox {
  const box = groupBox(group);
  const torn = Math.max(...group.map((t) => (t.pts.length > 6 ? t.size * TOOTH_DEPTH : 0)));
  const by = group.length > 1 || torn > 0 ? torn + OUTLINE_REACH : 0;
  return { minX: box.minX - by, minY: box.minY - by, maxX: box.maxX + by, maxY: box.maxY + by };
}

/** What a page's groups looked like: each group's tapes and state, and where it lies. */
export type GroupsSeen = readonly { tapes: readonly GroupedTape[]; state: string; box: TapeBox }[];

/** `groups` as {@link changedGroups} compares them, `state` telling their looks apart. */
export function groupsSeen<T extends GroupedTape>(
  groups: readonly (readonly T[])[],
  state: (tape: T) => string,
): GroupsSeen {
  return groups.map((group) => ({
    // Copies: a command changes a stroke in place.
    tapes: group.map(({ pts, size, color, layer }) => ({ pts, size, color, layer })),
    state: state(group[0]),
    box: drawnBox(group),
  }));
}

/**
 * The areas to paint again when a page's groups go from `before` to `now`:
 * a tape that joins or leaves a group changes how all of it is drawn, far
 * from where that tape lies.
 */
export function changedGroups(before: GroupsSeen, now: GroupsSeen): TapeBox[] {
  const same = (a: GroupsSeen[number], b: GroupsSeen[number]): boolean =>
    a.state === b.state &&
    a.tapes.length === b.tapes.length &&
    a.tapes.every((t, i) => {
      const u = b.tapes[i];
      return t.pts === u.pts && t.size === u.size && t.color === u.color && t.layer === u.layer;
    });
  const byPts = new Map(before.map((group) => [group.tapes[0]?.pts, group]));
  const kept = new Set<GroupsSeen[number]>();
  const out: TapeBox[] = [];
  for (const group of now) {
    const was = byPts.get(group.tapes[0]?.pts);
    if (was && same(was, group)) kept.add(was);
    else out.push(group.box);
  }
  for (const group of before) if (!kept.has(group)) out.push(group.box);
  return out.filter((box) => box.minX <= box.maxX);
}
