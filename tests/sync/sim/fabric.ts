/**
 * Deterministic multi-device fault-injecting sync simulator (NEON-SYNC-REVIEW §5.1).
 *
 * Models N devices editing one `device-pages` notebook across hostile sync
 * fabrics (Obsidian Sync asymmetric throttling, iCloud eviction/conflict copies,
 * Google Drive transient write failures, Syncthing conflict copies, out-of-order
 * delivery, torn reads, and live reloads with uncommitted strokes).
 */

import {
  blankPage,
  emptyDocument,
  type InkDocument,
  type Stroke,
} from "../../../src/model/document";
import { DotClock } from "../../../src/model/dot-ids";
import { readDevicePagesNotebook } from "../../../src/model/device-pages";
import { computeSyncHold, type SyncHoldState } from "../../../src/model/device-pages-hold";
import { DevicePagesWriter, legacyPayload } from "../../../src/model/device-pages-writer";
import {
  dirtyAfterSave,
  hasDirtyPages,
  mergeUnsavedOntoLoad,
} from "../../../src/model/session-merge";

export type SyncProfile = "obsidian-sync" | "icloud" | "gdrive" | "syncthing" | "adversarial";

export type SimEvent =
  | { kind: "draw"; device: number; pageIdx: number; x: number }
  | { kind: "erase"; device: number; pageIdx: number }
  | { kind: "add-page"; device: number }
  | { kind: "bookmark"; device: number; pageIdx: number }
  | { kind: "title"; device: number; pageIdx: number; title: string }
  | { kind: "save"; device: number; failAt?: number }
  | { kind: "reload"; device: number }
  | { kind: "deliver"; from: number; to: number; name?: string; torn?: boolean }
  | { kind: "conflict-copy"; from: number; to: number }
  | { kind: "evict"; device: number };

