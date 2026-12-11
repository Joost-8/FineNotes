import { describe, expect, it } from "vitest";
import {
  advanceWatermark,
  checkDeviceIdentity,
  type DeviceWatermark,
} from "../../src/model/device-identity";
import { planDeltaSync, type SyncManifestEntry } from "../../src/model/sync-transport";

describe("device-identity collision & rollback guard", () => {
  const base: DeviceWatermark = {
    deviceId: "ipad1111",
    installNonce: "nonce-a",
    maxRev: 5,
    maxDot: 40,
    updatedAt: 1000,
  };

  it("returns ok when disk matches local watermark or local is null", () => {
    expect(checkDeviceIdentity(null, { maxRev: 5, maxDot: 40, nonce: "nonce-a" })).toEqual({
      kind: "ok",
    });
    expect(checkDeviceIdentity(base, { maxRev: 5, maxDot: 40, nonce: "nonce-a" })).toEqual({
      kind: "ok",
    });
  });

  it("detects device-id collision on nonce mismatch or disk ahead and rotates deviceId", () => {
    const byNonce = checkDeviceIdentity(base, { maxRev: 5, maxDot: 40, nonce: "nonce-b" });
    expect(byNonce.kind).toBe("collision");
    if (byNonce.kind === "collision") {
      expect(byNonce.reason).toBe("nonce-mismatch");
      expect(byNonce.nextDeviceId).not.toBe("ipad1111");
    }

    const byRev = checkDeviceIdentity(base, { maxRev: 6, maxDot: 40, nonce: "nonce-a" });
    expect(byRev.kind).toBe("collision");
    if (byRev.kind === "collision") {
      expect(byRev.reason).toBe("disk-ahead");
      expect(byRev.nextDeviceId).not.toBe("ipad1111");
    }
  });

  it("detects backup rollback when disk rev/dot went backwards or vanished", () => {
    const rolled = checkDeviceIdentity(base, { maxRev: 2, maxDot: 15, nonce: "nonce-a" });
    expect(rolled).toEqual({
      kind: "rollback",
      minNextRev: 6,
      minNextDot: 41,
      diskRev: 2,
      localRev: 5,
    });

    const wiped = checkDeviceIdentity(base, null);
    expect(wiped).toEqual({
      kind: "rollback",
      minNextRev: 6,
      minNextDot: 41,
      diskRev: 0,
      localRev: 5,
    });
  });

  it("advances watermarks monotonically", () => {
    const next = advanceWatermark(base, "ipad1111", "nonce-a", 3, 50, 2000);
    expect(next.maxRev).toBe(5);
    expect(next.maxDot).toBe(50);
    expect(next.installNonce).toBe("nonce-a");

    const rotated = advanceWatermark(base, "ipad2222", "nonce-c", 1, 1, 3000);
    expect(rotated.deviceId).toBe("ipad2222");
    expect(rotated.maxRev).toBe(1);
    expect(rotated.installNonce).toBe("nonce-c");
  });
});

describe("sync-transport planDeltaSync", () => {
  it("computes single-writer push and peer pull sets without pulling own older rev", () => {
    const local = new Map<string, SyncManifestEntry>([
      ["p1.ipad.md", { name: "p1.ipad.md", device: "ipad", rev: 3, hash: "h3" }],
      ["p2.ipad.md", { name: "p2.ipad.md", device: "ipad", rev: 1, hash: "h1" }],
      ["p1.mac.md", { name: "p1.mac.md", device: "mac", rev: 1, hash: "m1" }],
    ]);
    const remote = new Map<string, SyncManifestEntry>([
      ["p1.ipad.md", { name: "p1.ipad.md", device: "ipad", rev: 2, hash: "h2" }],
      ["p2.ipad.md", { name: "p2.ipad.md", device: "ipad", rev: 1, hash: "h1" }],
      ["p1.mac.md", { name: "p1.mac.md", device: "mac", rev: 2, hash: "m2" }],
      ["p3.mac.md", { name: "p3.mac.md", device: "mac", rev: 1, hash: "m3" }],
    ]);

    const plan = planDeltaSync("ipad", local, remote);
    expect(plan.push).toEqual(["p1.ipad.md"]);
    expect(plan.pull).toEqual(["p1.mac.md", "p3.mac.md"]);
  });
});
