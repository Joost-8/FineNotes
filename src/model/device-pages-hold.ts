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
import { type DevicePagesSources, isVirtualPage } from "./device-pages-union";
import { type VersionVector, readDot } from "./provenance";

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

/**
 * What this device's file for `page` may claim to have seen of each device
 * whose file for that page has not arrived (FineNotes#450): no more than
 * the versions of that device's elements this copy shows on the page
 * (`dots`, each element's last change), and nothing when it shows none.
 *
 * The notebook's vector holds the other device's meta, which counts the
 * changes in the file that is missing here. A page file that claimed them
 * would read as having seen those changes: its erase would erase them and
 * its edit would win over them, unseen. Claiming only what it shows makes
 * an edit here and one in the missing file edits made at once, joined as
 * two devices' edits always are.
 */
export function unseenCaps(
  sources: Pick<DevicePagesSources, "metas" | "pages">,
  device: string,
  page: string,
  dots: Iterable<unknown>,
): Map<string, number> {
  const caps = new Map<string, number>();
  for (const meta of sources.metas) {
    if (meta.device === device || meta.files[page] === undefined) continue;
    if (sources.pages.some((file) => file.device === meta.device && file.page === page)) continue;
    caps.set(meta.device, 0);
  }
  if (caps.size === 0) return caps;
  for (const d of dots) {
    const dot = readDot(d);
    const cap = dot ? caps.get(dot.device) : undefined;
    if (dot && cap !== undefined && dot.counter > cap) caps.set(dot.device, dot.counter);
  }
  return caps;
}

/** `vv` with no device above its cap in `caps` (a cap of 0 leaves the device out). */
export function capVector(vv: VersionVector, caps: ReadonlyMap<string, number>): VersionVector {
  if (caps.size === 0) return vv;
  const out: Record<string, number> = { ...vv };
  for (const [device, cap] of caps) {
    if ((out[device] ?? 0) <= cap) continue;
    if (cap > 0) out[device] = cap;
    else delete out[device];
  }
  return out;
}
