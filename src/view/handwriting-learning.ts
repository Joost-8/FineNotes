/**
 * Learning the user's handwriting: the practice files, a tuning run in the
 * background, and the learned model's file (research/
 * PERSONAL_HANDWRITING_MODEL.md, the practice-page version).
 *
 * A run starts from Grape as downloaded every time, in a worker of its own
 * (reading goes on meanwhile), learns from every practice file in the vault,
 * and keeps its result only when it reads the held-out practice lines better
 * than Grape itself. It belongs to the plugin, not to a dialog: the
 * settings show its progress on the Learn now button and can stop it, and
 * closing them leaves it running. The learned model is a file in the
 * plugin's folder, `handwriting/grape-2/personal.bin`; the one it replaced
 * is kept beside it as `personal-prev.bin`, to go back to.
 *
 * A learned model is never removed on the way to something else: reading
 * with Grape alone is a switch (`useLearnedHandwriting`) that keeps the
 * file, and deleting it is its own action, confirmed first (Joost lost his
 * learned model to a "Use Grape" button that deleted it, 2026-10-21).
 */

import { type App, Notice, type TFile, normalizePath, setIcon } from "obsidian";
import { t } from "../i18n/translate";
import {
  type CorrectionsFile,
  correctionLines,
  parseCorrections,
} from "../recognition/hwr/corrections";
import { correctionsPath } from "./word-check";
import { PRACTICE_FILE_SUFFIX } from "../constants";
import { DEFAULT_PAGE_GEOMETRY, type InkDocument } from "../model/document";
import { parseInkFile } from "../model/serialize";
import type { HwrWorkerClient } from "../recognition/hwr/client";
import type { HwrProgress, HwrTuned } from "../recognition/hwr/protocol";
import type { LabelledLine } from "../recognition/hwr/tune";
import { PRACTICE_POOL_VERSION, type DrawnLine, drawSheet } from "../recognition/practice-draw";
import {
  DRAWN_SET,
  PRACTICE_SETS,
  SYMBOL_SET,
  askedTexts,
  isDrawnSet,
  isSymbolSet,
  missingSymbols,
  practiceLines,
  practicePrompts,
  practiceSetOfDoc,
  promptCount,
} from "../recognition/practice";
import {
  type LearnedKey,
  type LearnedModel,
  type LearnedSource,
  type NewGrapeAsked,
  MIN_PRACTICE_LINES,
  type PracticeSheet,
  type PreviousKey,
  learnedSlot,
  newGrapeOfferDue,
  newGrapeText,
  relearnText,
} from "../recognition/hwr/learned-model";
import { errorMessage } from "../util/errors";
import type { LearnResult } from "../recognition/hwr/learn-window-model";

export { type LearnedModel, MIN_PRACTICE_LINES };

/** The recipe's steps (93 % of the gain of 300, in the rig). */
export const LEARN_STEPS = 100;

/** What the learning code needs from the plugin. */
export interface LearningHost {
  app: App;
  /** The plugin's folder in the vault (`manifest.dir`). */
  pluginDir: string;
  settings: {
    handwritingModel?: LearnedModel;
    grape2Model?: LearnedModel;
    grape3Model?: LearnedModel;
    /** The models `personal-prev.bin` holds, kept to go back to. */
    handwritingModelPrevious?: LearnedModel;
    grape2ModelPrevious?: LearnedModel;
    grape3ModelPrevious?: LearnedModel;
    /** Read with the learned model when its file is here; off, with Grape alone. */
    useLearnedHandwriting?: boolean;
    /** How often learning again was offered for which Grape (`newGrapeOfferDue`). */
    newGrapeAsked?: NewGrapeAsked;
    /** Reading handwriting on this device. */
    handwritingOnDevice?: boolean;
    /** Corrected words there were at the last reminder to learn again, or the last run (`relearnDue`). */
    relearnRemindedAt?: number;
    /** The practice notebook made before practice files, if any. */
    practiceNotebookPath?: string;
  };
  saveSettings(): Promise<void>;
  /**
   * Create practice file `set` (the symbol sheet: only lines `only`; a drawn
   * sheet: the lines in `drawn`) and open it; the file, or null.
   */
  createPracticeFile(
    set: number,
    only?: readonly number[],
    drawn?: DrawnSheet,
  ): Promise<TFile | null>;
  /** The reader should load its model again (a new one was saved, or reset). */
  reloadReader(): void;
  /** Grape's bytes, to learn from; null (after offering the download) when it is not here. */
  baseModel(): Promise<ArrayBuffer | null>;
  /** Whether Grape's file is on this device already (nothing is offered for download). */
  baseHere(): Promise<boolean>;
  /** The chosen Grape's id ("grape", "grape-2", "grape-3"), recorded with what is learned from it. */
  baseId: string;
  /** The notebook at `path` as it is now, when it is open (unsaved ink included). */
  openNotebook(path: string): InkDocument | null;
}

