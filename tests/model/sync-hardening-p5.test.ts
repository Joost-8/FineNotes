import { describe, expect, it } from "vitest";
import {
  SyncEventRing,
  anonymizePath,
  buildSyncDiagnostics,
} from "../../src/model/sync-diagnostics";

describe("sync-diagnostics", () => {
  it("caps ring buffer at limit and preserves order", () => {
    const ring = new SyncEventRing(3);
    ring.push("open", "a", 10, 1000);
    ring.push("save-start", "b", undefined, 2000);
    ring.push("save-ok", "c", 15, 3000);
    ring.push("reread", "d", 5, 4000);
    const snap = ring.snapshot();
    expect(snap.map((e) => e.kind)).toEqual(["save-start", "save-ok", "reread"]);
  });

  it("anonymizes notebook paths and omits private user content", () => {
    const secretPath = "Private/Medical/Diagnosis 2026.notebook.md";
    const ring = new SyncEventRing();
    ring.push("save-fail", "transient lock", 42, 1700000000000);

    const report = buildSyncDiagnostics({
      version: "3.1.0",
      platform: "ipad",
      deviceId: "ipad1111",
      notebookPath: secretPath,
      notebookId: "abcd1234",
      format: "device-pages",
      guardLocked: false,
      hold: {
        locked: false,
        lockReason: null,
        arrivingPages: new Set(["p26"]),
        newerPages: new Set(),
        items: [{ pageId: "p26", kind: "missing", devices: ["mac22222"], fileNames: [] }],
        pendingCount: 1,
      },
      load: null,
      watermark: {
        deviceId: "ipad1111",
        installNonce: "n1",
        maxRev: 4,
        maxDot: 12,
        updatedAt: 1700000000000,
      },
      events: ring.snapshot(),
    });

    expect(report).not.toContain("Private");
    expect(report).not.toContain("Medical");
    expect(report).not.toContain("Diagnosis");
    expect(report).toContain(anonymizePath(secretPath));
    expect(report).toContain("missing: page `p26` (mac22222)");
    expect(report).toContain("`save-fail` — transient lock · 42ms");
  });
});