/** Seeded mulberry32 PRNG for deterministic replay. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface SimDevice {
  readonly id: string;
  readonly clock: DotClock;
  readonly files: Map<string, string>;
  doc: InkDocument;
  lastCleanDoc: InkDocument;
  writer: DevicePagesWriter | null;
  dirtyPages: Set<string> | null;
  hold: SyncHoldState;
  savedStrokes: Set<string>;
  erasedStrokes: Set<string>;
}

function cloneDoc(doc: InkDocument): InkDocument {
  return structuredClone(doc);
}

function makeStroke(id: string, x: number): Stroke {
  return { id, tool: "pen", color: "#000000", size: 2, pts: [x, 10, 0.5, x + 15, 25, 0.5] };
}

export class SimWorld {
  readonly devices: SimDevice[];
  readonly payload: string;
  /** Latest authored copy of every file per device (ground truth for quiescence). */
  private readonly authored = new Map<string, string>();
  /** Ground-truth saved stroke IDs and causally erased stroke IDs across the cluster. */
  readonly allSavedStrokes = new Set<string>();
  readonly allErasedStrokes = new Set<string>();
  /** Tracks any violation of P2/P5/P6 observed mid-run. */
  readonly violations: string[] = [];

  constructor(deviceCount: number) {
    const legacy = emptyDocument();
    legacy.pages = [blankPage("p1"), blankPage("p2")];
    this.payload = legacyPayload(legacy, "sim12345");
    this.devices = [];
    for (let i = 0; i < deviceCount; i++) {
      const id = `dev${i + 1}abcd`;
      const clock = new DotClock(id);
      const doc = cloneDoc(legacy);
      const writer = DevicePagesWriter.fresh(id, clock, doc);
      this.devices.push({
        id,
        clock,
        files: new Map(),
        doc,
        lastCleanDoc: cloneDoc(legacy),
        writer,
        dirtyPages: new Set(),
        hold: {
          locked: false,
          lockReason: null,
          arrivingPages: new Set(),
          newerPages: new Set(),
          items: [],
          pendingCount: 0,
        },
        savedStrokes: new Set(),
        erasedStrokes: new Set(),
      });
    }
  }

  step(ev: SimEvent): void {
    switch (ev.kind) {
      case "draw": {
        const d = this.devices[ev.device];
        if (d.hold.locked || d.doc.pages.length === 0) return;
        const page = d.doc.pages[ev.pageIdx % d.doc.pages.length];
        const id = d.clock.next();
        page.strokes.push(makeStroke(id, ev.x));
        if (d.dirtyPages) d.dirtyPages.add(page.id);
        break;
      }
      case "erase": {
        const d = this.devices[ev.device];
        if (d.hold.locked || d.doc.pages.length === 0) return;
        const page = d.doc.pages[ev.pageIdx % d.doc.pages.length];
        if (page.strokes.length === 0) return;
        const removed = page.strokes.pop()!;
        d.erasedStrokes.add(removed.id);
        if (d.dirtyPages) d.dirtyPages.add(page.id);
        break;
      }
      case "add-page": {
        const d = this.devices[ev.device];
        if (d.hold.locked) return;
        const pageId = d.clock.next();
        d.doc.pages.push(blankPage(pageId));
        d.dirtyPages = null;
        break;
      }
      case "bookmark": {
        const d = this.devices[ev.device];
        if (d.hold.locked || d.doc.pages.length === 0) return;
        const page = d.doc.pages[ev.pageIdx % d.doc.pages.length];
        if (page.bookmarked) delete page.bookmarked;
        else page.bookmarked = true;
        if (d.dirtyPages) d.dirtyPages.add(page.id);
        break;
      }
      case "title": {
        const d = this.devices[ev.device];
        if (d.hold.locked || d.doc.pages.length === 0) return;
        const page = d.doc.pages[ev.pageIdx % d.doc.pages.length];
        page.title = ev.title;
        if (d.dirtyPages) d.dirtyPages.add(page.id);
        break;
      }
      case "save": {
        this.saveDevice(ev.device, ev.failAt);
        break;
      }
      case "reload": {
        this.reloadDevice(ev.device);
        break;
      }
      case "deliver": {
        const from = this.devices[ev.from];
        const to = this.devices[ev.to];
        if (ev.from === ev.to) return;
        const ownFiles = [...from.files.entries()].filter(([n]) => n.includes(`.${from.id}.md`));
        if (ownFiles.length === 0) return;
        const target = ev.name ? ownFiles.find(([n]) => n === ev.name) : ownFiles[0];
        if (!target) return;
        const [name, text] = target;
        const delivered = ev.torn ? text.slice(0, Math.max(1, Math.floor(text.length / 2))) : text;
        to.files.set(name, delivered);
        break;
      }
      case "conflict-copy": {
        const from = this.devices[ev.from];
        const to = this.devices[ev.to];
        const pageFile = [...from.files.entries()].find(
          ([n]) => !n.startsWith("_meta.") && n.includes(`.${from.id}.md`),
        );
        if (!pageFile) return;
        const [name, text] = pageFile;
        const conflictName = name.replace(/\.md$/, ".sync-conflict-20261209-120000-sim.md");
        to.files.set(conflictName, text);
        break;
      }
      case "evict": {
        const d = this.devices[ev.device];
        const peerFile = [...d.files.keys()].find((n) => !n.includes(`.${d.id}.md`));
        if (peerFile) d.files.set(peerFile, "");
        break;
      }
    }
  }

  saveDevice(idx: number, failAt?: number): boolean {
    const d = this.devices[idx];
    if (!d.writer || d.hold.locked) return false;
    const attempted = d.dirtyPages ? new Set(d.dirtyPages) : null;
    d.dirtyPages = new Set();
    const writes = d.writer.save(d.doc, attempted);
    if (writes.length === 0) return true;

    const written = new Set<string>();
    for (let i = 0; i < writes.length; i++) {
      if (failAt !== undefined && i === failAt) {
        d.writer.unwritten(written);
        d.dirtyPages = dirtyAfterSave(d.dirtyPages, attempted, false);
        return false;
      }
      const { name, text } = writes[i];
      d.files.set(name, text);
      this.authored.set(name, text);
      written.add(name);
    }
    d.writer.commit(written);
    d.dirtyPages = dirtyAfterSave(d.dirtyPages, attempted, true);
    d.lastCleanDoc = cloneDoc(d.doc);
    for (const p of d.doc.pages) {
      for (const s of p.strokes) {
        d.savedStrokes.add(s.id);
        this.allSavedStrokes.add(s.id);
      }
    }
    for (const id of d.erasedStrokes) this.allErasedStrokes.add(id);
    return true;
  }

  reloadDevice(idx: number): void {
    const d = this.devices[idx];
    const hadDirty = hasDirtyPages(d.dirtyPages);
    const preDoc = cloneDoc(d.doc);
    const load = readDevicePagesNotebook(this.payload, d.files);
    const hold = computeSyncHold(load, d.id);
    d.hold = hold;

    // P6 check: remote-only missing/stale/unlisted/conflict must NEVER whole-lock.
    if (hold.locked && hold.lockReason === "own-files") {
      // Only valid if this device's own file was actually missing/stale/unreadable.
      const ownBroken =
        load.unreadable.some((n) => n.includes(`.${d.id}.md`)) ||
        load.sources.metas.some((m) => m.device === d.id && load.missing.some((p) => m.files[p]));
      if (!ownBroken) {
        this.violations.push(`P6 false lock on ${d.id}`);
      }
    }

    if (hadDirty) {
      const merged = mergeUnsavedOntoLoad(d.lastCleanDoc, preDoc, load.doc);
      d.doc = merged.doc;
      d.lastCleanDoc = cloneDoc(load.doc);
      if (d.dirtyPages) {
        for (const p of merged.dirtyPages) d.dirtyPages.add(p);
      }
    } else {
      d.doc = load.doc;
      d.lastCleanDoc = cloneDoc(load.doc);
    }

    // P5 check: a non-empty notebook must never collapse to 0 pages.
    if (d.doc.pages.length === 0) {
      this.violations.push(`P5 empty notebook on ${d.id}`);
    }

    d.writer = hold.locked
      ? null
      : DevicePagesWriter.fromRead(
          d.id,
          d.clock,
          load.doc,
          load.sources,
          load.union,
          !load.syncing && load.conflicts.length === 0,
        );
  }

  /** Flush all dirty local work, deliver all authored files cleanly, and converge all devices. */
  quiesce(): void {
    // 1. Save any pending dirty work on every device (with retries succeeding).
    for (let i = 0; i < this.devices.length; i++) {
      this.saveDevice(i);
    }
    // 2. Deliver every latest authored file to every device (repairing any torn/evicted copies).
    for (const d of this.devices) {
      for (const [name, text] of this.authored) {
        d.files.set(name, text);
      }
    }
    // 3. Reload every device, save any merged dirty work, re-deliver, and reload once more.
    for (let round = 0; round < 2; round++) {
      for (let i = 0; i < this.devices.length; i++) {
        this.reloadDevice(i);
        if (hasDirtyPages(this.devices[i].dirtyPages)) {
          this.saveDevice(i);
        }
      }
      for (const d of this.devices) {
        for (const [name, text] of this.authored) {
          d.files.set(name, text);
        }
      }
    }
    for (let i = 0; i < this.devices.length; i++) {
      this.reloadDevice(i);
    }
  }
}

