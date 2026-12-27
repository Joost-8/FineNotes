/**
 * Runs Ask AI's tools that need no notebook open: the vault's notes, read
 * and searched (`vault-context.ts`), a new note, FineNotes' handbook, the
 * list of a folder, a notebook of its own (`ask-made-notebooks.ts`) and a
 * setting, changed after the user's yes. A notebook's chat has one of these
 * and so has the chat on Home.
 */

import { type App, TFile, TFolder } from "obsidian";
import { english, t } from "../i18n/translate";
import type GoodObsidianPlugin from "../main";
import { isReviewLog } from "../model/flashcard-files";
import { isNotebookOwnFolder } from "../model/folder-notebook";
import { dialogChoices, stripInkSuffix } from "../model/new-notebook";
import type { PaperEntry } from "../model/paper-library";
import { templateFolderFor } from "../model/vault-folders";
import type { AskToolOutcome } from "../recognition/ai-client";
import type { AskAppCall } from "../recognition/ask-app-calls";
import { askSetting } from "../recognition/ask-app-settings";
import { AskDeeds } from "../recognition/ask-deeds";
import type { AskPageCall } from "../recognition/ask-page-calls";
import type { AskPermit } from "../recognition/ask-session";
import type { AskToolCall } from "../recognition/ask-tools";
import { helpEntries, helpText } from "../recognition/finenotes-help";
import {
  type AskVaultScope,
  VAULT_OFF_TEXT,
  docText,
  freeNotePath,
  inScope,
  insideFolder,
  isSyncConflict,
  isTranscriptFile,
  linkedNotesText,
  newNoteFolder,
  newNoteText,
  noteFileName,
  readSlice,
  resolveNotePath,
  scopeFolder,
  scopeText,
  vaultSearchText,
} from "../recognition/vault-context";
import { AskMadeNotebooks } from "./ask-made-notebooks";
import { papersText } from "./ask-page-tools";
import { changeSetting, settingNow, settingValueName } from "./ask-setting-values";
import { VaultPaperLibrary, templateNamesIn } from "./paper-library-host";
import { readClosedNotebook } from "./notebook-transaction";
import { VaultContextSource } from "./vault-context-source";

/** Most lines `list_library` gives. */
const MAX_LISTED = 300;

/** The calls run here; the others need the open notebook. */
export type AskLibraryCall =
  | Extract<
      AskToolCall,
      { tool: "search_vault" | "read_note" | "linked_notes" | "create_note" | "finenotes_help" }
    >
  | AskAppCall
  | (AskPageCall & { notebook: string });

const TOOLS: ReadonlySet<string> = new Set<AskLibraryCall["tool"]>([
  "search_vault",
  "read_note",
  "linked_notes",
  "create_note",
  "finenotes_help",
  "list_library",
  "create_notebook",
  "list_papers",
  "change_setting",
]);

export interface AskLibraryHost {
  readonly app: App;
  readonly plugin: GoodObsidianPlugin;
  /** The open notebook's path; "" on Home. */
  notebook: () => string;
  scope: () => AskVaultScope;
  /** The folder a chat without a notebook keeps to, when it is about one. */
  within?: () => string | null;
  /** Asks the user in the chat; false when they say no. */
  permit: (question: AskPermit) => Promise<boolean>;
}

const failed = (text: string): AskToolOutcome => ({ text, isError: true });

export class AskLibraryTools {
  /** What was done outside the open notebook's pages, to take back from the chat. */
  readonly deeds = new AskDeeds();
  private readonly made: AskMadeNotebooks;
  /** The vault as Ask AI reads it, kept for a few seconds across tool calls. */
  private source: VaultContextSource | null = null;
  /** Notes written in this chat as it left them, by lower-case title: the only ones it may rewrite. */
  private readonly notes = new Map<string, { path: string; text: string }>();

  constructor(private readonly host: AskLibraryHost) {
    const { app, plugin } = host;
    this.made = new AskMadeNotebooks(
      {
        app,
        paperWidth: () => plugin.settings.paperWidth,
        isNotebook: (path) => this.isNotebook(path),
        choices: () => dialogChoices(plugin.settings.lastNotebookChoices),
        create: (title, choices, folder, build) =>
          plugin.createNotebook(title, choices, folder, build, undefined, false),
        papers: () => this.papers(),
        templates: () => templateNamesIn(app, templateFolderFor(plugin.settings)),
        images: () => plugin.settings.imagesFolder || undefined,
      },
      this.deeds,
    );
  }

  /** Whether `call` is run here. */
  static takes(call: AskToolCall): call is AskLibraryCall {
    return TOOLS.has(call.tool) || ("notebook" in call && call.notebook !== undefined);
  }

  /** The reach changed: the vault is read afresh. */
  reset(): void {
    this.source = null;
  }

