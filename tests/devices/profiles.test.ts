import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { DEVICE_PROFILES, profileFor } from "../../src/devices";
import {
  type DeviceProfile,
  EINK_TRAITS,
  NORMAL_TRAITS,
  findProfile,
  modelKey,
  traitsFor,
} from "../../src/devices/profile";

const DIR = path.resolve(__dirname, "../../src/devices");

describe("device traits", () => {
  it("are the normal ones off e-ink and the e-ink ones on it", () => {
    expect(traitsFor(false, null)).toEqual(NORMAL_TRAITS);
    expect(traitsFor(true, null)).toEqual(EINK_TRAITS);
    expect(NORMAL_TRAITS).toEqual({
      stillMotion: false,
      drawAhead: true,
      panelPaper: false,
      greyWarnings: false,
    });
    expect(EINK_TRAITS).toEqual({
      stillMotion: true,
      drawAhead: false,
      panelPaper: true,
      greyWarnings: true,
    });
  });

  it("take a device's own traits only while drawing for its kind of screen", () => {
    const eink: DeviceProfile = {
      id: "t",
      name: "T",
      maintainer: "someone",
      screen: "eink",
      matches: () => true,
      traits: { drawAhead: true },
    };
    expect(traitsFor(true, eink)).toEqual({ ...EINK_TRAITS, drawAhead: true });
    // E-ink screen switched off on an e-ink tablet: nothing of its own.
    expect(traitsFor(false, eink)).toEqual(NORMAL_TRAITS);
    const lcd: DeviceProfile = { ...eink, screen: "lcd", traits: { stillMotion: true } };
    expect(traitsFor(false, lcd)).toEqual({ ...NORMAL_TRAITS, stillMotion: true });
    expect(traitsFor(true, lcd)).toEqual(EINK_TRAITS);
  });

  it("cannot be changed by whoever holds them", () => {
    expect(Object.isFrozen(traitsFor(true, null))).toBe(true);
    expect(Object.isFrozen(NORMAL_TRAITS)).toBe(true);
    expect(Object.isFrozen(EINK_TRAITS)).toBe(true);
  });
});

describe("finding a device's profile", () => {
  it("compares the model trimmed and in lower case, and finds none for no model", () => {
    expect(modelKey("  Viwoods AiPaper Mini ")).toBe("viwoods aipaper mini");
    expect(findProfile(DEVICE_PROFILES, "")).toBeNull();
    expect(findProfile(DEVICE_PROFILES, null)).toBeNull();
    expect(profileFor(undefined)).toBeNull();
  });

  it("knows a Boox and a Viwoods, and not a phone or another tablet", () => {
    expect(profileFor("NoteAir3C")?.id).toBe("boox");
    expect(profileFor("Viwoods AiPaper Mini")?.id).toBe("viwoods");
    expect(profileFor("VIWOODS AiPaper")?.id).toBe("viwoods");
    for (const model of ["Redmi Note 12", "SM-X710", "Pixel Tablet", "Viwoodsy"]) {
      expect(profileFor(model), model).toBeNull();
    }
  });

  it("takes the first profile that matches", () => {
    const a: DeviceProfile = {
      id: "a",
      name: "A",
      maintainer: "x",
      screen: "eink",
      matches: () => true,
    };
    const b: DeviceProfile = { ...a, id: "b" };
    expect(findProfile([a, b], "anything")?.id).toBe("a");
  });
});

describe("every device profile", () => {
  it("has a unique id, a name, a maintainer and a kind of screen", () => {
    const ids = DEVICE_PROFILES.map((profile) => profile.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const profile of DEVICE_PROFILES) {
      expect(profile.id, profile.name).toMatch(/^[a-z][a-z0-9-]*$/);
      expect(profile.name.length, profile.id).toBeGreaterThan(0);
      expect(profile.maintainer, profile.id).toMatch(/^[A-Za-z0-9-]+$/);
      expect(["eink", "lcd"]).toContain(profile.screen);
    }
  });

  it("names only traits that exist", () => {
    const known = Object.keys(NORMAL_TRAITS);
    for (const profile of DEVICE_PROFILES) {
      for (const key of Object.keys(profile.traits ?? {})) expect(known, profile.id).toContain(key);
    }
  });

  it("is listed in index.ts, one file each", () => {
    const files = readdirSync(DIR).filter(
      (name) => name.endsWith(".ts") && name !== "index.ts" && name !== "profile.ts",
    );
    expect(files.length).toBe(DEVICE_PROFILES.length);
    const index = readFileSync(path.join(DIR, "index.ts"), "utf8");
    for (const file of files) expect(index, file).toContain(`"./${file.replace(/\.ts$/, "")}"`);
  });

  it("is pure: imports nothing but its own folder", () => {
    for (const file of readdirSync(DIR).filter((name) => name.endsWith(".ts"))) {
      const text = readFileSync(path.join(DIR, file), "utf8");
      for (const [, from] of text.matchAll(/from\s+"([^"]+)"/g)) {
        expect(from, `${file} imports ${from}`).toMatch(/^\.\/[a-z-]+$/);
      }
      expect(text, file).not.toMatch(/\b(document|window|navigator|requestUrl|fetch)\b\s*[.(]/);
    }
  });
});
