/**
 * `src/model/sticker-shelf.ts` — the sticker picker's Favourites and Recent.
 */

import { describe, expect, it } from "vitest";
import {
  FAVOURITE_STICKERS_MAX,
  RECENT_STICKERS_MAX,
  builtinRef,
  fileRef,
  parseStickerRef,
  stickerBaseName,
  stickerRefsOf,
  toggledFavourite,
  withRecentSticker,
} from "../../src/model/sticker-shelf";

describe("sticker refs", () => {
  it("names a built-in sticker and a file, and reads them back", () => {
    expect(builtinRef("arrow-curve")).toBe("builtin:arrow-curve");
    expect(fileRef("Stickers/Travel/plane.png")).toBe("file:Stickers/Travel/plane.png");
    expect(parseStickerRef("builtin:arrow-curve")).toEqual({ kind: "builtin", id: "arrow-curve" });
    expect(parseStickerRef("file:a/b:c.png")).toEqual({ kind: "file", path: "a/b:c.png" });
  });

  it("refuses what is not a ref", () => {
    for (const bad of ["", "builtin:", "file:", "arrow", "url:x"]) {
      expect(parseStickerRef(bad)).toBeNull();
    }
  });
});

describe("a stored shelf", () => {
  it("keeps valid refs in order, once each, up to the limit", () => {
    const raw = ["builtin:a", 3, "file:x.png", "builtin:a", "nope", null, "builtin:b"];
    expect(stickerRefsOf(raw, 10)).toEqual(["builtin:a", "file:x.png", "builtin:b"]);
    expect(stickerRefsOf(raw, 2)).toEqual(["builtin:a", "file:x.png"]);
  });

  it("reads anything that is not a list as empty", () => {
    expect(stickerRefsOf(undefined, 10)).toEqual([]);
    expect(stickerRefsOf("builtin:a", 10)).toEqual([]);
    expect(stickerRefsOf({ 0: "builtin:a" }, 10)).toEqual([]);
  });
});

describe("Recent", () => {
  it("puts the sticker placed first, once", () => {
    expect(withRecentSticker([], "builtin:a")).toEqual(["builtin:a"]);
    expect(withRecentSticker(["builtin:a", "builtin:b"], "builtin:b")).toEqual([
      "builtin:b",
      "builtin:a",
    ]);
  });

  it("drops the oldest past the limit", () => {
    let recent: string[] = [];
    for (let i = 0; i < RECENT_STICKERS_MAX + 3; i++) {
      recent = withRecentSticker(recent, builtinRef(`s${i}`));
    }
    expect(recent).toHaveLength(RECENT_STICKERS_MAX);
    expect(recent[0]).toBe(builtinRef(`s${RECENT_STICKERS_MAX + 2}`));
    expect(recent).not.toContain(builtinRef("s0"));
  });

  it("leaves the list it was given alone", () => {
    const recent = ["builtin:a"];
    withRecentSticker(recent, "builtin:b");
    expect(recent).toEqual(["builtin:a"]);
  });
});

describe("Favourites", () => {
  it("adds a sticker first, and a second hold takes it out", () => {
    const one = toggledFavourite(["file:x.png"], "builtin:a");
    expect(one).toEqual(["builtin:a", "file:x.png"]);
    expect(toggledFavourite(one, "builtin:a")).toEqual(["file:x.png"]);
  });

  it("stays within its limit", () => {
    const full = Array.from({ length: FAVOURITE_STICKERS_MAX }, (_, i) => builtinRef(`s${i}`));
    const more = toggledFavourite(full, "builtin:new");
    expect(more).toHaveLength(FAVOURITE_STICKERS_MAX);
    expect(more[0]).toBe("builtin:new");
  });
});

describe("stickerBaseName", () => {
  it("drops the extension the bytes will decide", () => {
    expect(stickerBaseName("IMG_1234.HEIC")).toBe("IMG_1234");
    expect(stickerBaseName("beach.day.jpg")).toBe("beach.day");
  });

  it("keeps a name with no extension, and never starts with a dot (Obsidian hides those)", () => {
    expect(stickerBaseName("image")).toBe("image");
    expect(stickerBaseName(".hidden")).toBe("hidden");
  });

  it("cleans what Home would not accept in a typed name", () => {
    expect(stickerBaseName("a/b:c.png")).toBe(stickerBaseName("a b c.png"));
  });

  it("falls back to Sticker when nothing is left", () => {
    expect(stickerBaseName(".png")).toBe("png");
    expect(stickerBaseName("   .png")).toBe("Sticker");
    expect(stickerBaseName("")).toBe("Sticker");
  });
});
