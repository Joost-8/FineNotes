/**
 * `scripts/build/pack.mjs` — what main.js carries packed: text, data
 * modules and workers come back exactly as they were, and the read worker,
 * built without the English strings, answers as the main thread does.
 */

import { readFileSync } from "node:fs";
import path from "node:path";
import vm from "node:vm";
import esbuild from "esbuild";
import { describe, expect, it } from "vitest";
import {
  CHANGELOG_RELEASES,
  DATA_MODULES,
  STRINGLESS_WORKERS,
  assertJsonExact,
  packText,
  packedDataModule,
  packedTextModule,
  packedWorkerModule,
  packPlugin,
  releasedPart,
} from "../../scripts/build/pack.mjs";
import { outName, unpackAll } from "../../scripts/build/unpack.mjs";
import { parseChangelogSections } from "../../src/changelog";
import { EN } from "../../src/i18n/en";
import { inflateFromBase64 } from "../../src/model/compress";
import { entryFromDoc } from "../../src/model/library";
import { buildInkFile, parseInkFile } from "../../src/model/serialize";
import { readTextSection, writeTextSection } from "../../src/recognition/text-layer";
import { notebookText } from "../../src/search/library-search";
import { READ_TAG, type ReadReply, type ReadRequest } from "../../src/view/read-protocol";
import { goldenDocuments } from "../model/goldens/cases";

const ROOT = path.resolve(__dirname, "../..");
const COMPRESS_DIR = path.join(ROOT, "src/model");

/** Runs a module the packing wrote (it imports ./compress) and returns its exports. */
async function runPacked(contents: string): Promise<Record<string, unknown>> {
  const built = await esbuild.build({
    stdin: { contents, resolveDir: COMPRESS_DIR, loader: "js" },
    bundle: true,
    write: false,
    format: "cjs",
    target: "es2020",
    logLevel: "silent",
  });
  const module = { exports: {} as Record<string, unknown> };
  const run = vm.runInThisContext(
    `(function (module, exports) {${built.outputFiles[0].text}\n})`,
  ) as (m: typeof module, e: typeof module.exports) => void;
  run(module, module.exports);
  return module.exports;
}

/** The base64 a packed module carries. */
function packedPayload(contents: string): string {
  const found = /inflateFromBase64\("([A-Za-z0-9+/=]+)"\)/.exec(contents);
  if (!found) throw new Error("no packed payload");
  return found[1];
}

describe("packText", () => {
  it("unpacks to the same text, whatever it holds", () => {
    for (const text of ["", "a", "handwriting ✍️ — café — 漢字", "x".repeat(200_000)]) {
      expect(inflateFromBase64(packText(text))).toBe(text);
    }
  });

  it("is deterministic", () => {
    const text = readFileSync(path.join(ROOT, "CHANGELOG.md"), "utf8");
    expect(packText(text)).toBe(packText(text));
  });

  it("makes a module whose default export is the text", async () => {
    const text = "line one\nline two — ünïcode";
    expect((await runPacked(packedTextModule(text))).default).toBe(text);
  });
});

describe("releasedPart", () => {
  const changelog = readFileSync(path.join(ROOT, "CHANGELOG.md"), "utf8");

  it("keeps the newest releases as What's new shows them, and links the rest", () => {
    const full = parseChangelogSections(changelog);
    const kept = parseChangelogSections(releasedPart(changelog));
    expect(full.length).toBeGreaterThan(CHANGELOG_RELEASES);
    expect(kept.map((section) => section.version)).toEqual(
      full.slice(0, CHANGELOG_RELEASES).map((section) => section.version),
    );
    // Every release kept is word for word; the last one ends with the link.
    for (let i = 0; i < CHANGELOG_RELEASES - 1; i++) expect(kept[i]).toEqual(full[i]);
    const last = kept[CHANGELOG_RELEASES - 1].markdown;
    expect(last.startsWith(full[CHANGELOG_RELEASES - 1].markdown)).toBe(true);
    expect(last).toMatch(
      /\[the full changelog on GitHub\]\(https:\/\/github\.com\/Joost-8\/FineNotes\/blob\/main\/CHANGELOG\.md\)\.$/,
    );
  });

  it("drops what is before the first release, and keeps a short changelog whole", () => {
    const short =
      "# Changelog\n\n## [Unreleased]\n\n- soon\n\n## [1.1.0] - x\n\n- b\n\n## [1.0.0] - y\n\n- a\n";
    expect(releasedPart(short)).toBe("## [1.1.0] - x\n\n- b\n\n## [1.0.0] - y\n\n- a\n");
    expect(releasedPart("no releases yet")).toBe("no releases yet");
  });
});

describe("assertJsonExact", () => {
  it("passes what JSON keeps", () => {
    expect(() => assertJsonExact({ a: [1, "b", null, true, { c: [] }] })).not.toThrow();
  });

  it("refuses what JSON would change", () => {
    for (const value of [
      undefined,
      NaN,
      Infinity,
      -0,
      () => 1,
      new Map(),
      new Date(0),
      { a: undefined },
      [1n],
    ]) {
      expect(() => assertJsonExact(value)).toThrow();
    }
  });
});