/**
 * Each Grape has its own learned model (learned from it, read only with it):
 * the setting that describes it.
 */
export function learnedKey(base: string): LearnedKey {
  return learnedSlot(base).key;
}

/** The setting that describes the model before the last learning, kept to go back to. */
export function previousKey(base: string): PreviousKey {
  return learnedSlot(base).previous;
}

/** The learned model of the Grape `base` ("grape", "grape-2", "grape-3"), if there is one. */
export function learnedRecord(
  settings: LearningHost["settings"],
  base: string,
): LearnedModel | undefined {
  return settings[learnedKey(base)];
}

/** Where the learned model of Grape `base` is kept, in the vault: Grape 2's and 3's in their own folders. */
export function learnedModelPath(pluginDir: string, previous = false, base = "grape"): string {
  return normalizePath(`${learnedFolder(pluginDir, base)}/personal${previous ? "-prev" : ""}.bin`);
}

function learnedFolder(pluginDir: string, base: string): string {
  const folder = learnedSlot(base).folder;
  return normalizePath(`${pluginDir}/handwriting${folder ? `/${folder}` : ""}`);
}

/** A share of characters wrong, in %, to one decimal. */
const percent = (s: { errors: number; chars: number }): number =>
  s.chars > 0 ? Math.round((1000 * s.errors) / s.chars) / 10 : 0;

/** The learned model's file as it is now, to beat; null when there is none. */
async function readLearnedModel(host: LearningHost): Promise<ArrayBuffer | null> {
  const file = learnedModelPath(host.pluginDir, false, host.baseId);
  try {
    if (!learnedRecord(host.settings, host.baseId)) return null;
    return (await host.app.vault.adapter.exists(file))
      ? await host.app.vault.adapter.readBinary(file)
      : null;
  } catch {
    return null;
  }
}

/** Which learned model files are on this device: the one in use, and the one before it. */
export async function learnedFiles(
  host: LearningHost,
): Promise<{ current: boolean; previous: boolean; bytes: number }> {
  const adapter = host.app.vault.adapter;
  const current = await adapter.stat(learnedModelPath(host.pluginDir, false, host.baseId));
  const previous = await adapter.stat(learnedModelPath(host.pluginDir, true, host.baseId));
  return {
    current: current?.type === "file",
    previous: previous?.type === "file",
    bytes: current?.type === "file" ? current.size : 0,
  };
}

/**
 * The set a practice file's name says it is: "Handwriting practice 2.practice.md"
 * is 2, and "Symbol practice.practice.md" (or "Symbol practice 2…", a second
 * copy) is the symbol sheet.
 */
export function practiceSetOf(name: string): number | null {
  if (/^symbol practice( \d+)?\.practice\.md$/i.test(name)) return SYMBOL_SET;
  // Only the fixed sets' names say their set: a drawn sheet ("Practice
  // sheet 2") says it in its file.
  const match = /^handwriting practice\b.*?(\d+)\.practice\.md$/i.exec(name);
  const set = match ? Number(match[1]) : Number.NaN;
  return set >= 1 && set <= PRACTICE_SETS.length ? set : null;
}

