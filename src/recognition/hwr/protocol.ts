/**
 * Messages between the plugin and the recogniser's worker (worker.ts,
 * client.ts). Every request carries an id its reply repeats.
 *
 * PURE: types only.
 */

import type { InkStroke } from "./features";
import type { LexiconSuggestion } from "./lexicon";
import type { PageInk } from "./lines";
import type { PageLanguage } from "./page-language";
import type { LineReading, PageReading } from "./recognizer";
import type { LabelledLine } from "./tune";
import type { Rows, TaggedLine } from "../writer/rows";

/** Tags this module's messages. */
export const HWR_TAG = "fineNotesHwr";

/** Stop the page reading `cancel` (its request's id): the pen landed. No reply of its own. */
export interface HwrCancel {
  cancel: number;
}

export type HwrRequest =
  /** Parse a recogniser file (the bytes are transferred). */
  | { type: "load"; bytes: ArrayBuffer }
  /**
   * Find a page's lines and read them. `keep`: hold on to the lines'
   * log-probabilities (the last few pages only), for `suggest`. `words`:
   * the notebook's own words to favour (page-words.ts). `reread`: read the
   * words not in the word list (`lexicon`) again against it (default true;
   * nothing without a list).
   */
  | {
      type: "page";
      strokes: PageInk[];
      useLm: boolean;
      keep?: boolean;
      words?: string[];
      reread?: boolean;
    }
  /** The word list to suggest from (`handwriting/words.txt`). */
  | { type: "lexicon"; words: string[] }
  /**
   * A language pack (language-pack.ts; the bytes are transferred): a page
   * found to be in its language is read with its model and list, and its
   * words are suggested from that list.
   */
  | { type: "pack"; bytes: ArrayBuffer }
  /** List words for words of a kept page (`PageReading.id`). */
  | { type: "suggest"; reading: number; items: SuggestItem[] }
  /**
   * Read lines given as strokes (benchmarks, tests, Neaten). `wordInk`: each
   * word's strokes too; `reread`: words not in the word list read again
   * against it, as a page is read (nothing without a list).
   */
  | {
      type: "lines";
      lines: InkStroke[][];
      useLm: boolean;
      chars?: boolean;
      math?: boolean;
      wordInk?: boolean;
      reread?: boolean;
    }
  /** Neaten: copied lines as the writer is shown them, curve rows tied to their letters (writer/grape-rows.ts). */
  | {
      type: "tag";
      lines: { text: string; strokes: InkStroke[] }[];
      /** The curve settings the writer was trained on: nothing is tagged when the reader's differ. */
      rows: { tol: number; norm: string };
    }
  /** Neaten: what the model reads in written curve rows. */
  | { type: "rows"; rows: Rows }
  /**
   * Learn a writer's handwriting from labelled lines, starting from the model
   * in `bytes` (the general one): the tuned model file, and how both read
   * the held-out lines. `rival` is the learned model in use, if any: the
   * new one must read them better than it too. Progress comes as messages
   * along the way.
   */
  | {
      type: "tune";
      bytes: ArrayBuffer;
      lines: LabelledLine[];
      steps: number;
      name: string;
      rival?: ArrayBuffer;
    };

/** A word of a kept page's line: the token's `[start, end)` in the line's text. */
export interface SuggestItem {
  line: number;
  text: string;
  start: number;
  end: number;
}

/** What `suggest` found for an item; `ms` is the time it took. */
export type SuggestResult = (LexiconSuggestion & { ms: number }) | null;

/** A tuning run's progress, sent after each step. */
export interface HwrProgress {
  step: number;
  steps: number;
  loss: number;
}

/** What a tuning run made. */
export interface HwrTuned {
  /** The tuned model file. */
  bytes: ArrayBuffer;
  /** Characters wrong on the held-out lines, before and after. */
  before: { errors: number; chars: number };
  after: { errors: number; chars: number };
  /** The same for the learned model it would replace, when there was one. */
  rival?: { errors: number; chars: number };
  better: boolean;
  trained: number;
  heldOut: number;
}

/** What a loaded file is, for the dialog. */
export interface HwrModelInfo {
  name: string;
  licence: string;
  layers: number;
  hidden: number;
  characters: number;
  /** LM contexts, or 0 without an LM. */
  lmContexts: number;
  /** Milliseconds to parse the file and lay the network out for the kernels. */
  parseMs: number;
  /** The network runs with WebAssembly SIMD (else plain JavaScript, ~10x slower). */
  simd: boolean;
}

export type HwrResult =
  | { type: "load"; info: HwrModelInfo }
  | { type: "page"; reading: PageReading }
  | { type: "lines"; readings: LineReading[] }
  /** One per line asked; null where the text could not be laid over the ink. */
  | { type: "tag"; lines: (TaggedLine | null)[]; rowsMatch: boolean }
  /** `sure`: per character of `text`, how sure the reader is of it. */
  | { type: "rows"; text: string; sure: number[] }
  | { type: "lexicon"; size: number }
  | { type: "pack"; language: PageLanguage; words: number }
  /**
   * One per item (null: no near list word, or no list); `results` is null
   * itself when the page is no longer kept, so the caller may read it again.
   */
  | { type: "suggest"; results: SuggestResult[] | null }
  | { type: "tune"; tuned: HwrTuned | null };

export type HwrReply = { id: number } & (
  { ok: true; result: HwrResult } | { ok: false; error: string } | { progress: HwrProgress }
);
