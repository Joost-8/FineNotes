/**
 * Two elements under one id, told apart as a page is read. Up to 3.2.0 a
 * notebook kept as page files could be given `tNaN` (Ask AI's practice page)
 * or `iNaN`, `gNaN`, `fNaN`, `qNaN` (paste, duplicate): a number read out of
 * an id that was a dot. Two elements with one id show as one, and the union
 * of page files (`device-pages-union`) keeps only one of them.
 *
 * The first keeps its id, `NaN` or not: that is the one the union always kept,
 * so what other devices say about it (tombstones, later versions) still finds
 * it. The second gets an id made from its own content, the same on every
 * device and at every load.
 *
 * Pure: no DOM, no Obsidian.
 */

/** The stored lists whose elements the page shows one per id. */
const LISTS = ["images", "textBoxes", "tables", "graphs", "equations", "comments", "strokes"];

const NAN_ID = /^[a-z]+NaN$/;

/**
 * `page` (stored: element lists as JSON) with a new id for every second
 * element under one id, where the two differ and either the id is a `NaN` one
 * or its list is in `doubled`. The same object when there is nothing to
 * repair; nothing is changed in place.
 *
 * `doubled` is every list for a page file, where the union would drop the
 * second. A notebook kept whole loads two pictures under one id as it always
 * has, and so must its copy in the union.
 */
export function repairIds<T extends object>(
  page: T,
  doubled: readonly string[] = ["textBoxes"],
): T {
  const source = page as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const list of LISTS) {
    const entries = source[list];
    if (!Array.isArray(entries)) continue;
    const first = new Map<string, unknown>();
    let changed = false;
    const next = entries.map((entry: unknown) => {
      if (!isRecord(entry) || typeof entry.id !== "string" || !entry.id) return entry;
      const id = entry.id;
      const held = first.get(id);
      if (held === undefined) {
        first.set(id, entry);
        return entry;
      }
      if (!NAN_ID.test(id) && !doubled.includes(list)) return entry;
      // The same element twice stays one.
      if (contentOf(held) === contentOf(entry)) return entry;
      changed = true;
      return { ...entry, id: `${id}~${hash(contentOf(entry))}` };
    });
    if (changed) out[list] = next;
  }
  return Object.keys(out).length > 0 ? ({ ...source, ...out } as T) : page;
}

/** Every list of {@link repairIds}: what a page file's source renames. */
export const PAGE_FILE_LISTS: readonly string[] = LISTS;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** An element without what says which one it is and when it last changed. */
function contentOf(element: unknown): string {
  const { id: _id, d: _d, ...rest } = element as Record<string, unknown>;
  return JSON.stringify(rest);
}

/** FNV-1a, 32 bits, in base 36. */
function hash(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h = Math.imul(h ^ text.charCodeAt(i), 0x01000193) >>> 0;
  }
  return h.toString(36);
}
