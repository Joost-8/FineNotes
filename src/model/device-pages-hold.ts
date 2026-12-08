/**
 * Whether a notebook kept as one file per page per device (FineNotes#274)
 * may be written while some of its files are not up to date, and which
 * pages to mark "still syncing" (FineNotes#450).
 *
 * A page whose file **another device** wrote has not arrived yet is safe
 * to write around and on: this device writes only its own files, the union
 * joins a page's elements by id, and absence is never deletion. When the
 * file arrives, its ink joins what was written here meanwhile. Such a page
 * is only marked; the notebook stays editable.
 *
 * Everything else that is not up to date still holds the whole notebook:
 * - a stale page file (older than its meta says): its device's meta already
 *   claims versions this copy does not show, so an edit here would look as
 *   if it had seen them, and could win over a change it never saw;
 * - a page file without its meta entry (unlisted): this device would place
 *   it, and give it fields, with a register of its own;
 * - this device's own page file missing: its next write would replace it;
 * - a file that could not be read, or is from a newer FineNotes: what it
 *   holds is not known at all.
 *
 * Pure: no DOM, no Obsidian.
 */

import type { DevicePagesLoad } from "./device-pages";
import { isVirtualPage } from "./device-pages-union";

/** What a notebook's files allow while some are not up to date. */
export interface SyncHold {
  /** The whole notebook takes no edits and writes nothing until its files are in. */
  readonly locked: boolean;
  /** Pages shown without a file another device wrote, by id: marked "still syncing". */
  readonly arriving: string[];
}

/** {@link SyncHold} for `load`, read on device `device`. */
export function syncHold(
  load: Pick<
    DevicePagesLoad,
    "stale" | "missing" | "unlisted" | "unreadable" | "newer" | "sources"
  >,
  device: string,
): SyncHold {
  const own = load.sources.metas.find((meta) => meta.device === device);
  const ownMissing = load.missing.some(
    (page) =>
      own?.files[page] !== undefined &&
      !load.sources.pages.some((file) => file.device === device && file.page === page),
  );
  const locked =
    ownMissing ||
    load.stale.length > 0 ||
    load.unlisted.length > 0 ||
    load.unreadable.length > 0 ||
    load.newer.length > 0;
  return { locked, arriving: load.missing.filter((page) => !isVirtualPage(page)) };
}