/**
 * The set to write next: the first not written yet, else the one written
 * least often (more of the same lines still helps).
 */
export function nextPracticeSet(written: readonly (number | null)[]): number {
  const counts = PRACTICE_SETS.map((_, i) => written.filter((set) => set === i + 1).length);
  const fewest = Math.min(...counts);
  return counts.indexOf(fewest) + 1;
}

/**
 * The name the practice notebook from before practice files was made with
 * ("Handwriting practice", or "… 2" beside another).
 */
const LEGACY_NOTEBOOK = /^handwriting practice( \d+)?\.notebook\.md$/i;

/**
 * The practice files in the vault, and the practice notebook from before
 * them: at the path the settings keep, or, when it was moved while FineNotes
 * was not looking (Joost's was, and counted for nothing), by its name.
 */
export function practiceFiles(host: LearningHost): TFile[] {
  const markdown = host.app.vault.getMarkdownFiles();
  const files = markdown.filter((file) => file.name.toLowerCase().endsWith(PRACTICE_FILE_SUFFIX));
  const legacy = host.settings.practiceNotebookPath;
  const old = legacy ? host.app.vault.getFileByPath(legacy) : null;
  const notebooks = old ? [old] : markdown.filter((file) => LEGACY_NOTEBOOK.test(file.name));
  for (const notebook of notebooks) {
    if (!files.some((file) => file.path === notebook.path)) files.push(notebook);
  }
  return files;
}

/** A drawn sheet to make: its lines, where they came from, and its number for the cover. */
export interface DrawnSheet {
  lines: readonly DrawnLine[];
  draw: { pool: number; seed: number };
  sheet: number;
}

/** Lines drawn on a writer's first sheet after the anchor's ten, and on every later one. */
export const FIRST_DRAWN = 20;
export const LATER_DRAWN = 30;

/**
 * The next drawn sheet for this vault's writer: what every practice sheet
 * so far asked for (written or not) steers the draw, the first drawn sheet
 * opens with the anchor, and the number follows the text sheets there are.
 */
export async function nextDrawnSheet(
  host: LearningHost,
  seed = Math.floor(Math.random() * 0x7fffffff),
): Promise<DrawnSheet> {
  const asked: string[] = [];
  let drawnBefore = false;
  let textSheets = 0;
  for (const file of practiceFiles(host)) {
    const doc = await readPracticeDoc(host, file.path).catch(() => null);
    if (!doc) continue;
    const set = practiceSetOfDoc(doc);
    if (isSymbolSet(set)) continue;
    asked.push(...askedTexts(doc));
    if (isDrawnSet(set)) drawnBefore = true;
    textSheets++;
  }
  const lines = drawSheet(asked, drawnBefore ? LATER_DRAWN : FIRST_DRAWN, seed, !drawnBefore);
  return { lines, draw: { pool: PRACTICE_POOL_VERSION, seed }, sheet: textSheets + 1 };
}

/** Draw the next practice sheet into a new file, and open it. */
export async function writePracticePage(host: LearningHost): Promise<void> {
  await host.createPracticeFile(DRAWN_SET, undefined, await nextDrawnSheet(host));
}

/**
 * Write the symbol sheet to a new file, and open it. Beside a symbol sheet
 * written before lines were added to it, the new sheet has only those lines.
 */
export async function writeSymbolPractice(host: LearningHost): Promise<void> {
  const missing = await symbolsToWrite(host);
  await host.createPracticeFile(SYMBOL_SET, missing && missing.length > 0 ? missing : undefined);
}

/**
 * The symbol lines no symbol sheet in the vault asks for yet (indices into
 * `SYMBOL_LINES`), or null when there is no symbol sheet at all.
 */