describe("the packed data modules", () => {
  for (const file of DATA_MODULES) {
    it(`${file} exports what the module itself does`, async () => {
      const source = readFileSync(path.join(ROOT, file), "utf8");
      const packed = await runPacked(await packedDataModule(source, file));
      const original = (await import(path.join(ROOT, file))) as Record<string, unknown>;
      const names = Object.keys(original).filter((name) => name !== "__esModule");
      expect(Object.keys(packed).sort()).toEqual(names.sort());
      for (const name of names) expect(packed[name]).toEqual(original[name]);
    });
  }
});

describe("packed modules in a bundle", () => {
  it("unpack only when first read, through esbuild's own imports, and give the original", async () => {
    const entry = [
      `import changelog from ${JSON.stringify(path.join(ROOT, "CHANGELOG.md"))};`,
      `import { GUIDE, guideEntry, settingPlaces } from ${JSON.stringify(path.join(ROOT, "src/model/finenotes-guide.ts"))};`,
      `import { LIGATURE_LEXICON } from ${JSON.stringify(path.join(ROOT, "src/canvas/ligature-lexicon.ts"))};`,
      `import { PRACTICE_POOL, PRACTICE_POOL_VERSION } from ${JSON.stringify(path.join(ROOT, "src/recognition/practice-pool.ts"))};`,
      `export const read = {`,
      `  changelog: () => changelog, guide: () => GUIDE, entry: () => guideEntry("aboutFineNotes"),`,
      `  places: () => settingPlaces(), lexicon: () => LIGATURE_LEXICON,`,
      `  pool: () => PRACTICE_POOL, version: () => PRACTICE_POOL_VERSION,`,
      `};`,
    ].join("\n");
    const built = await esbuild.build({
      stdin: { contents: entry, resolveDir: ROOT, loader: "ts" },
      bundle: true,
      write: false,
      format: "cjs",
      target: "es2020",
      logLevel: "silent",
      plugins: [packPlugin(ROOT) as esbuild.Plugin],
    });
    const realAtob = globalThis.atob;
    let unpacked = 0;
    globalThis.atob = (data: string) => {
      unpacked++;
      return realAtob(data);
    };
    try {
      const module = { exports: {} as { read: Record<string, () => unknown> } };
      const run = vm.runInThisContext(
        `(function (module, exports) {${built.outputFiles[0].text}\n})`,
      ) as (m: typeof module, e: typeof module.exports) => void;
      run(module, module.exports);
      expect(unpacked).toBe(0);

      const { read } = module.exports;
      const guide = await import("../../src/model/finenotes-guide-data");
      const lexicon = await import("../../src/canvas/ligature-lexicon");
      const pool = await import("../../src/recognition/practice-pool");
      const changelog = releasedPart(readFileSync(path.join(ROOT, "CHANGELOG.md"), "utf8"));
      expect(read.changelog()).toBe(changelog);
      expect(read.guide()).toEqual(guide.GUIDE_ENTRIES);
      expect(read.entry()).toEqual(guide.GUIDE_ENTRIES.find((e) => e.id === "aboutFineNotes"));
      expect((read.places() as Map<string, string>).size).toBeGreaterThan(10);
      expect(read.lexicon()).toBe(lexicon.LIGATURE_LEXICON);
      expect(read.pool()).toEqual(pool.PRACTICE_POOL);
      expect(read.version()).toBe(pool.PRACTICE_POOL_VERSION);
      expect(unpacked).toBe(4);
      // Read again: kept, not unpacked again, and the same object.
      expect(read.guide()).toBe(read.guide());
      expect(unpacked).toBe(4);
    } finally {
      globalThis.atob = realAtob;
    }
  });
});