  async run(call: AskLibraryCall, answer: number): Promise<AskToolOutcome> {
    switch (call.tool) {
      case "search_vault":
      case "read_note":
      case "linked_notes":
        return this.readVault(call);
      case "create_note":
        return this.createNote(call.title, call.text, call.replace);
      case "finenotes_help":
        return { text: helpText(call.query, helpEntries(call.query, english)) };
      case "list_library":
        return this.list(call.folder);
      case "list_papers":
        return { text: papersText(await this.papers()) };
      case "create_notebook": {
        const notebook = this.host.notebook();
        const out = await this.made.create(
          call,
          notebook ? scopeFolder(notebook) : undefined,
          answer,
        );
        this.reset();
        return out;
      }
      case "change_setting":
        return this.changeSetting(call.setting, call.value, answer);
      default:
        return this.made.run(call, answer);
    }
  }

  /** The papers the user made or added. */
  private papers(): Promise<PaperEntry[]> {
    const { app, plugin } = this.host;
    return new VaultPaperLibrary(
      app,
      () => templateFolderFor(plugin.settings),
      () => undefined,
    ).list();
  }

  private isNotebook(path: string): boolean {
    const file = this.host.app.vault.getFileByPath(path);
    return file !== null && this.host.plugin.isInkFile(file);
  }

  /** What the lookups' reach is reckoned from: the open notebook, or the folder the chat is about. */
  private from(): string {
    const within = this.host.within?.() ?? null;
    return within === null ? this.host.notebook() : insideFolder(within);
  }

  /** `search_vault`, `read_note` and `linked_notes`: the notes the settings let Ask AI read, as text. */
  private async readVault(
    call: Extract<AskToolCall, { tool: "search_vault" | "read_note" | "linked_notes" }>,
  ): Promise<AskToolOutcome> {
    const { app } = this.host;
    const scope = this.host.scope();
    const notebook = this.host.notebook();
    if (scope === "off") return failed(VAULT_OFF_TEXT);
    if (call.tool === "linked_notes") {
      return { text: this.links(notebook, call.direction, scope) };
    }
    this.source ??= new VaultContextSource(
      app,
      (file) => this.host.plugin.isInkFile(file),
      (file) => readClosedNotebook(app, file, this.host.plugin.settings.paperWidth),
    );
    const from = this.from();
    const docs = await this.source.docs(from, scope);
    if (call.tool === "search_vault") {
      return { text: vaultSearchText(docs, call.query, scopeText(from, scope)) };
    }
    const found = resolveNotePath(
      call.path,
      docs.map((doc) => doc.path),
    );
    if ("error" in found) {
      const own = notebook ? resolveNotePath(call.path, [notebook]) : found;
      return failed(
        "path" in own
          ? "That is this notebook: use read_pages or search_notebook for it."
          : found.error,
      );
    }
    const doc = docs.find((d) => d.path === found.path);
    if (!doc) return failed(`${found.path} cannot be read now.`);
    return { text: readSlice(doc.path, doc.kind, docText(doc), call.from) };
  }

  private links(notebook: string, direction: "both" | "to" | "from", scope: AskVaultScope): string {
    const { resolvedLinks: links, unresolvedLinks: loose } = this.host.app.metadataCache;
    const outgoing = Object.keys(links[notebook] ?? {});
    // [[Week 4]] does not resolve to Week 4.notebook.md, but it is a link to it all the same.
    const name = stripInkSuffix(notebook.slice(notebook.lastIndexOf("/") + 1)).toLowerCase();
    const incoming = [
      ...Object.keys(links).filter((from) => links[from]?.[notebook] !== undefined),
      ...Object.keys(loose).filter((from) =>
        Object.keys(loose[from] ?? {}).some(
          (target) => target.split("/").pop()?.toLowerCase() === name,
        ),
      ),
    ];
    return linkedNotesText(
      direction === "from" ? [] : outgoing,
      direction === "to" ? [] : incoming,
      (path) => /\.(md|pdf)$/i.test(path) && inScope(path, notebook, scope),
    );
  }

  /**
   * `create_note`: a new Markdown note beside the notebook, which the
   * answer links to. Never someone's note: a taken name gets a number, and
   * `replace` rewrites only a note Ask itself wrote in this chat, to correct
   * it, and only while nobody changed it since: there is no way back.
   */
  private async createNote(title: string, text: string, replace: boolean): Promise<AskToolOutcome> {
    const notebook = this.host.notebook();
    const vault = this.host.app.vault;
    const name = noteFileName(title);
    const link = (path: string, base: string): string => `[[${path.replace(/\.md$/, "")}|${base}]]`;
    if (replace) {
      const own = this.notes.get(name.toLowerCase());
      const file = own ? vault.getFileByPath(own.path) : null;
      if (!own || !file) {
        return failed(
          `You wrote no note called “${name}” in this chat, so there is nothing to rewrite: notes you did not write are never changed.`,
        );
      }
      const next = newNoteText(text, notebook);
      let changed = false;
      await vault.process(file, (now) => {
        changed = now !== own.text;
        return changed ? now : next;
      });
      if (changed) {
        return failed(
          `${file.path} was changed after you wrote it, so it was left alone. Say so, and write the correction as a new note under another title, or in your answer.`,
        );
      }
      own.text = next;
      return {
        text: `Rewrote ${file.path}. Link to it in your answer as ${link(file.path, file.basename)}.`,
        done: t("view.ask.doneNoteFixed", { name: file.basename }),
      };
    }
    const path = freeNotePath(
      newNoteFolder(notebook),
      name,
      (p) => vault.getAbstractFileByPath(p) !== null,
    );
    const written = newNoteText(text, notebook);
    const file = await vault.create(path, written);
    this.notes.set(name.toLowerCase(), { path: file.path, text: written });
    // Not opened: that would take the tab, or the focus, from what the chat is about.
    return {
      text: `Wrote the new note ${file.path}. Link to it in your answer as ${link(file.path, file.basename)}. To correct it, call create_note again with this title and replace: true.`,
      done: t("view.ask.doneNote", { name: file.basename }),
    };
  }