export async function symbolsToWrite(host: LearningHost): Promise<number[] | null> {
  const docs: InkDocument[] = [];
  for (const file of practiceFiles(host)) {
    const doc = await readPracticeDoc(host, file.path).catch(() => null);
    if (doc && isSymbolSet(doc.practice?.set)) docs.push(doc);
  }
  return docs.length > 0 ? missingSymbols(docs) : null;
}

/** A practice file's document: the open notebook (unsaved ink included), else its file. */
export async function readPracticeDoc(
  host: LearningHost,
  path: string,
): Promise<InkDocument | null> {
  const open = host.openNotebook(path);
  if (open) return open;
  const file = host.app.vault.getFileByPath(path);
  if (!file) return null;
  return parseInkFile(await host.app.vault.read(file), DEFAULT_PAGE_GEOMETRY.width).doc;
}

/** The copied lines of one practice file: from the open notebook, else from its file. */
export async function readPracticeLines(
  host: LearningHost,
  path: string,
): Promise<LabelledLine[] | null> {
  const doc = await readPracticeDoc(host, path);
  return doc ? copiedLines(doc) : null;
}

function copiedLines(doc: InkDocument): LabelledLine[] {
  return practiceLines(doc).map((line) => ({
    text: line.text,
    strokes: line.strokes.map((s) => ({ pts: s.pts, t0: s.t0 ?? null })),
  }));
}

/**
 * The words answered under "Underline words it may have misread", as
 * labelled lines (`recognition/hwr/corrections.ts`).
 */
export async function readCorrectionLines(host: LearningHost): Promise<LabelledLine[]> {
  return correctionLines(await readCorrections(host));
}

/** The corrections file as it is in the vault now. */
export async function readCorrections(host: LearningHost): Promise<CorrectionsFile> {
  const adapter = host.app.vault.adapter;
  const file = correctionsPath();
  return parseCorrections((await adapter.exists(file)) ? await adapter.read(file) : null);
}

/** Every practice file's copied lines, in one list, and how many came from each file. */
export async function readAllPracticeLines(
  host: LearningHost,
): Promise<{ lines: LabelledLine[]; sources: LearnedSource[] }> {
  const lines: LabelledLine[] = [];
  const sources: LearnedSource[] = [];
  for (const file of practiceFiles(host)) {
    const copied = (await readPracticeLines(host, file.path)) ?? [];
    lines.push(...copied);
    if (copied.length > 0) sources.push({ path: file.path, lines: copied.length });
  }
  return { lines, sources };
}

/**
 * The practice sheets in the vault, by set, with the lines copied on each
 * and the lines each asks for (its own prompts: a sheet keeps the lines it
 * was made with). The notebook from before practice files counts as the set
 * its prompts are; a notebook without prompts is no sheet.
 */
export async function practiceSheets(host: LearningHost): Promise<PracticeSheet[]> {
  const sheets: PracticeSheet[] = [];
  for (const file of practiceFiles(host)) {
    let set = practiceSetOf(file.name);
    let written = 0;
    let prompts = 0;
    try {
      const doc = await readPracticeDoc(host, file.path);
      if (doc) {
        set ??= practiceSetOfDoc(doc);
        written = copiedLines(doc).length;
        prompts = promptCount(doc);
      }
    } catch {
      // A sheet that does not parse is listed with nothing copied.
    }
    const practiceFile = file.name.toLowerCase().endsWith(PRACTICE_FILE_SUFFIX);
    if (prompts === 0 && !practiceFile) continue;
    sheets.push({
      path: file.path,
      title: file.name
        .replace(/\.practice\.md$/i, "")
        .replace(/\.notebook\.md$/i, "")
        .replace(/\.md$/i, ""),
      set,
      written,
      prompts: prompts || practicePrompts(set ?? 1).length,
    });
  }
  return sheets.sort((a, b) => (a.set ?? 0) - (b.set ?? 0) || a.title.localeCompare(b.title));
}

/**
 * Delete the learned model and the one before it: reading goes back to
 * Grape alone. The settings ask first (`deleteQuestion`); nothing else calls it.
 */