export function generateEvents(
  seed: number,
  deviceCount: number,
  steps: number,
  profile: SyncProfile,
): SimEvent[] {
  const rng = mulberry32(seed);
  const events: SimEvent[] = [];
  for (let s = 0; s < steps; s++) {
    const r = rng();
    const device = Math.floor(rng() * deviceCount);
    const peer = (device + 1 + Math.floor(rng() * (deviceCount - 1))) % deviceCount;
    if (r < 0.28) {
      events.push({
        kind: "draw",
        device,
        pageIdx: Math.floor(rng() * 4),
        x: Math.floor(rng() * 300),
      });
    } else if (r < 0.36) {
      events.push({ kind: "erase", device, pageIdx: Math.floor(rng() * 4) });
    } else if (r < 0.42) {
      events.push({ kind: "add-page", device });
    } else if (r < 0.47) {
      events.push({ kind: "bookmark", device, pageIdx: Math.floor(rng() * 3) });
    } else if (r < 0.52) {
      events.push({ kind: "title", device, pageIdx: Math.floor(rng() * 3), title: `T${s}` });
    } else if (r < 0.68) {
      const failChance = profile === "gdrive" || profile === "adversarial" ? 0.25 : 0.08;
      const failAt = rng() < failChance ? 0 : undefined;
      events.push({ kind: "save", device, ...(failAt !== undefined ? { failAt } : {}) });
    } else if (r < 0.8) {
      const tornChance = profile === "adversarial" || profile === "gdrive" ? 0.2 : 0.05;
      events.push({ kind: "deliver", from: device, to: peer, torn: rng() < tornChance });
    } else if (r < 0.9) {
      events.push({ kind: "reload", device });
    } else if (
      r < 0.95 &&
      (profile === "syncthing" || profile === "icloud" || profile === "adversarial")
    ) {
      events.push({ kind: "conflict-copy", from: device, to: peer });
    } else {
      events.push({ kind: "evict", device });
    }
  }
  return events;
}

