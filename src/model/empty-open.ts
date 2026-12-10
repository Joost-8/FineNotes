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
