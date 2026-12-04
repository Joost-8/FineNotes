import { gunzipSync, gzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import {
  ChunkedDictionary,
  DictionaryPack,
  FILE_MAGIC,
  dictionaryAsset,
  dictionaryKey,
  dictionaryOfFolder,
  dictionaryLanguage,
  isLookupText,
  meanings,
} from "../../src/translate/dictionary";
import { chunkedFile, sortLines } from "../../scripts/dictionary-pack.mjs";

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

const NL_LINES = [
  ["huis", "huis", "noun", `house${S}home`, ""],
  ["huizen", "huizen", "noun", "plural of huis", "huis"],
  ["lopen", "lopen", "verb", `to walk${S}to run (of a machine)`, ""],
  ["liep", "liep", "verb", "singular past indicative of lopen", "lopen"],
  ["ik", "ik", "pron", "I", ""],
  ["éénmaal", "éénmaal", "adv", "once", ""],
  ["ten minste", "ten minste", "adv", "at least", ""],
  ["zijn", "zijn", "verb", "to be", ""],
  ["zijn", "zijn", "det", "his", ""],
];
const NL = pack(NL_LINES);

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
    expect(NL.linesOfKey("zijn").map((l) => l.pos)).toEqual(["verb", "det"]);
    expect(NL.linesOfKey(dictionaryKey("Huis"))[0].glosses).toEqual(["house", "home"]);
    expect(NL.linesOfKey("auto")).toEqual([]);
    expect(NL.linesOfKey("")).toEqual([]);
  });

  it("finds the first and the last word", () => {
    expect(NL.linesOfKey("huis")).toHaveLength(1);
    expect(NL.linesOfKey("éénmaal")[0].glosses).toEqual(["once"]);
  });

  it("reads a pack written with Windows line ends", () => {
    const crlf = DictionaryPack.parse("#finenotes-dictionary 1 en\r\na\ta\tdet\tone\t\r\n");
    expect(crlf?.lang).toBe("en");
    expect(crlf?.linesOfKey("a")[0]).toEqual({
      word: "a",
      pos: "det",
      glosses: ["one"],
      lemma: null,
    });
  });
});

describe("meanings", () => {
  it("lists a word's own glosses", async () => {
    expect(await meanings(NL, "huis")).toEqual([
      { pos: "noun", gloss: "house" },
      { pos: "noun", gloss: "home" },
    ]);
  });

  it("follows an inflected form to its dictionary form, once", async () => {
    expect(await meanings(NL, "liep")).toEqual([
      { pos: "verb", gloss: "singular past indicative of lopen" },
      { pos: "verb", gloss: "to walk" },
      { pos: "verb", gloss: "to run (of a machine)" },
    ]);
  });

  it("stops at max", async () => {
    expect(await meanings(NL, "liep", 2)).toHaveLength(2);
  });

  it("puts the inflection and its head word before other senses, names and initialisms last", async () => {
    const en = DictionaryPack.parse(
      [
        "#finenotes-dictionary 1 en",
        "ran\tRAN\tname\tInitialism of Royal Australian Navy\tRoyal Australian Navy",
        "ran\tRan\tname\tA surname.\t",
        "ran\tran\tnoun\tYarns coiled on a winch.\t",
        `ran\tran\tverb\tsimple past of run${S}past participle of run\trun`,
        "run\trun\tadjective\tmolten\t",
        `run\trun\tverb\tto move swiftly${S}to flee${S}to operate\t`,
        "set\tSET\tnoun\tA human gene.\t",
        "set\tset\tverb\tto put\t",
      ].join("\n"),
    );
    if (!en) throw new Error("not a pack");
    expect((await meanings(en, "set", 1))[0].gloss).toBe("to put");
    expect((await meanings(en, "SET", 1))[0].gloss).toBe("A human gene.");
    expect((await meanings(en, "ran", 9)).map((m) => m.gloss)).toEqual([
      "simple past of run",
      "past participle of run",
      "to move swiftly",
      "to flee",
      "Yarns coiled on a winch.",
      "to operate",
      "molten",
      "Initialism of Royal Australian Navy",
      "A surname.",
    ]);
  });

  it("finds nothing for an unknown word", async () => {
    expect(await meanings(NL, "auto")).toEqual([]);
  });
});

