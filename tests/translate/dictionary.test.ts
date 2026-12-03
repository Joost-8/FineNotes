import { describe, expect, it } from "vitest";
import {
  DictionaryPack,
  dictionaryAsset,
  dictionaryKey,
  dictionaryOfFolder,
  dictionaryLanguage,
  isLookupText,
  meanings,
} from "../../src/translate/dictionary";

const S = "\u001f";

function pack(lines: string[][]): DictionaryPack {
  const body = lines
    .map((l) => l.join("\t"))
    .sort((a, b) => {
      const ka = a.slice(0, a.indexOf("\t"));
      const kb = b.slice(0, b.indexOf("\t"));
      return ka < kb ? -1 : ka > kb ? 1 : 0;
    });
  const made = DictionaryPack.parse(["#finenotes-dictionary 1 nl", ...body].join("\n"));
  if (!made) throw new Error("not a pack");
  return made;
}

const NL = pack([
  ["huis", "huis", "noun", `house${S}home`, ""],
  ["huizen", "huizen", "noun", "plural of huis", "huis"],
  ["lopen", "lopen", "verb", `to walk${S}to run (of a machine)`, ""],
  ["liep", "liep", "verb", "singular past indicative of lopen", "lopen"],
  ["ik", "ik", "pron", "I", ""],
  ["éénmaal", "éénmaal", "adv", "once", ""],
  ["ten minste", "ten minste", "adv", "at least", ""],
  ["zijn", "zijn", "verb", "to be", ""],
  ["zijn", "zijn", "det", "his", ""],
]);

describe("dictionaryKey", () => {
  it("drops the punctuation a selection drags along, and case", () => {
    expect(dictionaryKey("  Huis, ")).toBe("huis");
    expect(dictionaryKey("“Lopen”.")).toBe("lopen");
    expect(dictionaryKey("ten   Minste")).toBe("ten minste");
  });

  it("joins decomposed accents", () => {
    expect(dictionaryKey("éénmaal")).toBe("éénmaal");
  });
});

describe("isLookupText", () => {
  it("takes a word or a short phrase, not a sentence", () => {
    expect(isLookupText("huis")).toBe(true);
    expect(isLookupText("ten minste")).toBe(true);
    expect(isLookupText("ik loop naar huis")).toBe(false);
    expect(isLookupText(" ... ")).toBe(false);
  });
});

describe("DictionaryPack", () => {
  it("refuses text that is not a pack", () => {
    expect(DictionaryPack.parse("huis\thuis\tnoun\thouse")).toBeNull();
    expect(DictionaryPack.parse("")).toBeNull();
  });

  it("reads its language and size", () => {
    expect(NL.lang).toBe("nl");
    expect(NL.size).toBe(9);
  });

  it("finds every line of a word, and nothing for one it lacks", () => {
    expect(NL.lines("zijn").map((l) => l.pos)).toEqual(["verb", "det"]);
    expect(NL.lines("Huis")[0].glosses).toEqual(["house", "home"]);
    expect(NL.lines("auto")).toEqual([]);
    expect(NL.lines("")).toEqual([]);
  });

  it("finds the first and the last word", () => {
    expect(NL.lines("huis")).toHaveLength(1);
    expect(NL.lines("éénmaal")[0].glosses).toEqual(["once"]);
  });

  it("reads a pack written with Windows line ends", () => {
    const crlf = DictionaryPack.parse("#finenotes-dictionary 1 en\r\na\ta\tdet\tone\t\r\n");
    expect(crlf?.lang).toBe("en");
    expect(crlf?.lines("a")[0]).toEqual({ word: "a", pos: "det", glosses: ["one"], lemma: null });
  });
});

describe("meanings", () => {
  it("lists a word's own glosses", () => {
    expect(meanings(NL, "huis")).toEqual([
      { pos: "noun", gloss: "house" },
      { pos: "noun", gloss: "home" },
    ]);
  });

  it("follows an inflected form to its dictionary form, once", () => {
    expect(meanings(NL, "liep")).toEqual([
      { pos: "verb", gloss: "singular past indicative of lopen" },
      { pos: "verb", gloss: "to walk" },
      { pos: "verb", gloss: "to run (of a machine)" },
    ]);
  });

  it("stops at max", () => {
    expect(meanings(NL, "liep", 2)).toHaveLength(2);
  });

  it("finds nothing for an unknown word", () => {
    expect(meanings(NL, "auto")).toEqual([]);
  });
});

describe("dictionaryAsset", () => {
  const catalog = [
    ["nl", "nl.dict.gz", 1234, "ab".repeat(32), 10, 5000],
    ["zh", "zh.dict.gz", 999, "cd".repeat(32), 9, 4000],
  ] as const;

  it("is one file in its own folder beside the translation models", () => {
    const asset = dictionaryAsset("nl", "Dutch dictionary", "meanings", catalog);
    expect(asset?.id).toBe("dictionary-nl");
    expect(asset?.folder).toBe("translation/dictionary-nl");
    expect(asset?.files).toEqual([
      {
        name: "words.dict.gz",
        url: expect.stringMatching(/\/dictionary-1\/nl\.dict\.gz$/),
        bytes: 1234,
        sha256: "ab".repeat(32),
      },
    ]);
  });

  it("serves both Chinese scripts from one pack, and none for a language without", () => {
    expect(dictionaryAsset("zh-Hant", "", "", catalog)?.id).toBe("dictionary-zh");
    expect(dictionaryAsset("fr", "", "", catalog)).toBeNull();
  });

  it("knows its folder again", () => {
    expect(dictionaryOfFolder("dictionary-nl", catalog)).toBe("nl");
    expect(dictionaryOfFolder("dictionary-fr", catalog)).toBeNull();
    expect(dictionaryOfFolder("nl-en", catalog)).toBeNull();
  });
});

describe("dictionaryLanguage", () => {
  it("puts both Chinese scripts in one pack", () => {
    expect(dictionaryLanguage("zh-Hans")).toBe("zh");
    expect(dictionaryLanguage("zh-Hant")).toBe("zh");
    expect(dictionaryLanguage("nl")).toBe("nl");
  });
});