export async function deleteLearnedModel(host: LearningHost): Promise<void> {
  const adapter = host.app.vault.adapter;
  for (const previous of [false, true]) {
    const file = learnedModelPath(host.pluginDir, previous, host.baseId);
    if (await adapter.exists(file)) await adapter.remove(file);
  }
  delete host.settings[learnedKey(host.baseId)];
  delete host.settings[previousKey(host.baseId)];
  await host.saveSettings();
  host.reloadReader();
  new Notice(t("ai.learning.deleted"));
}

/**
 * Go back to the model before the last learning: the two files swap, and so
 * do their records, so the same action goes forward again.
 */
export async function swapWithPrevious(host: LearningHost): Promise<void> {
  const adapter = host.app.vault.adapter;
  const file = learnedModelPath(host.pluginDir, false, host.baseId);
  const previous = learnedModelPath(host.pluginDir, true, host.baseId);
  if (!(await adapter.exists(previous))) return;
  const swap = `${file}.swap`;
  const had = await adapter.exists(file);
  if (had) await adapter.rename(file, swap);
  await adapter.rename(previous, file);
  if (had) await adapter.rename(swap, previous);
  const key = learnedKey(host.baseId);
  const prevKey = previousKey(host.baseId);
  const [now, before] = [host.settings[key], host.settings[prevKey]];
  if (before) host.settings[key] = before;
  else delete host.settings[key];
  if (now) host.settings[prevKey] = now;
  else delete host.settings[prevKey];
  host.settings.useLearnedHandwriting = true;
  await host.saveSettings();
  host.reloadReader();
  new Notice(t("ai.learning.swapped"));
}

/** Save a tuned model: the old one becomes the previous one. */
async function saveLearned(host: LearningHost, tuned: HwrTuned): Promise<void> {
  const adapter = host.app.vault.adapter;
  const file = learnedModelPath(host.pluginDir, false, host.baseId);
  const previous = learnedModelPath(host.pluginDir, true, host.baseId);
  const folder = learnedFolder(host.pluginDir, host.baseId);
  if (!(await adapter.exists(folder))) await adapter.mkdir(folder);
  if (await adapter.exists(file)) {
    if (await adapter.exists(previous)) await adapter.remove(previous);
    await adapter.rename(file, previous);
  }
  await adapter.writeBinary(file, tuned.bytes);
}

/**
 * The reminder to learn again (`relearnDue`): the learn icon (the AI menu's),
 * a title, how many words, and a button that starts learning. It stays
 * until tapped; a tap anywhere else on it closes it, as on any notice.
 */
export function showRelearnNotice(fresh: number, learned: boolean, learn: () => void): Notice {
  return learnNotice(relearnText(fresh, learned), learned, learn);
}

/**
 * The same card, when a new Grape replaced the one the writer's model
 * was learned from (`newGrapeOfferDue`): learning again reads the practice
 * sheets already written.
 */
export function showNewGrapeNotice(base: string, learn: () => void): Notice {
  return learnNotice(newGrapeText(base), true, learn);
}

/**
 * At start-up: offer to learn again when this Grape replaced the one
 * the writer's model was learned from. Only once the new Grape is on the
 * device (it is downloaded when reading first needs it), so the button can
 * learn at once; until then it waits for a later start. Counted before it
 * shows; it comes back on later starts until the writer learns, NEW_GRAPE_ASKS
 * times at most.
 */
export async function offerNewGrape(host: LearningHost, learn: () => void): Promise<void> {
  if (!newGrapeOfferDue(host.settings, host.baseId)) return;
  if (!(await host.baseHere())) return;
  const asked = host.settings.newGrapeAsked;
  host.settings.newGrapeAsked = {
    base: host.baseId,
    times: asked?.base === host.baseId ? asked.times + 1 : 1,
  };
  void host.saveSettings();
  showNewGrapeNotice(host.baseId, learn);
}

