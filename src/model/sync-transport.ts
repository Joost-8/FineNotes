/**
 * Transport-agnostic sync interface and delta-sync planner.
 *
 * Today FineNotes persists single-writer `(page, device)` files through the
 * Obsidian vault (`vault-files`). Because every record is single-writer and
 * merges purely via `joinDevicePages()`, the exact same protocol scales cleanly
 * to a dedicated FineNotes Sync Service (`cloud-service`) with O(changed pages)
 * delta push/pull and zero server-side merge conflicts.
 *
 * Pure: no DOM, no Obsidian, no network.
 */

import type { DeviceFileWrite } from "./device-pages-writer";

export type SyncTransportKind = "vault-files" | "cloud-service";

/** Outcome of writing a batch of single-writer page/meta records. */
export interface SyncBatchResult {
  readonly ok: boolean;
  /** Record names that were durably committed before any error. */
  readonly written: ReadonlySet<string>;
  readonly error?: string;
}

/** Transport contract implemented by vault files today and FineNotes Sync Service tomorrow. */
export interface SyncTransport {
  readonly kind: SyncTransportKind;
  /** Read all current records for `notebookId`, keyed by record name (`p1.<dev>.md`, `_meta.<dev>.md`). */
  list(notebookId: string): Promise<ReadonlyMap<string, string>>;
  /** Write a batch of single-writer records (page records first, `_meta` last). */
  putBatch(notebookId: string, writes: readonly DeviceFileWrite[]): Promise<SyncBatchResult>;
  /** Optional push-notification subscription for remote changes. */
  subscribe?(notebookId: string, onChange: (names: readonly string[]) => void): () => void;
}

/** Manifest entry describing one `(name)` record's version. */
export interface SyncManifestEntry {
  readonly name: string;
  readonly device: string;
  readonly rev: number;
  readonly hash: string;
}

/** Delta plan between local and remote manifests for one notebook. */
export interface DeltaSyncPlan {
  /** Local records (owned by `localDevice`) newer than remote -> upload. */
  readonly push: readonly string[];
  /** Remote records (owned by peers, or missing locally) newer than local -> download. */
  readonly pull: readonly string[];
}

/**
 * Compute an O(changed) delta push/pull plan between a local manifest and a
 * remote sync service manifest for a single notebook.
 *
 * Single-writer invariant: a device only pushes its own records (`localDevice`),
 * and pulls peer records whenever remote has a higher `rev` or different `hash`.
 */
export function planDeltaSync(
  localDevice: string,
  local: ReadonlyMap<string, SyncManifestEntry>,
  remote: ReadonlyMap<string, SyncManifestEntry>,
): DeltaSyncPlan {
  const push: string[] = [];
  const pull: string[] = [];

  for (const [name, loc] of local) {
    const rem = remote.get(name);
    if (loc.device === localDevice) {
      if (!rem || loc.rev > rem.rev || (loc.rev === rem.rev && loc.hash !== rem.hash)) {
        push.push(name);
      }
    }
  }

  for (const [name, rem] of remote) {
    const loc = local.get(name);
    if (!loc || rem.rev > loc.rev || (rem.rev === loc.rev && rem.hash !== loc.hash)) {
      // Never pull our own record backwards over a higher local rev.
      if (rem.device === localDevice && loc && loc.rev > rem.rev) continue;
      pull.push(name);
    }
  }

  push.sort();
  pull.sort();
  return { push, pull };
}