describe("unpack.mjs", () => {
  it("writes out every payload of a minified bundle, named after its source", async () => {
    const entry = [
      `import changelog from ${JSON.stringify(path.join(ROOT, "CHANGELOG.md"))};`,
      `import { LIGATURE_LEXICON } from ${JSON.stringify(path.join(ROOT, "src/canvas/ligature-lexicon.ts"))};`,
      `import worker from "worker:./save-worker";`,
      `export const all = () => [changelog, LIGATURE_LEXICON, worker];`,
    ].join("\n");
    const workerPlugin: esbuild.Plugin = {
      name: "worker",
      setup(build) {
        build.onResolve({ filter: /^worker:/ }, () => ({
          path: path.join(ROOT, "src/view/save-worker.ts"),
          namespace: "worker",
        }));
        build.onLoad({ filter: /.*/, namespace: "worker" }, async (args) => ({
          contents: (await packedWorkerModule(args.path, { minify: true, stringless: false }))
            .contents,
          loader: "js",
          resolveDir: COMPRESS_DIR,
        }));
      },
    };
    const built = await esbuild.build({
      stdin: { contents: entry, resolveDir: path.join(ROOT, "src/view"), loader: "ts" },
      bundle: true,
      write: false,
      minify: true,
      format: "cjs",
      target: "es2020",
      logLevel: "silent",
      plugins: [packPlugin(ROOT) as esbuild.Plugin, workerPlugin],
    });
    const found = unpackAll(built.outputFiles[0].text);
    const byFrom = new Map(found.map((payload) => [payload.from, payload.text]));
    expect([...byFrom.keys()].sort()).toEqual([
      "CHANGELOG.md",
      "src/canvas/ligature-lexicon.ts",
      "src/view/save-worker.ts (worker)",
    ]);
    expect(byFrom.get("CHANGELOG.md")).toBe(
      releasedPart(readFileSync(path.join(ROOT, "CHANGELOG.md"), "utf8")),
    );
    const lexicon = await import("../../src/canvas/ligature-lexicon");
    expect(JSON.parse(byFrom.get("src/canvas/ligature-lexicon.ts") ?? "")).toEqual({
      LIGATURE_LEXICON: lexicon.LIGATURE_LEXICON,
    });
    expect(outName("src/view/save-worker.ts (worker)", "")).toBe(
      "src__view__save-worker.ts.worker.js",
    );
    expect(outName("src/canvas/ligature-lexicon.ts", "{}")).toBe(
      "src__canvas__ligature-lexicon.ts.json",
    );
    expect(outName("CHANGELOG.md", "# x")).toBe("CHANGELOG.md");
  });
});

describe("the read worker, built without strings", () => {
  interface Scope {
    onmessage: ((event: { data: unknown }) => void) | null;
    postMessage(message: unknown): void;
  }

  /** The built worker, started in this realm; `ask` sends a request and returns its reply. */
  async function startWorker(): Promise<{
    source: string;
    ask: (request: ReadRequest) => ReadReply;
  }> {
    expect(STRINGLESS_WORKERS).toContain("src/view/read-worker.ts");
    const built = await packedWorkerModule("src/view/read-worker.ts", {
      minify: true,
      stringless: true,
    });
    const source = inflateFromBase64(packedPayload(built.contents));
    const replies: ReadReply[] = [];
    const scope: Scope = {
      onmessage: null,
      postMessage: (message) => replies.push(message as ReadReply),
    };
    const run = vm.runInThisContext(`(function (self) {${source}\n})`) as (self: Scope) => void;
    run(scope);
    return {
      source,
      ask(request) {
        replies.length = 0;
        scope.onmessage?.({ data: { [READ_TAG]: true, ...request } });
        expect(replies).toHaveLength(1);
        return replies[0];
      },
    };
  }

  it("carries none of the English strings", async () => {
    const { source } = await startWorker();
    for (const key of ["notebooks.home.when.justNow", "surface.command.setImageFolder"] as const) {
      expect(source).not.toContain(EN[key]);
    }
  });

  it("answers every notebook as the main thread does", async () => {
    const { ask } = await startWorker();
    const documents = goldenDocuments();
    expect(documents.length).toBeGreaterThan(100);
    let id = 0;
    for (const { name, doc } of documents) {
      const body = writeTextSection(
        `# ${name}\n\nSome prose.`,
        `Transcribed text of ${name}\n\nPage two words`,
      );
      const text = buildInkFile(body, doc);
      const notebook = `Folder/${name}.notebook.md`;
      const parsed = parseInkFile(text);
      const pages = parsed.doc?.pages ?? [];
      const reply = ask({
        id: ++id,
        key: `${notebook}@1:${text.length}`,
        text,
        want: [0, 1, 5],
        facts: { path: notebook, edited: 1_700_000_000_000 },
        searchText: true,
      });
      if (!reply.ok) throw new Error(`${name}: ${"error" in reply ? reply.error : "needText"}`);
      // Compared as the structured clone sends them: data only.
      const sent = JSON.parse(JSON.stringify(reply)) as unknown;
      const expected = JSON.parse(
        JSON.stringify({
          [READ_TAG]: true,
          id,
          ok: true,
          count: pages.length,
          pages: [0, 1, 5].flatMap((i) => (pages[i] ? [[i, pages[i]]] : [])),
          entry: entryFromDoc(notebook, 1_700_000_000_000, parsed.doc),
          searchText: notebookText(pages, readTextSection(parsed.body)),
        }),
      ) as unknown;
      expect(sent, name).toEqual(expected);
    }
  });

  it("gives an error, not a wrong text, if a string is ever read", async () => {
    // The table it is built with: any read throws, so the client falls back
    // to the main thread (library-pages.ts) instead of showing a key.
    const { STRINGLESS_TABLE } = await import("../../scripts/build/pack.mjs");
    const table = (await runPacked(STRINGLESS_TABLE)).EN as Record<string, string>;
    expect(() => table["notebooks.home.when.justNow"]).toThrow("this worker has no strings");
    expect(() => Object.prototype.hasOwnProperty.call(table, "x")).toThrow();
  });
});