  /** `list_library`: what is in one folder, a line each. */
  private list(asked: string): AskToolOutcome {
    const { vault } = this.host.app;
    const scope = this.host.scope();
    const notebook = this.host.notebook();
    if (scope === "off") return failed(VAULT_OFF_TEXT);
    const from = this.from();
    const top = scope === "vault" ? "" : scopeFolder(from);
    const path = asked || top;
    if (top && path !== top && !path.startsWith(`${top}/`)) {
      return failed(`You may read only ${scopeText(from, scope)}.`);
    }
    const folder = path ? vault.getFolderByPath(path) : vault.getRoot();
    if (!folder) return failed(`There is no folder “${path}”.`);
    const lines: [rank: number, line: string][] = [];
    for (const child of folder.children) {
      if (child.name.startsWith(".")) continue;
      if (child instanceof TFolder) {
        // Where a notebook keeps its pages is not a folder of the user's.
        if (child.name === "Pages" || child.name.startsWith("pages-")) continue;
        const own = notebookIn(child);
        if (own) lines.push([1, `Notebook: ${own.path}`]);
        else lines.push([0, `Folder: ${child.path}`]);
      } else if (child instanceof TFile && !isSyncConflict(child.path)) {
        if (this.isNotebook(child.path)) {
          const open = child.path === notebook ? " (the open one)" : "";
          lines.push([1, `Notebook: ${child.path}${open}`]);
        } else if (
          child.extension === "md" &&
          !isTranscriptFile(child.path) &&
          !isReviewLog(child.path)
        ) {
          lines.push([2, `Note: ${child.path}`]);
        } else if (child.extension === "pdf") lines.push([3, `PDF: ${child.path}`]);
      }
    }
    if (lines.length === 0) return { text: "Nothing." };
    lines.sort(([a, x], [b, y]) => a - b || x.localeCompare(y, undefined, { numeric: true }));
    const more = lines.length - MAX_LISTED;
    return {
      text: [
        ...lines.slice(0, MAX_LISTED).map(([, line]) => line),
        ...(more > 0 ? [`… and ${more} more.`] : []),
      ].join("\n"),
    };
  }

  /** `change_setting`: only after the user's yes, and to take back afterwards. */
  private async changeSetting(id: string, value: string, answer: number): Promise<AskToolOutcome> {
    const setting = askSetting(id);
    if (!setting) return failed(`There is no setting "${id}".`);
    const { plugin } = this.host;
    const before = settingNow(plugin, setting);
    const name = t(setting.title);
    const shown = settingValueName(setting, value);
    if (before === value) return { text: `"${english(setting.title)}" is already on ${value}.` };
    const allowed = await this.host.permit({
      title: t("ai.ask.permitSetting", { name }),
      from: settingValueName(setting, before),
      to: shown,
      ...(setting.line ? { line: t(setting.line) } : {}),
    });
    if (!allowed) {
      return failed("The user did not allow it. Do not try it again unless they ask.");
    }
    await changeSetting(plugin, setting, value);
    const step = (from: string, to: string) => async () => {
      // Changed by hand since: that stays.
      if (settingNow(plugin, setting) !== from) return t("view.ask.undoSettingChanged", { name });
      await changeSetting(plugin, setting, to);
      return null;
    };
    return {
      text: `"${english(setting.title)}" is now ${value}; it was ${before}. The user can take it back with the button beside it in this chat.`,
      done: t("view.ask.doneSetting", { name, value: shown }),
      change: this.deeds.record(answer, step(value, before), step(before, value)),
    };
  }
}

/** The notebook a folder is the own folder of, or null. */
function notebookIn(folder: TFolder): TFile | null {
  const entries = folder.children.map((child) => ({
    name: child.name,
    folder: child instanceof TFolder,
  }));
  if (!isNotebookOwnFolder(folder.name, entries)) return null;
  const file = folder.children.find(
    (child) =>
      child instanceof TFile &&
      /\.(notebook|page|ink)\.md$/i.test(child.name) &&
      stripInkSuffix(child.name) === folder.name,
  );
  return file instanceof TFile ? file : null;
}
