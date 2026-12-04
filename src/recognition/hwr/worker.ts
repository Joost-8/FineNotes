/**
 * The recogniser's Web Worker: holds the parsed model and reads ink off the
 * main thread (on iPadOS before 18.2 a main-thread stall during a stroke is
 * lost ink; ledger 2026-10-01). esbuild bundles this file into a string
 * (`worker:` imports, esbuild.config.mjs) and client.ts starts it from a
 * Blob URL, as the PDF worker is started.
 *
 * No DOM and no Obsidian: only the worker's own `self`.
 */

import { simdAvailable } from "./blstm";
import { type HwrBundle, parseBundle } from "./bundle";
import { type LineLogp, Lexicon, suggest } from "./lexicon";
import { pageRun, type PageRun } from "./page-run";
import {
  HWR_TAG,
  type HwrCancel,
  type HwrReply,
  type HwrRequest,
  type HwrResult,
} from "./protocol";
import { type LanguageModel, type PageReading, readLine, readPageSteps } from "./recognizer";
import { parseLanguagePack } from "./language-pack";
import type { PageLanguage } from "./page-language";
import { writeBundle } from "./bundle-write";
import { tune } from "./tune";
import { readRowsSure, rowsMatch, tagLine } from "../writer/grape-rows";

type HwrCancelMessage = { [HWR_TAG]: true } & HwrCancel;

interface WorkerScope {
  onmessage:
    | ((
        event: MessageEvent<({ [HWR_TAG]: true; id: number } & HwrRequest) | HwrCancelMessage>,
      ) => void)
    | null;
  postMessage(message: unknown): void;
}

const scope = self as unknown as WorkerScope;
let bundle: HwrBundle | null = null;
const now = (): number => performance.now();
let lexicon: Lexicon | null = null;
/** The list's own words (lower case), for telling which words of a reading are in it. */
let lexiconWords: Set<string> = new Set();
/** The language packs given (language-pack.ts): each language's model and list. */
const packs = new Map<PageLanguage, LanguageModel & { lexicon: Lexicon }>();
/** The log-probabilities of the last pages read with `keep`, by reading id, and the page's language. */
const kept = new Map<number, { lines: LineLogp[]; language: PageLanguage }>();
/** Pages kept: the one just checked, and the one before (a few MB each). */
const KEEP_PAGES = 2;
let nextReading = 1;
/** The page readings under way, by request: each can be stopped between two lines. */
const reading = new Map<number, PageRun>();
/** Let the messages waiting (a pen that landed: `HwrCancel`) be handled. */
const letIn = (): Promise<void> => new Promise((done) => self.setTimeout(done, 0));

/** Run a page's steps, with the messages let in between, until done or stopped. */
async function runPage(id: number, steps: ReturnType<typeof readPageSteps>): Promise<PageReading> {
  const run = pageRun(steps, letIn);
  reading.set(id, run);
  try {
    return await run.done;
  } finally {
    reading.delete(id);
  }
}

