/**
 * Per-page sync hold model (NEON-SYNC-REVIEW §4.1.4 & Rank 2).
 *
 * Decouples remote partial-sync lag from whole-notebook writeability:
 * - Remote `missing`, `stale`, `unlisted`, or unreadable page files mark only
 *   those pages as `arriving` (additive writing allowed; destructive whole-page
 *   ops refused) rather than locking the entire notebook read-only.
 * - A single remote page file with a `newer` format feature locks only that
 *   page read-only.
 * - Whole-notebook lock applies only when *this* device's own files are
 *   missing/stale/unreadable or a `_meta` requires a newer format feature.
 *
 * Pure: no DOM, no Obsidian.
 */

import { type DevicePagesLoad, readDeviceFileName } from "./device-pages";

export type SyncIssueKind = "missing" | "stale" | "unlisted" | "unreadable" | "newer" | "conflict";

export interface SyncPageIssue {
  /** Page id, or `null` for notebook-wide / meta issues. */
  readonly pageId: string | null;
  readonly kind: SyncIssueKind;
  readonly devices: readonly string[];
  readonly fileNames: readonly string[];
}

export interface SyncHoldState {
  /** True only when the whole notebook must stay read-only. */
  readonly locked: boolean;
  /** Why the whole notebook is locked, if `locked === true`. */
  readonly lockReason: "own-files" | "newer-format" | null;
  /** Remote pages still arriving (`missing`, `stale`, `unlisted`, unreadable). */
  readonly arrivingPages: ReadonlySet<string>;
  /** Individual pages locked read-only because a peer wrote a newer format feature. */
  readonly newerPages: ReadonlySet<string>;
  /** Detailed per-page / file issues for the sync popover and diagnostics. */
  readonly items: readonly SyncPageIssue[];
  /** Number of pending sync issues (0 = fully synced, show no toolbar mark). */
  readonly pendingCount: number;
}

/**
 * Compute per-page vs whole-notebook hold state for `device` given a
 * {@link DevicePagesLoad}.
 */
export function computeSyncHold(load: DevicePagesLoad, device: string): SyncHoldState {
  let ownBroken = false;
  let metaNewer = false;

  const arrivingPages = new Set<string>();
  const newerPages = new Set<string>();
  const items: SyncPageIssue[] = [];

  const metaOf = new Map(load.sources.metas.map((m) => [m.device, m]));
  const pagesByPage = new Map<string, Set<string>>();
  for (const file of load.sources.pages) {
    if (file.fromConflict) continue;
    const set = pagesByPage.get(file.page) ?? new Set<string>();
    set.add(file.device);
    pagesByPage.set(file.page, set);
  }

  // 1. Missing page files (named in a meta, absent on disk).
  for (const pageId of load.missing) {
    const devices: string[] = [];
    for (const meta of load.sources.metas) {
      if (meta.files[pageId] && !pagesByPage.get(pageId)?.has(meta.device)) {
        devices.push(meta.device);
        if (meta.device === device) ownBroken = true;
      }
    }
    arrivingPages.add(pageId);
    items.push({ pageId, kind: "missing", devices, fileNames: [] });
  }

  // 2. Stale page files (rev < meta.rev or hash mismatch).
  for (const pageId of load.stale) {
    const devices: string[] = [];
    for (const file of load.sources.pages) {
      if (file.fromConflict || file.page !== pageId) continue;
      const said = metaOf.get(file.device)?.files[pageId];
      if (said && (file.rev < said.rev || (file.rev === said.rev && file.hash !== said.hash))) {
        devices.push(file.device);
        if (file.device === device) ownBroken = true;
      }
    }
    arrivingPages.add(pageId);
    items.push({ pageId, kind: "stale", devices, fileNames: [] });
  }

  // 3. Unlisted page files (page file arrived before its device's _meta).
  for (const pageId of load.unlisted) {
    const devices = [...(pagesByPage.get(pageId) ?? [])];
    if (devices.includes(device)) ownBroken = true;
    arrivingPages.add(pageId);
    items.push({ pageId, kind: "unlisted", devices, fileNames: [] });
  }

  // 4. Unreadable files (corrupt/truncated/evicted).
  for (const name of load.unreadable) {
    const parsed = readDeviceFileName(name);
    if (parsed?.device === device) ownBroken = true;
    const pageId = parsed?.kind === "page" ? stemPageHint(name, parsed.device) : null;
    if (pageId) arrivingPages.add(pageId);
    items.push({
      pageId,
      kind: "unreadable",
      devices: parsed ? [parsed.device] : [],
      fileNames: [name],
    });
  }

  // 5. Newer format files.
  for (const name of load.newer) {
    const parsed = readDeviceFileName(name);
    if (!parsed || parsed.kind === "meta") {
      metaNewer = true;
      items.push({
        pageId: null,
        kind: "newer",
        devices: parsed ? [parsed.device] : [],
        fileNames: [name],
      });
    } else {
      const pageId = stemPageHint(name, parsed.device);
      if (pageId) newerPages.add(pageId);
      else metaNewer = true;
      items.push({
        pageId,
        kind: "newer",
        devices: [parsed.device],
        fileNames: [name],
      });
    }
  }

  // 6. Conflict copies (informational; never lock).
  for (const name of load.conflicts ?? []) {
    items.push({ pageId: null, kind: "conflict", devices: [], fileNames: [name] });
  }

  const locked = ownBroken || metaNewer;
  const lockReason = metaNewer ? "newer-format" : ownBroken ? "own-files" : null;
  const pendingCount = items.filter((i) => i.kind !== "conflict").length;

  return {
    locked,
    lockReason,
    arrivingPages,
    newerPages,
    items,
    pendingCount,
  };
}

/** Whether a destructive whole-page operation on `pageId` must be blocked. */
export function isPageProtectedBySync(hold: SyncHoldState, pageId: string): boolean {
  return hold.locked || hold.arrivingPages.has(pageId) || hold.newerPages.has(pageId);
}

/** Whether additive editing (drawing strokes) on `pageId` must be blocked. */
export function isPageReadOnlyBySync(hold: SyncHoldState, pageId: string): boolean {
  return hold.locked || hold.newerPages.has(pageId);
}

/** Best-effort page id hint from `<pageId>.<device>.md` (null for hashed `page-...` stems). */
function stemPageHint(name: string, device: string): string | null {
  const suffix = `.${device}.md`;
  if (!name.endsWith(suffix)) return null;
  const stem = name.slice(0, -suffix.length);
  if (!stem || stem === "_meta" || stem.startsWith("page-")) return null;
  return stem;
}