/** A chunked file of NL's lines, `per` lines a chunk (a key's lines kept together). */
function chunked(per: number): { file: Uint8Array; unzipped: number[] } {
  const all = NL_LINES.map((l) => l.join("\t")).sort((a, b) => {
    const ka = a.slice(0, a.indexOf("\t"));
    const kb = b.slice(0, b.indexOf("\t"));
    return ka < kb ? -1 : ka > kb ? 1 : 0;
  });
  const keyOf = (l: string) => l.slice(0, l.indexOf("\t"));
  const groups: string[][] = [];
  for (const line of all) {
    const last = groups.at(-1);
    if (last && (last.length < per || keyOf(last.at(-1) ?? "") === keyOf(line))) last.push(line);
    else groups.push([line]);
  }
  const gz = groups.map((g) => gzipSync(Buffer.from(g.join("\n") + "\n")));
  let offset = 0;
  const chunks = groups.map((g, i) => {
    const entry = [keyOf(g[0]), offset, gz[i].length];
    offset += gz[i].length;
    return entry;
  });
  const head = Buffer.from(`${FILE_MAGIC}${JSON.stringify({ lang: "nl", chunks })}\n`);
  return { file: new Uint8Array(Buffer.concat([head, ...gz])), unzipped: [] };
}

describe("ChunkedDictionary", () => {
  function open(per: number): { dict: ChunkedDictionary; unzipped: number[] } {
    const { file, unzipped } = chunked(per);
    const dict = ChunkedDictionary.parse(file, (gz) => {
      unzipped.push(gz.length);
      return Promise.resolve(gunzipSync(gz).toString("utf8"));
    });
    if (!dict) throw new Error("not a file");
    return { dict, unzipped };
  }

  it("refuses bytes that are not a dictionary file", () => {
    const unzip = () => Promise.resolve("");
    expect(ChunkedDictionary.parse(new TextEncoder().encode("hello\n{}"), unzip)).toBeNull();
    expect(
      ChunkedDictionary.parse(new TextEncoder().encode(`${FILE_MAGIC}not json\n`), unzip),
    ).toBeNull();
  });

  it("finds what a whole pack finds, in every chunk, keys kept whole", async () => {
    const { dict } = open(2);
    expect(dict.lang).toBe("nl");
    for (const word of [
      "huis",
      "huizen",
      "liep",
      "zijn",
      "éénmaal",
      "ten minste",
      "auto",
      "aaa",
      "zzz",
    ]) {
      expect(await meanings(dict, word)).toEqual(await meanings(NL, word));
    }
    expect((await dict.lines("zijn")).map((l) => l.pos)).toEqual(["verb", "det"]);
  });

  it("unzips only the chunk a word is in, and keeps it", async () => {
    const { dict, unzipped } = open(2);
    await dict.lines("huis");
    await dict.lines("huis");
    expect(unzipped).toHaveLength(1);
    await dict.lines("zijn");
    expect(unzipped).toHaveLength(2);
  });

  it("reads what the build writes, across many chunks", async () => {
    // Enough lines for several chunks of CHUNK_CHARS, with a key whose lines
    // straddle a chunk's natural end.
    const lines: string[] = [];
    for (let i = 0; i < 6000; i++) {
      const word = `w${String(i).padStart(5, "0")}`;
      lines.push(`${word}\t${word}\tnoun\tmeaning ${i} ${"x".repeat(40)}\t`);
      if (i % 997 === 0) lines.push(`${word}\t${word}\tverb\tto do ${i}\t`);
    }
    const file = chunkedFile("xx", sortLines(lines.reverse()));
    const dict = ChunkedDictionary.parse(new Uint8Array(file), (gz) =>
      Promise.resolve(gunzipSync(gz).toString("utf8")),
    );
    if (!dict) throw new Error("not a file");
    expect(dict.lang).toBe("xx");
    for (const i of [0, 1, 997, 2991, 4000, 5999]) {
      const word = `w${String(i).padStart(5, "0")}`;
      const pos = (await dict.lines(word)).map((l) => l.pos);
      expect(pos).toEqual(i % 997 === 0 ? ["noun", "verb"] : ["noun"]);
    }
    expect(await dict.lines("w06000")).toEqual([]);
    expect(await dict.lines("a")).toEqual([]);
  });

  it("looks in no chunk for a word before the first", async () => {
    const { dict, unzipped } = open(2);
    expect(await dict.lines("aaa")).toEqual([]);
    expect(unzipped).toHaveLength(0);
  });
});

describe("dictionaryAsset", () => {
  const catalog = [
    ["nl", "nl.dict", 1234, "ab".repeat(32), 10, 5000],
    ["zh", "zh.dict", 999, "cd".repeat(32), 9, 4000],
  ] as const;

  it("is one file in its own folder beside the translation models", () => {
    const asset = dictionaryAsset("nl", "Dutch dictionary", "meanings", catalog);
    expect(asset?.id).toBe("dictionary-nl");
    expect(asset?.folder).toBe("translation/dictionary-nl");
    expect(asset?.files).toEqual([
      {
        name: "words.dict",
        url: expect.stringMatching(/\/dictionary-1\/nl\.dict$/),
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
