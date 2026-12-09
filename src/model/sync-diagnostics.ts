/**
 * Privacy-safe sync diagnostics & 50-event ring buffer (NEON-SYNC-REVIEW §4.7).
 *
 * Never includes user content (no stroke points, text boxes, transcripts, prose,
 * or raw file/folder names — notebook paths are hashed to 8-char tokens).
 *
 * Pure: no DOM, no Obsidian.
 */

import { type DevicePagesLoad, payloadHash } from "./device-pages";
import type { SyncHoldState } from "./device-pages-hold";
import type { DeviceWatermark } from "./device-identity";

export type SyncEventKind =
  | "open"
  | "reread"
  | "vault-event"
  | "save-start"
  | "save-ok"
  | "save-fail"
  | "carry"
  | "reload-merge"
  | "load-guard-hold"
  | "recovery-hit"
  | "visibility-flush"
  | "identity-collision"
  | "identity-rollback"
  | "retry-empty";

export interface SyncEvent {
  readonly ts: number;
  readonly kind: SyncEventKind;
  readonly detail?: string;
  readonly ms?: number;
}

const DEFAULT_RING_LIMIT = 50;

/** Bounded ring buffer of recent sync lifecycle events. */
export class SyncEventRing {
  private readonly events: SyncEvent[] = [];

  constructor(private readonly limit = DEFAULT_RING_LIMIT) {}

  push(kind: SyncEventKind, detail?: string, ms?: number, ts = Date.now()): void {
    this.events.push({
      ts,
      kind,
      ...(detail !== undefined ? { detail } : {}),
      ...(ms !== undefined ? { ms: Math.round(ms) } : {}),
    });
    if (this.events.length > this.limit) this.events.shift();
  }

  snapshot(): readonly SyncEvent[] {
    return [...this.events];
  }

  clear(): void {
    this.events.length = 0;
  }
}

export interface SyncDiagnosticsInput {
  readonly version: string;
  readonly platform: string;
  readonly deviceId: string;
  readonly notebookPath: string;
  readonly notebookId: string | null;
  readonly format: "single-file" | "device-pages";
  readonly guardLocked: boolean;
  readonly hold: SyncHoldState | null;
  readonly load: DevicePagesLoad | null;
  readonly watermark: DeviceWatermark | null;
  readonly events: readonly SyncEvent[];
}

/** Hash a vault path to an opaque 8-char token so private titles never leak. */
export function anonymizePath(path: string): string {
  return `<nb:${payloadHash(path).slice(0, 8)}>`;
}

/** Build a privacy-safe Markdown diagnostics report ready to paste into an issue. */
export function buildSyncDiagnostics(input: SyncDiagnosticsInput): string {
  const lines: string[] = [];
  lines.push("## FineNotes Sync Diagnostics");
  lines.push(`- Version: ${input.version} (${input.platform})`);
  lines.push(`- Device: \`${input.deviceId}\``);
  lines.push(
    `- Notebook: \`${anonymizePath(input.notebookPath)}\` · format: \`${input.format}\`${
      input.notebookId ? ` · id: \`${input.notebookId}\`` : ""
    }`,
  );
  lines.push(`- LoadGuard locked: ${input.guardLocked ? "yes" : "no"}`);

  if (input.watermark) {
    lines.push(
      `- Local watermark: rev=${input.watermark.maxRev}, dot=${input.watermark.maxDot}, device=\`${input.watermark.deviceId}\``,
    );
  }

  if (input.hold) {
    lines.push(
      `- Hold: locked=${input.hold.locked ? (input.hold.lockReason ?? "yes") : "no"}, pending=${input.hold.pendingCount}, arriving=${input.hold.arrivingPages.size}, newer=${input.hold.newerPages.size}`,
    );
    if (input.hold.items.length > 0) {
      lines.push("### Pending / Noted Items");
      for (const item of input.hold.items) {
        const who = item.devices.length > 0 ? ` (${item.devices.join(", ")})` : "";
        const page = item.pageId ? `page \`${item.pageId}\`` : "notebook";
        lines.push(`- ${item.kind}: ${page}${who}`);
      }
    }
  }

  if (input.load) {
    const metas = input.load.sources.metas;
    const pages = input.load.sources.pages;
    lines.push("### Sources");
    lines.push(
      `- Metas: ${metas.length}, Page files: ${pages.length}, Stale: ${input.load.stale.length}, Missing: ${input.load.missing.length}, Unlisted: ${input.load.unlisted.length}, Unreadable: ${input.load.unreadable.length}, Newer: ${input.load.newer.length}, Conflicts: ${input.load.conflicts.length}`,
    );
    for (const meta of metas) {
      const fileCount = Object.keys(meta.files).length;
      lines.push(`- Meta \`${meta.device}\`: files=${fileCount}, vv=${JSON.stringify(meta.vv)}`);
    }
  }

  if (input.events.length > 0) {
    lines.push(`### Recent Events (${input.events.length})`);
    for (const ev of input.events) {
      const iso = new Date(ev.ts).toISOString();
      const extra = [ev.detail, ev.ms !== undefined ? `${ev.ms}ms` : undefined]
        .filter(Boolean)
        .join(" · ");
      lines.push(`- ${iso} \`${ev.kind}\`${extra ? ` — ${extra}` : ""}`);
    }
  }

  return lines.join("\n");
}
