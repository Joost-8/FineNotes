/**
 * The on-device handwriting reader, shared by every open notebook: one
 * worker (src/recognition/hwr/), loaded once with Grape (downloaded on first
 * use, grape-files.ts), or with a model file the user picked in the settings.
 * Nothing it reads leaves the device.
 *
 * It reads a page (its lines, for search and the text layer) or a handful of
 * strokes (a lassoed heading or word, to prefill a title or a link).
 */

import { type App, normalizePath } from "obsidian";
import type { Stroke } from "../model/document";
import type { HwrWorkerClient } from "../recognition/hwr/client";
import type { PageInk } from "../recognition/hwr/lines";
import { wasStopped } from "../recognition/hwr/page-run";
import type { HwrModelInfo, SuggestItem, SuggestResult } from "../recognition/hwr/protocol";
import type { LineReading, PageReading } from "../recognition/hwr/recognizer";
import type { PageLanguage } from "../recognition/hwr/page-language";
import type { InkStroke } from "../recognition/hwr/features";
import { sureText } from "../recognition/writer/finished-ink";
import type { Rows, TaggedLine } from "../recognition/writer/rows";

/**
 * Where the model comes from: a file the user picked, else the model learned
 * from their handwriting, else Grape as downloaded.
 */
export interface ModelSource {
  /** A vault path the user set; blank for none. */
  customPath: string;
  /** The learned model's vault path; blank when there is none. */
  learnedPath: string;
}

/** Grape as stored on this device: a key that changes with the file, and its bytes. */
export interface StoredModel {
  key: string;
  read: () => Promise<ArrayBuffer>;
}

/** Grape is not on this device yet; the download has been offered. */
export class ModelNotDownloadedError extends Error {
  constructor() {
    super(
      "Grape (handwriting recognizer model) is not on this device yet. It downloads when " +
        "you're online, from Settings › Models on this device.",
    );
    this.name = "ModelNotDownloadedError";
  }
}

/** The word list (word-check.ts), sent to the worker when its version is new. */
export interface WordListSource {
  version: number;
  words: () => string[];
}

/** What a notebook page is read with (`HandwritingReader.readPage`). */
export interface ReadingContext {
  /** The notebook's own words, from its title and its other pages (page-words.ts). */
  words?: string[];
  /**
   * The word list to read words outside it again against; null: there is
   * none; absent: no re-reading (a few strokes, not a page).
   */
  lexicon?: WordListSource | null;
  /** Stops the reading when the pen lands (`wasStopped`, page-run.ts). */
  signal?: AbortSignal;
}

/** The strokes the recogniser reads: pen ink, not highlighter, cover tape, snapped shapes or tables. */
export function inkForReading(strokes: readonly Stroke[]): PageInk[] {
  return strokes
    .filter((s) => s.tool === "pen" && !s.shape)
    .map((s) => ({ id: s.id, tool: s.tool, shape: s.shape ?? null, t0: s.t0 ?? null, pts: s.pts }));
}

/** Two letters or digits in a row: what tells writing from a drawing read as text. */
const WRITING = /[\p{L}\p{N}]{2}/u;

/**
 * A reading's lines as text, one line each. A line without two letters or
 * digits in a row is left out: that is a drawing read as text ("J-0-0"),
 * not writing, and it would only clutter search.
 */
export function readingText(reading: PageReading): string {
  return reading.lines
    .map((line) => line.text.trim())
    .filter((text) => WRITING.test(text))
    .join("\n");
}

export class HandwritingReader {
  private client: HwrWorkerClient | null = null;
  /** The model in the worker, and where it came from. */
  private loaded: { key: string; info: HwrModelInfo } | null = null;
  private loading: Promise<HwrModelInfo> | null = null;
  /** The version of the word list the worker has (`suggest`). */
  private lexiconVersion: number | null = null;

  /** The language packs the worker has, by key. */
  private readonly packKeys = new Set<string>();