/** Run a scenario and return the first property violation, or `null` if all P1–P7 hold. */
export function checkScenario(deviceCount: number, events: readonly SimEvent[]): string | null {
  const world = new SimWorld(deviceCount);
  for (const ev of events) world.step(ev);
  world.quiesce();

  if (world.violations.length > 0) return world.violations[0];

  // P6: after quiescence, every device must be unlocked.
  for (const d of world.devices) {
    if (d.hold.locked)
      return `P6 device ${d.id} still locked after quiescence (${d.hold.lockReason})`;
  }

  // P3: Strong Eventual Consistency — identical page IDs, stroke IDs, and titles across all devices.
  const canonical = (doc: InkDocument): string =>
    JSON.stringify(
      doc.pages.map((p) => ({
        id: p.id,
        title: p.title ?? null,
        bookmarked: p.bookmarked ?? false,
        strokes: p.strokes.map((s) => s.id).sort(),
      })),
    );
  const ref = canonical(world.devices[0].doc);
  for (let i = 1; i < world.devices.length; i++) {
    const other = canonical(world.devices[i].doc);
    if (other !== ref) return `P3 divergence between dev0 and dev${i}`;
  }

  // P1 & P4: every saved stroke not erased must exist; no erased stroke may resurrect.
  const finalStrokes = new Set<string>();
  for (const p of world.devices[0].doc.pages) {
    for (const s of p.strokes) finalStrokes.add(s.id);
  }
  for (const id of world.allSavedStrokes) {
    if (!world.allErasedStrokes.has(id) && !finalStrokes.has(id)) {
      return `P1 lost saved stroke ${id}`;
    }
  }
  for (const id of world.allErasedStrokes) {
    if (finalStrokes.has(id)) {
      return `P4 resurrected erased stroke ${id}`;
    }
  }

  // P7: Idempotence — saving twice with no edits writes 0 files on the second save.
  for (const d of world.devices) {
    if (!d.writer) continue;
    d.writer.save(d.doc, new Set());
    const extra = d.writer.save(d.doc, new Set());
    if (extra.length > 0) return `P7 self-churn on ${d.id}: wrote ${extra.length} files`;
  }

  return null;
}
