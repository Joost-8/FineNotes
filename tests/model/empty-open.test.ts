import { describe, expect, it } from "vitest";
import {
  EMPTY_QUIET_MS,
  type EmptyFileFacts,
  judgeEmptyFile,
  nextLookDelay,
  readWhole,
} from "../../src/model/empty-open";

const NOW = 1_800_000_000_000;

/** A plain empty file, left alone for a minute. */
function facts(over: Partial<EmptyFileFacts> = {}): EmptyFileFacts {
  const mtime = over.mtime ?? NOW - 60_000;
  return {
    text: "",
    bytesOnDisk: 0,
    mtime,
    ctime: mtime,
    mtimeBefore: mtime,
    now: NOW,
    last: false,
    strayPages: false,
    backedUp: false,
    journal: [],
    ...over,
  };
}

describe("readWhole", () => {
  it("compares the text's UTF-8 bytes with the file's size", () => {
    expect(readWhole("", 0)).toBe(true);
    expect(readWhole("\n\n", 2)).toBe(true);
    expect(readWhole("\u00a0", 2)).toBe(true);
    expect(readWhole("", 530)).toBe(false);
  });
});

describe("judgeEmptyFile (FineNotes#645)", () => {
  it("opens an empty file that nobody is writing", () => {
    expect(judgeEmptyFile(facts())).toBe("open");
    expect(judgeEmptyFile(facts({ text: "\n", bytesOnDisk: 1 }))).toBe("open");
  });

  it("waits while the file changed a moment ago, until the last look", () => {
    const fresh = { mtime: NOW - EMPTY_QUIET_MS + 1 };
    expect(judgeEmptyFile(facts(fresh))).toBe("wait");
    expect(judgeEmptyFile(facts({ ...fresh, last: true }))).toBe("open");
  });

  it("goes by the last look when the time is unknown or ahead of this clock", () => {
    for (const mtime of [0, NOW + 3_600_000]) {
      expect(judgeEmptyFile(facts({ mtime }))).toBe("wait");
      expect(judgeEmptyFile(facts({ mtime, last: true }))).toBe("open");
    }
  });

  it("never opens a file that changed since the look before", () => {
    const changed = { mtimeBefore: NOW - 90_000 };
    expect(judgeEmptyFile(facts(changed))).toBe("wait");
    expect(judgeEmptyFile(facts({ ...changed, last: true }))).toBe("held");
  });

  it.each<[string, Partial<EmptyFileFacts>]>([
    ["a placeholder: bytes on disk, none read", { bytesOnDisk: 530 }],
    ["blank text shorter than the file", { text: "\n", bytesOnDisk: 530 }],
    ["a file that is gone", { bytesOnDisk: -1 }],
    ["text after all", { text: "Prose", bytesOnDisk: 5 }],
    ["page files no notebook names", { strayPages: true }],
    ["a notebook this device backed up", { backedUp: true }],
    ["one whose backups cannot be looked up", { backedUp: null }],
    ["a file emptied after it was made", { ctime: NOW - 3_600_000 }],
    ["ink from before the file was emptied", { journal: [NOW - 120_000] }],
    ["the same, beside newer ink", { journal: [NOW - 1000, NOW - 120_000] }],
  ])("keeps holding %s", (_what, over) => {
    expect(judgeEmptyFile(facts(over))).toBe("held");
    expect(judgeEmptyFile(facts({ ...over, last: true }))).toBe("held");
  });

  it("opens a copy older than its own making, or one of unknown age", () => {
    expect(judgeEmptyFile(facts({ ctime: NOW - 1000 }))).toBe("open");
    expect(judgeEmptyFile(facts({ ctime: 0 }))).toBe("open");
  });

  it("opens an empty notebook written on here whose ink was never saved", () => {
    expect(judgeEmptyFile(facts({ journal: [NOW - 1000] }))).toBe("open");
  });
});

describe("nextLookDelay", () => {
  it("looks as soon as the file has been quiet long enough, never later than planned", () => {
    expect(nextLookDelay(10_000, NOW - 9_500, NOW)).toBe(550);
    expect(nextLookDelay(3000, NOW - 1000, NOW)).toBe(3000);
    expect(nextLookDelay(3000, NOW - 60_000, NOW)).toBe(3000);
    expect(nextLookDelay(3000, 0, NOW)).toBe(3000);
  });
});