  constructor(
    private readonly app: App,
    private readonly source: () => ModelSource,
    /** Grape, or null when it is not here (grape-files.ts then offers the download). */
    private readonly grape: () => Promise<StoredModel | null>,
    /** The language packs on this device (language-packs.ts), sent to the worker once each. */
    private readonly packs: () => Promise<readonly StoredModel[]> = async () => [],
    /** Told each page's language as it is read (language-packs.ts offers its pack). */
    private readonly onLanguage: (language: PageLanguage) => void = () => {},
  ) {}

  /** What the model in the worker is, or null before one is loaded. Never loads one. */
  get info(): HwrModelInfo | null {
    return this.loaded?.info ?? null;
  }

  /** The model, loaded into the worker if it is not there yet (or its file changed). */
  async model(): Promise<HwrModelInfo> {
    const source = this.source();
    const custom = source.customPath.trim();
    let path = custom;
    // The learned model, when there is one and its file is there.
    if (!custom && source.learnedPath) {
      const learned = await this.app.vault.adapter.stat(source.learnedPath);
      if (learned?.type === "file") path = source.learnedPath;
    }
    const file = path ? normalizePath(path) : "";
    let key: string;
    let read: () => Promise<ArrayBuffer>;
    if (file) {
      const stat = await this.app.vault.adapter.stat(file);
      if (!stat || stat.type !== "file") throw new Error(`no model file at "${file}"`);
      key = `${file}|${stat.mtime}|${stat.size}`;
      read = () => this.app.vault.adapter.readBinary(file);
    } else {
      const grape = await this.grape();
      if (!grape) throw new ModelNotDownloadedError();
      ({ key, read } = grape);
    }
    if (this.loaded?.key === key) return this.loaded.info;
    if (this.loading) return this.loading;
    this.loading = (async () => {
      // The worker's code loads with it, on first use, not with the plugin.
      if (!this.client) {
        const { HwrWorkerClient } = await import("../recognition/hwr/client");
        this.client = new HwrWorkerClient();
      }
      const bytes = await read();
      const info = await this.client.load(bytes);
      this.loaded = { key, info };
      return info;
    })();
    try {
      return await this.loading;
    } catch (error) {
      // A worker that failed is not trusted again: the next call starts anew.
      this.dispose();
      throw error;
    } finally {
      this.loading = null;
    }
  }

  /**
   * Find the lines in these strokes and read them. `keep`: the worker keeps
   * the lines' log-probabilities (the last two pages), for `suggest`.
   * `context`, for a notebook page: the notebook's own words to favour
   * (page-words.ts), and the word list that words outside it are read again
   * against (sent to the worker when its `version` is new to it).
   */
  async readPage(
    strokes: readonly Stroke[],
    keep = false,
    context: ReadingContext = {},
  ): Promise<PageReading> {
    await this.model();
    const client = this.client;
    if (!client) throw new Error("the recogniser stopped");
    try {
      await this.sendLexicon(client, context.lexicon ?? null);
      await this.sendPacks(client);
      const reading = await client.readPage(
        inkForReading(strokes),
        true,
        keep,
        {
          words: context.words,
          reread: context.lexicon !== undefined ? context.lexicon !== null : false,
        },
        context.signal,
      );
      this.onLanguage(reading.language ?? "en");
      return reading;
    } catch (error) {
      if (!wasStopped(error)) this.dispose();
      throw error;
    }
  }

  private async sendLexicon(
    client: HwrWorkerClient,
    lexicon: WordListSource | null,
  ): Promise<void> {
    if (!lexicon || this.lexiconVersion === lexicon.version) return;
    await client.setLexicon(lexicon.words());
    this.lexiconVersion = lexicon.version;
  }

  /**
   * Give the worker the language packs it does not have yet. A pack that
   * cannot be read is skipped (and tried again next time): a page in its
   * language is then read without one, as before packs existed.
   */
  private async sendPacks(client: HwrWorkerClient): Promise<void> {
    for (const pack of await this.packs()) {
      if (this.packKeys.has(pack.key)) continue;
      try {
        await client.loadPack(await pack.read());
        this.packKeys.add(pack.key);
      } catch (error) {
        console.warn("FineNotes: a language pack could not be read", error);
      }
    }
  }