function learnNotice(
  text: { title: string; body: string },
  learned: boolean,
  learn: () => void,
): Notice {
  const notice = new Notice(
    createFragment((fragment) => {
      const card = fragment.createDiv({ cls: "goodobsidian-relearn-notice" });
      setIcon(card.createDiv({ cls: "goodobsidian-relearn-notice-icon" }), "graduation-cap");
      const words = card.createDiv({ cls: "goodobsidian-relearn-notice-words" });
      words.createDiv({ cls: "goodobsidian-relearn-notice-title", text: text.title });
      words.createDiv({ cls: "goodobsidian-relearn-notice-body", text: text.body });
      const button = card.createEl("button", {
        cls: "goodobsidian-relearn-notice-button mod-cta",
        text: learned ? t("ai.learning.learnAgain") : t("ai.learn.learnNow"),
      });
      button.addEventListener("click", (event) => {
        event.stopPropagation();
        notice.hide();
        learn();
      });
    }),
    0,
  );
  return notice;
}

/** A run in progress: how far along, and since when. */
export interface LearningProgress {
  step: number;
  steps: number;
  startedAt: number;
}

/** "Learning · 34 % · about 2 min left": what the Learn now button says while it runs. */
export function progressLabel(progress: LearningProgress, at: number): string {
  const share = Math.round((100 * progress.step) / progress.steps);
  if (progress.step === 0) return t("ai.learning.starting");
  const left = ((at - progress.startedAt) / progress.step) * (progress.steps - progress.step);
  return t("ai.learning.progress", { share, minutes: Math.max(1, Math.round(left / 60000)) });
}

/**
 * The plugin's one learning run at a time. It outlives the settings tab:
 * the tab subscribes to show its progress, and closing the tab leaves it
 * running. The outcome is told in a notice, and in the settings next time.
 */
export class HandwritingLearner {
  private client: HwrWorkerClient | null = null;
  private current: LearningProgress | null = null;
  private stopped = false;
  private readonly listeners = new Set<() => void>();
  private readonly presenters = new Set<(result: LearnResult) => void>();

  constructor(private readonly host: () => LearningHost) {}

  /** The run in progress, or null. */
  get progress(): LearningProgress | null {
    return this.current;
  }

  /** Called on every change of progress, and when a run ends; returns the unsubscribe. */
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit(): void {
    for (const listener of [...this.listeners]) listener();
  }

  /** Learn from every practice file, in the background. Does nothing while a run is on. */
  async start(): Promise<void> {
    if (this.current) return;
    const host = this.host();
    // Practice lines first, then corrected words: every fifth is held out
    // for the gate, so both kinds are tested.
    const practice = await readAllPracticeLines(host);
    const corrections = await readCorrectionLines(host);
    const lines = [...practice.lines, ...corrections];
    if (lines.length < MIN_PRACTICE_LINES) {
      new Notice(t("ai.learning.needMore", { min: MIN_PRACTICE_LINES, count: lines.length }), 8000);
      return;
    }
    const base = await host.baseModel();
    if (!base) {
      new Notice(t("ai.learning.noBase"), 8000);
      return;
    }
    // The learned model this run would replace: the new one must beat it too.
    const rival = await readLearnedModel(host);
    this.stopped = false;
    const startedAt = Date.now();
    this.current = { step: 0, steps: LEARN_STEPS, startedAt };
    this.emit();
    let tuned: HwrTuned | null = null;
    try {
      const { HwrWorkerClient } = await import("../recognition/hwr/client");
      const client = new HwrWorkerClient();
      this.client = client;
      tuned = await client.tune(
        base,
        lines,
        LEARN_STEPS,
        "grape-1.0, learned",
        (p: HwrProgress) => {
          if (this.current) this.current = { ...this.current, step: p.step, steps: p.steps };
          this.emit();
        },
        rival ?? undefined,
      );
    } catch (error) {
      // The corrections are untouched: they still count as new, for the next run.
      if (!this.stopped) {
        this.tell({ kind: "failed", message: errorMessage(error) }, () => {
          new Notice(t("ai.learning.stoppedError", { message: errorMessage(error) }), 10000);
        });
      }
      this.finish();
      return;
    }
    this.finish();
    // A run that finished has had its say on these corrections: the next
    // reminder counts from here (a failed or stopped one leaves it be).
    host.settings.relearnRemindedAt = corrections.length;
    await host.saveSettings();
    await this.conclude(host, tuned, practice.sources, corrections.length, startedAt);
  }