async function handle(request: HwrRequest, id: number): Promise<HwrResult> {
  if (request.type === "load") {
    const t0 = now();
    bundle = parseBundle(request.bytes);
    // Lays the weights out in the kernels' memory now, not on the first read.
    const simd = simdAvailable(bundle.net);
    const { meta } = bundle;
    return {
      type: "load",
      info: {
        name: meta.name,
        licence: meta.licence,
        layers: meta.net.layers,
        hidden: meta.net.hidden,
        characters: meta.alphabet.length,
        lmContexts: meta.lm?.nodes ?? 0,
        parseMs: now() - t0,
        simd,
      },
    };
  }
  if (request.type === "tune") {
    const base = new Uint8Array(request.bytes);
    // Chromium says how much memory the device has; WebKit does not (tuneRoom).
    const deviceMemory = (navigator as { deviceMemory?: number }).deviceMemory;
    const rival = request.rival ? new Uint8Array(request.rival) : undefined;
    const options = { steps: request.steps, deviceMemory, rival };
    const result = tune(base, request.lines, options, (step, loss) => {
      scope.postMessage({ [HWR_TAG]: true, id, progress: { step, steps: request.steps, loss } });
    });
    if (!result) return { type: "tune", tuned: null };
    const bytes = writeBundle(base, result.net, { name: request.name });
    return {
      type: "tune",
      tuned: {
        bytes: bytes.buffer.slice(
          bytes.byteOffset,
          bytes.byteOffset + bytes.byteLength,
        ) as ArrayBuffer,
        before: result.before,
        after: result.after,
        rival: result.rival,
        better: result.better,
        trained: result.trained,
        heldOut: result.heldOut,
      },
    };
  }
  if (request.type === "lexicon") {
    lexicon = new Lexicon(request.words);
    lexiconWords = new Set(request.words.map((w) => w.toLowerCase()));
    return { type: "lexicon", size: lexicon.size };
  }
  if (request.type === "pack") {
    const pack = parseLanguagePack(request.bytes);
    const packLexicon = new Lexicon(pack.words, false);
    packs.set(pack.meta.language, {
      lm: pack.lm,
      lexicon: packLexicon,
      rereadList: { lexicon: packLexicon, words: new Set(pack.words) },
    });
    return { type: "pack", language: pack.meta.language, words: pack.words.length };
  }
  if (!bundle) throw new Error("no model loaded");
  if (request.type === "page") {
    const context = {
      pageWords: request.words ?? null,
      rereadList: request.reread !== false && lexicon ? { lexicon, words: lexiconWords } : null,
      reread: request.reread,
      languageModels: packs,
    };
    if (!request.keep) {
      return {
        type: "page",
        reading: await runPage(
          id,
          readPageSteps(bundle, request.strokes, { useLm: request.useLm, now, ...context }),
        ),
      };
    }
    const lines: LineLogp[] = [];
    const read = await runPage(
      id,
      readPageSteps(bundle, request.strokes, {
        useLm: request.useLm,
        now,
        ...context,
        logp: (line, logp, frames) => (lines[line] = { logp, frames }),
      }),
    );
    const readingId = nextReading++;
    kept.set(readingId, { lines, language: read.language ?? "en" });
    for (const old of kept.keys()) if (kept.size > KEEP_PAGES) kept.delete(old);
    return { type: "page", reading: { ...read, id: readingId } };
  }
  if (request.type === "suggest") {
    const page = kept.get(request.reading);
    const model = bundle;
    const alpha = model.meta.decoder.alpha;
    if (!page) return { type: "suggest", results: null };
    // A page in another language: its pack's list and model, or no list at all.
    const pack = page.language === "en" ? null : packs.get(page.language);
    const list = page.language === "en" ? lexicon : (pack?.lexicon ?? null);
    const lm = pack ? pack.lm : model.lm;
    return {
      type: "suggest",
      results: request.items.map((item) => {
        const line = page.lines[item.line];
        if (!line || !list) return null;
        const t0 = now();
        const found = suggest(line, model.meta.alphabet, lm, alpha, item, list);
        return found && { ...found, ms: now() - t0 };
      }),
    };
  }
  const model = bundle;
  if (request.type === "tag") {
    if (!rowsMatch(model, request.rows)) return { type: "tag", lines: [], rowsMatch: false };
    return {
      type: "tag",
      lines: request.lines.map((line) => tagLine(model, line.strokes, line.text)),
      rowsMatch: true,
    };
  }
  if (request.type === "rows") return { type: "rows", ...readRowsSure(model, request.rows) };
  const rereadList = request.reread && lexicon ? { lexicon, words: lexiconWords } : null;
  return {
    type: "lines",
    readings: request.lines.map((line) =>
      readLine(model, line, {
        useLm: request.useLm,
        chars: request.chars === true,
        math: request.math === true,
        wordInk: request.wordInk === true,
        rereadList,
        now,
      }),
    ),
  };
}

scope.onmessage = (event) => {
  const message = event.data;
  if (!message || message[HWR_TAG] !== true) return;
  if ("cancel" in message) reading.get(message.cancel)?.stop();
  else void answer(message);
};

async function answer(message: { id: number } & HwrRequest): Promise<void> {
  let reply: HwrReply;
  try {
    reply = { id: message.id, ok: true, result: await handle(message, message.id) };
  } catch (error) {
    reply = {
      id: message.id,
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    };
  }
  scope.postMessage({ [HWR_TAG]: true, ...reply });
}
