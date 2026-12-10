/**
 * Monotonic device-identity & backup-rollback guard (NEON-SYNC-REVIEW §4.2.3).
 *
 * Vault backups and OS/profile clones can either:
 * 1. Clone `localStorage["finenotes-device-id"]` onto a second machine, causing
 *    two devices to overwrite the same `p*.<dev>.md` and `_meta.<dev>.md` files.
 * 2. Roll a device's vault files back to an older snapshot, lowering `rev` and
 *    `DotClock` counters so new strokes collide with already-seen dots.
 *
 * By keeping a monotonic watermark `(maxRev, maxDot, installNonce)` outside the
 * vault (in IndexedDB), we detect both conditions before writing and self-heal
 * automatically (rotating `deviceId` on collision; raising `rev`/`DotClock` on
 * rollback).
 *
 * Pure: no DOM, no Obsidian.
 */

import { randomId } from "./device-pages-writer";

/** Out-of-vault monotonic watermark for one `(notebookId, deviceId)` pair. */
export interface DeviceWatermark {
  readonly deviceId: string;
  readonly installNonce: string;
  readonly maxRev: number;
  readonly maxDot: number;
  readonly updatedAt: number;
}

/** Observed on-disk state of this device's own meta/page files. */
export interface DiskDeviceSummary {
  readonly maxRev: number;
  readonly maxDot: number;
  readonly nonce?: string;
}

export type IdentityCheckResult =
  | { readonly kind: "ok" }
  | {
      readonly kind: "collision";
      readonly reason: "nonce-mismatch" | "disk-ahead";
      readonly nextDeviceId: string;
      readonly diskRev: number;
      readonly localRev: number;
    }
  | {
      readonly kind: "rollback";
      readonly minNextRev: number;
      readonly minNextDot: number;
      readonly diskRev: number;
      readonly localRev: number;
    };

/**
 * Compare the local out-of-vault watermark against what is currently on disk
 * for this device's ID.
 */
export function checkDeviceIdentity(
  local: DeviceWatermark | null,
  disk: DiskDeviceSummary | null,
  random: () => number = Math.random,
): IdentityCheckResult {
  if (!local) return { kind: "ok" };
  if (!disk) {
    if (local.maxRev > 0 || local.maxDot > 0) {
      return {
        kind: "rollback",
        minNextRev: local.maxRev + 1,
        minNextDot: local.maxDot + 1,
        diskRev: 0,
        localRev: local.maxRev,
      };
    }
    return { kind: "ok" };
  }
  // Another install wrote under our deviceId: nonce differs or disk moved ahead.
  if (disk.nonce !== undefined && disk.nonce !== local.installNonce) {
    return {
      kind: "collision",
      reason: "nonce-mismatch",
      nextDeviceId: freshDeviceId(local.deviceId, random),
      diskRev: disk.maxRev,
      localRev: local.maxRev,
    };
  }
  if (disk.maxRev > local.maxRev || disk.maxDot > local.maxDot) {
    return {
      kind: "collision",
      reason: "disk-ahead",
      nextDeviceId: freshDeviceId(local.deviceId, random),
      diskRev: disk.maxRev,
      localRev: local.maxRev,
    };
  }
  // Disk rolled backwards relative to our last confirmed write.
  if (disk.maxRev < local.maxRev || disk.maxDot < local.maxDot) {
    return {
      kind: "rollback",
      minNextRev: local.maxRev + 1,
      minNextDot: local.maxDot + 1,
      diskRev: disk.maxRev,
      localRev: local.maxRev,
    };
  }
  return { kind: "ok" };
}

/** Advance a watermark monotonically after a confirmed write. */
export function advanceWatermark(
  prev: DeviceWatermark | null,
  deviceId: string,
  installNonce: string,
  writtenMaxRev: number,
  writtenMaxDot: number,
  now: number,
): DeviceWatermark {
  const sameDevice = prev !== null && prev.deviceId === deviceId;
  return {
    deviceId,
    installNonce: sameDevice ? prev.installNonce : installNonce,
    maxRev: Math.max(sameDevice ? prev.maxRev : 0, writtenMaxRev),
    maxDot: Math.max(sameDevice ? prev.maxDot : 0, writtenMaxDot),
    updatedAt: now,
  };
}

/** Mint a new device id guaranteed to differ from `previous`. */
function freshDeviceId(previous: string, random: () => number): string {
  for (let i = 0; i < 8; i++) {
    const candidate = randomId(random);
    if (candidate !== previous) return candidate;
  }
  return `${previous.slice(0, 6)}x1`;
}