  /** Stop the run; nothing is saved, and nothing is lost. */
  stop(): void {
    if (!this.current) return;
    this.stopped = true;
    this.finish();
    new Notice(t("ai.learning.stopped"));
  }

  private finish(): void {
    this.client?.terminate();
    this.client = null;
    this.current = null;
    this.emit();
  }

  /** Keep the result if it reads better, and say what came of it. */
  private async conclude(
    host: LearningHost,
    tuned: HwrTuned | null,
    sources: LearnedSource[],
    corrections: number,
    startedAt: number,
  ): Promise<void> {
    if (!tuned) {
      this.tell({ kind: "nothing" }, () => {
        new Notice(t("ai.learning.nothing"), 10000);
      });
      return;
    }
    const before = percent(tuned.before);
    const after = percent(tuned.after);
    if (!tuned.better && tuned.rival && tuned.after.errors < tuned.before.errors) {
      const rival = percent(tuned.rival);
      this.tell(
        { kind: "kept", tested: tuned.heldOut, kept: rival, learned: after, mine: true },
        () => {
          new Notice(t("ai.learning.keptMine", { tested: tuned.heldOut, after, rival }), 0);
        },
      );
      return;
    }
    if (!tuned.better) {
      const mine = tuned.rival !== undefined && tuned.rival !== null;
      this.tell(
        {
          kind: "kept",
          tested: tuned.heldOut,
          kept: mine && tuned.rival ? percent(tuned.rival) : before,
          learned: after,
          mine,
        },
        () => {
          new Notice(
            t(mine ? "ai.learning.keptYours" : "ai.learning.keptBuiltIn", {
              tested: tuned.heldOut,
              after,
              before,
            }),
            0,
          );
        },
      );
      return;
    }
    try {
      await saveLearned(host, tuned);
    } catch (error) {
      this.tell(
        {
          kind: "failed",
          message: t("ai.learning.saveFailedShort", { message: errorMessage(error) }),
        },
        () => {
          new Notice(t("ai.learning.saveFailed", { message: errorMessage(error) }), 10000);
        },
      );
      return;
    }
    // The replaced model's record goes with its file, to personal-prev.bin.
    const replaced = host.settings[learnedKey(host.baseId)];
    if (replaced) host.settings[previousKey(host.baseId)] = replaced;
    else delete host.settings[previousKey(host.baseId)];
    host.settings[learnedKey(host.baseId)] = {
      // When it started: words corrected while it ran are new to it (`newCorrections`).
      learnedAt: new Date(startedAt).toISOString(),
      lines: tuned.trained,
      tested: tuned.heldOut,
      before,
      after,
      sources,
      corrections,
    };
    // Just learned: read with it.
    host.settings.useLearnedHandwriting = true;
    await host.saveSettings();
    host.reloadReader();
    this.emit();
    this.tell({ kind: "better", tested: tuned.heldOut, before, after }, () => {
      new Notice(t("ai.learning.learned", { tested: tuned.heldOut, after, before }), 0);
    });
  }

  /**
   * While a Learn your handwriting window is open, it tells how a run ended
   * (`show`); with none open, a notice does. Returns the unsubscribe.
   */
  present(show: (result: LearnResult) => void): () => void {
    this.presenters.add(show);
    return () => this.presenters.delete(show);
  }

  private tell(result: LearnResult, notice: () => void): void {
    if (this.presenters.size === 0) {
      notice();
      return;
    }
    for (const show of [...this.presenters]) show(result);
  }

  dispose(): void {
    this.client?.terminate();
    this.client = null;
    this.current = null;
    this.listeners.clear();
    this.presenters.clear();
  }
}