  /**
   * List words for words of a page read with `keep` (lexicon.ts); null when
   * the worker no longer keeps that page. The word list goes to the worker
   * when its `version` is new to it.
   */
  async suggest(
    reading: number,
    items: SuggestItem[],
    lexicon: WordListSource,
  ): Promise<SuggestResult[] | null> {
    await this.model();
    const client = this.client;
    if (!client) throw new Error("the recogniser stopped");
    await this.sendLexicon(client, lexicon);
    return client.suggest(reading, items);
  }

  /**
   * Read groups of strokes, each as one line (words, for the bracket test).
   * With `chars`, each reading also gives its characters, their strokes and
   * runner-ups (a calculation note's doubts). With `math`, each is read as
   * maths (a calculation note's "=" says so).
   */
  async readGroups(
    groups: readonly (readonly PageInk[])[],
    options: { chars?: boolean; math?: boolean } = {},
  ): Promise<LineReading[]> {
    await this.model();
    const client = this.client;
    if (!client) throw new Error("the recogniser stopped");
    try {
      return await client.readLines(
        groups.map((group) => [...group]),
        true,
        options.chars === true,
        options.math === true,
      );
    } catch (error) {
      this.dispose();
      throw error;
    }
  }

  /** The client with the model loaded; a failure lets the worker go. */
  private async withClient<T>(run: (client: HwrWorkerClient) => Promise<T>): Promise<T> {
    await this.model();
    const client = this.client;
    if (!client) throw new Error("the recogniser stopped");
    try {
      return await run(client);
    } catch (error) {
      this.dispose();
      throw error;
    }
  }

  /**
   * Neaten: read lines as a page is read (word list, language model), with
   * each letter's confidence and each word's strokes.
   */
  readForNeaten(
    lines: readonly (readonly PageInk[])[],
    lexicon: WordListSource | null,
  ): Promise<LineReading[]> {
    return this.withClient(async (client) => {
      await this.sendLexicon(client, lexicon);
      return client.readLines(
        lines.map((line) => [...line]),
        true,
        true,
        false,
        { wordInk: true, reread: lexicon !== null },
      );
    });
  }

  /** Neaten: copied lines as the writer is shown them (writer/grape-rows.ts). */
  tagLines(
    lines: { text: string; strokes: InkStroke[] }[],
    rows: { tol: number; norm: string },
  ): Promise<{ lines: (TaggedLine | null)[]; rowsMatch: boolean }> {
    return this.withClient((client) => client.tagLines(lines, rows));
  }

  /** Neaten: what the model reads in a written line's rows. */
  readRows(rows: Rows): Promise<string> {
    return this.withClient((client) => client.readRows(rows));
  }

  /** Neaten: the same, with how sure the model is of each character it reads. */
  readRowsSure(rows: Rows): Promise<{ text: string; sure: number[] }> {
    return this.withClient((client) => client.readRowsSure(rows));
  }

  /**
   * Neaten: what the model surely reads in a written line's strokes (`sureText`), as on a page
   * but without the language model.
   */
  readFinished(strokes: readonly InkStroke[]): Promise<string> {
    return this.withClient(async (client) => {
      const [reading] = await client.readLines([[...strokes]], false, true);
      return reading.chars?.length ? sureText(reading.chars) : reading.text;
    });
  }

  /** What a few strokes say: on one line (lines joined by spaces), or line by line. */
  async readInk(strokes: readonly Stroke[], keepLines = false): Promise<string> {
    const reading = await this.readPage(strokes);
    const text = readingText(reading);
    return (keepLines ? text : text.replace(/\n/g, " ")).trim();
  }

  dispose(): void {
    this.client?.terminate();
    this.client = null;
    this.loaded = null;
    this.lexiconVersion = null;
    this.packKeys.clear();
  }
}
