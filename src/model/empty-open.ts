/**
 * Guard against opening a transiently 0-byte `.notebook.md` file (truncate-
 * then-write sync replacement, unhydrated iCloud/Drive placeholder) as an
 * unlocked blank notebook (NEON-SYNC-REVIEW Rank 3).
 *
 * No DOM, no Obsidian.
 */

/** Input describing an initial or re-read of a `.notebook.md` file. */
export interface EmptyOpenCheck {
  /** Text Obsidian handed to the view. */
  readonly text: string;
  /** Vault-reported byte size (`file.stat.size`), or 0 if unknown. */
  readonly bytesOnDisk: number;
  /** True only when FineNotes itself just created this empty file in this session. */
  readonly justCreated: boolean;
  /** True when a sibling `Pages/` folder already exists beside the file. */
  readonly hasSiblingPages?: boolean;
}

/**
 * Whether an empty/whitespace-only read of a `.notebook.md` must be held
 * read-only instead of opening as a writable blank notebook.
 */
export function shouldDistrustEmptyOpen(check: EmptyOpenCheck): boolean {
  if (check.text.trim() !== "") return false;
  if (check.bytesOnDisk > 0) return true;
  if (check.hasSiblingPages) return true;
  return !check.justCreated;
}

/** Backoff schedule (ms) for retrying an empty/evicted initial open. */
const RETRY_DELAYS_MS = [1000, 3000, 10000] as const;

/** Delay before retry `attempt` (0-based), or `null` when retries are exhausted. */
export function emptyOpenRetryDelay(attempt: number): number | null {
  return attempt >= 0 && attempt < RETRY_DELAYS_MS.length ? RETRY_DELAYS_MS[attempt] : null;
}

/** Whether a blank read is all the file holds: a placeholder or a file cut short has other bytes. */
export function readWhole(text: string, bytesOnDisk: number): boolean {
  return new TextEncoder().encode(text).length === bytesOnDisk;
}

/** An empty file left alone this long is not being written: a sync empties a file only to fill it. */
export const EMPTY_QUIET_MS = 10_000;

/** A file last changed this much later than it was made did not start out as it is now. */
const MADE_MS = 2000;

/** What is known of a held blank notebook file, at one of its re-reads. */
export interface EmptyFileFacts {
  /** Read afresh: nothing but whitespace. */
  readonly text: string;
  readonly bytesOnDisk: number;
  /** When it last changed; 0 when not known. */
  readonly mtime: number;
  /** When it was made; 0 when not known. */
  readonly ctime: number;
  /** `mtime` at the look before this one, or on open. */
  readonly mtimeBefore: number;
  readonly now: number;
  /** No further re-read follows this one. */
  readonly last: boolean;
  /** Page files lie where this notebook's would, and no other notebook names them. */
  readonly strayPages: boolean;
  /** This device kept a backup of the notebook, so its file once held one; `null`: could not be told. */
  readonly backedUp: boolean | null;
  /** When each page still in the write-ahead journal was last written on here. */
  readonly journal: readonly number[];
}

/**
 * Whether a held blank file is simply an empty one, made by Obsidian or
 * another plugin and named like a notebook (FineNotes#645): `open` it as a
 * new notebook, `wait` for the next look, or keep it `held` because something
 * says it had ink. Ink journalled after the file last changed was written on
 * the empty notebook itself and never saved, so it does not hold it.
 */
export function judgeEmptyFile(facts: EmptyFileFacts): "open" | "wait" | "held" {
  if (facts.text.trim() !== "" || !readWhole(facts.text, facts.bytesOnDisk)) return "held";
  if (facts.strayPages || facts.backedUp !== false) return "held";
  // Something was in it, and is gone.
  if (facts.ctime > 0 && facts.mtime - facts.ctime > MADE_MS) return "held";
  if (facts.journal.some((ts) => ts <= facts.mtime)) return "held";
  if (facts.mtime !== facts.mtimeBefore) return facts.last ? "held" : "wait";
  const quiet = facts.mtime > 0 && facts.now - facts.mtime >= EMPTY_QUIET_MS;
  return quiet || facts.last ? "open" : "wait";
}

/** How long until the next look: sooner when all it waits for is the file's quiet time. */
export function nextLookDelay(delay: number, mtime: number, now: number): number {
  const quietIn = mtime + EMPTY_QUIET_MS - now;
  return mtime > 0 && quietIn > 0 ? Math.min(delay, quietIn + 50) : delay;
}

/** Normalize a vault path for case- and Unicode-normalization-insensitive comparison. */
export function normalizeVaultPathKey(path: string): string {
  return path.normalize("NFC").toLowerCase();
}

/** Whether `path` lies directly inside `folder` (case- and NFC/NFD-insensitive). */
export function directChildName(folder: string, path: string): string | null {
  const normFolder = normalizeVaultPathKey(folder);
  const normPath = normalizeVaultPathKey(path);
  const prefix = normFolder.endsWith("/") ? normFolder : `${normFolder}/`;
  if (!normPath.startsWith(prefix)) return null;
  const rest = path.normalize("NFC").slice(prefix.length);
  return rest && !rest.includes("/") ? rest : null;
}
