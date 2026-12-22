/**
 * Ids that cannot stand, put right as a page is read. Up to 3.2.0 a notebook
 * kept as page files could be given `tNaN` (Ask AI's practice page) or
 * `iNaN`, `gNaN`, `fNaN`, `qNaN` (paste, duplicate): a number read out of an
 * id that was a dot. Two elements with one id show as one, and the union of
 * page files (`device-pages-union`) keeps only one of them.
 *
 * The new id comes from the element's own content, so every device reading
 * the same file gives it the same id, at every load.
 *
 * Pure: no DOM, no Obsidian.
 */

/** The stored lists whose elements the page shows one per id. */
const LISTS = ["images", "textBoxes", "tables", "graphs", "equations", "comments", "strokes"];

const NAN_ID = /^[a-z]+NaN$/;

/**
 * `page` (stored: element lists as JSON) with every NaN id, and every id a
 * second element with other content has taken, replaced. The same object
 * when there is nothing to repair; nothing is changed in place.
 *
 * `doubled` names the lists whose second element under one id is renamed: all
 * of them for a page file, where the union would drop it.
 */
export function repairIds<T extends object>(page: T, doubled: readonly string[] = LISTS): T {
  const source = page as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  /** New ids of renamed pictures, for what sits on a note. */
  const images = new Map<string, string>();
  for (const list of LISTS) {
    const entries = source[list];
    if (!Array.isArray(entries)) continue;
    const first = new Map<string, unknown>();
    let changed = false;
    const next = entries.map((entry: unknown) => {
      if (!isRecord(entry) || typeof entry.id !== "string" || !entry.id) return entry;
      const id = entry.id;
      const held = first.get(id);
      if (held === undefined) first.set(id, entry);
      // The same element twice stays one.
      const taken = held !== undefined && doubled.includes(list);
      if (!NAN_ID.test(id) && (!taken || contentOf(held) === contentOf(entry))) {
        return entry;
      }
      const renamed = `${id}~${hash(contentOf(entry))}`;
      if (list === "images" && !images.has(id)) images.set(id, renamed);
      changed = true;
      return { ...entry, id: renamed };
    });
    if (changed) out[list] = next;
  }
  // Text and ink on a renamed note follow it.
  for (const list of ["textBoxes", "strokes"]) {
    const entries = out[list] ?? source[list];
    if (images.size === 0 || !Array.isArray(entries)) continue;
    out[list] = entries.map((entry: unknown) => {
      const on = isRecord(entry) && typeof entry.onSticky === "string" ? entry.onSticky : null;
      const renamed = on === null ? undefined : images.get(on);
      return renamed === undefined ? entry : { ...(entry as object), onSticky: renamed };
    });
  }
  return Object.keys(out).length > 0 ? ({ ...source, ...out } as T) : page;
}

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
