/**
 * The second looks at a blank notebook file (FineNotes#645), on a vault in
 * memory: which files open, and that every sign of ink keeps one held.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { App, TFile as ObsidianFile } from "obsidian";
import { emptyDocument } from "../../src/model/document";
import { devicePagesNotebookText } from "../../src/model/device-pages-writer";
import type { UnsavedJournalEntry } from "../../src/model/recovery-plan";
import { TFile } from "./fake-obsidian";
import { MemoryFolder } from "./memory-vault";

vi.mock("obsidian", () => import("./fake-obsidian"));
const { EmptyFileCheck, hasStrayPages } = await import("../../src/view/empty-file-check");

const NOW = 1_800_000_000_000;
const DIR = "Year 2/Pharmacology";
const EMPTY = `${DIR}/Jkjk.notebook.md`;

/** A vault of `files` (path to text), each last changed a minute ago. */
function vaultOf(files: Record<string, string>) {
  const texts = new Map(Object.entries(files));
  const nodes = new Map<string, TFile | MemoryFolder>();
  const folder = (path: string): MemoryFolder => {
    const known = nodes.get(path);
    if (known instanceof MemoryFolder) return known;
    const made = new MemoryFolder(path);
    nodes.set(path, made);
    if (path) folder(path.split("/").slice(0, -1).join("/")).children.push(made);
    return made;
  };
  for (const [path, text] of texts) {
    if (path.endsWith("/")) {
      folder(path.slice(0, -1));
      continue;
    }
    const file = new TFile(path, text.length);
    file.stat.ctime = file.stat.mtime = NOW - 60_000;
    file.parent = folder(path.split("/").slice(0, -1).join("/"));
    (file.parent as MemoryFolder).children.push(file);
    nodes.set(path, file);
  }
  const read = vi.fn((file: { path: string }) => Promise.resolve(texts.get(file.path) ?? ""));
  const all = [...nodes.values()];
  const app = {
    metadataCache: { getFileCache: () => null },
    vault: {
      getAllLoadedFiles: () => all,
      getMarkdownFiles: () => all.filter((n) => n instanceof TFile),
      read,
      cachedRead: read,
      adapter: {
        stat: (path: string) => Promise.resolve({ ...(nodes.get(path) as TFile).stat }),
      },
    },
  } as unknown as App;
  return { app, texts, read, file: nodes.get(EMPTY) as TFile as unknown as ObsidianFile };
}

const notebook = (id: string) => devicePagesNotebookText("Prose", emptyDocument(1024), id);
const page = (id: string) => `${DIR}/Pages/${id}/p1.ab12cd34.md`;

describe("hasStrayPages", () => {
  it.each<[string, Record<string, string>, boolean]>([
    ["nothing beside it", {}, false],
    ["pages of a notebook beside it", { [`${DIR}/A.notebook.md`]: notebook("aaaa1111") }, false],
    ["pages no notebook names", {}, true],
    ["pages beside another empty notebook", { [`${DIR}/B.notebook.md`]: "" }, true],
    ["pages named only by a notebook elsewhere", { "C.notebook.md": notebook("aaaa1111") }, true],
  ])("%s", async (what, others, stray) => {
    const pages: Record<string, string> =
      what === "nothing beside it" ? {} : { [page("aaaa1111")]: "x" };
    const { app, file } = vaultOf({ [EMPTY]: "", ...others, ...pages });
    expect(await hasStrayPages(app, file)).toBe(stray);
  });

  it("takes only page files for pages, and an empty folder with a made id for ones on their way", async () => {
    const none = vaultOf({
      [EMPTY]: "",
      [`${DIR}/Pages/Drafts/note.md`]: "x",
      "Archive/pages-old/list.md": "x",
    });
    expect(await hasStrayPages(none.app, none.file)).toBe(false);
    const coming = vaultOf({ [EMPTY]: "", [`${DIR}/Pages/zzzz9999/`]: "" });
    expect(await hasStrayPages(coming.app, coming.file)).toBe(true);
  });

  it.each([
    ["Jkjk.sync-conflict-20261231-120000-ABC", true],
    ["Jkjk 2", true],
    ["Jkjk (1)", true],
    ["jkjk (conflicted copy 2026-12-31)", true],
    ["Cold War conflicts", false],
    ["Jkjkology", false],
    ["Jkjk week 2", false],
  ])("pages named by %s alone are stray: %s", async (name, stray) => {
    const copy = `${DIR}/${name}.notebook.md`;
    const { app, file } = vaultOf({
      [EMPTY]: "",
      [copy]: notebook("aaaa1111"),
      [page("aaaa1111")]: "x",
    });
    expect(await hasStrayPages(app, file)).toBe(stray);
  });

  it("looks in the vault's one folder for pages, for notebooks anywhere", async () => {
    const pages = { "Ink/pages-aaaa1111/p1.ab12cd34.md": "x" };
    const lone = vaultOf({ [EMPTY]: "", ...pages });
    expect(await hasStrayPages(lone.app, lone.file)).toBe(true);
    const named = vaultOf({
      [EMPTY]: "",
      "C.notebook.md": notebook("Ink/pages-aaaa1111"),
      ...pages,
    });
    expect(await hasStrayPages(named.app, named.file)).toBe(false);
  });
});

describe("EmptyFileCheck", () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: NOW });
    vi.stubGlobal("window", globalThis);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  function start(
    vault: ReturnType<typeof vaultOf>,
    kept: { snapshots?: number; journal?: number[]; store?: () => Promise<never> } = {},
  ) {
    const calls: string[] = [];
    const state = { waiting: true };
    const entries = (kept.journal ?? []).map((ts) => ({ ts }) as UnsavedJournalEntry);
    const store = {
      evidenceOf: () =>
        kept.store?.() ??
        Promise.resolve({ backedUp: (kept.snapshots ?? 0) > 0, journal: entries }),
    };
    const check = new EmptyFileCheck(vault.app, store, () => undefined);
    check.start(vault.file, {
      waiting: () => state.waiting,
      arrived: (text) => calls.push(`arrived ${text}`),
      empty: (_text, journal) => calls.push(`empty ${journal.length}`),
      held: () => calls.push("held"),
    });
    return { calls, check, state };
  }

  it("opens a file that is simply empty after one more look", async () => {
    const { calls } = start(vaultOf({ [EMPTY]: "" }));
    await vi.advanceTimersByTimeAsync(999);
    expect(calls).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    expect(calls).toEqual(["empty 0"]);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(calls).toEqual(["empty 0"]);
  });

  it("gives back ink written on it that was never saved", async () => {
    const { calls } = start(vaultOf({ [EMPTY]: "" }), { journal: [NOW - 1000] });
    await vi.advanceTimersByTimeAsync(1000);
    expect(calls).toEqual(["empty 1"]);
  });

  it.each<[string, () => ReturnType<typeof start>]>([
    ["a backup of it here", () => start(vaultOf({ [EMPTY]: "" }), { snapshots: 1 })],
    ["older unsaved ink", () => start(vaultOf({ [EMPTY]: "" }), { journal: [NOW - 90_000] })],
    ["its page files beside it", () => start(vaultOf({ [EMPTY]: "", [page("aaaa1111")]: "x" }))],
    [
      "backups that cannot be read",
      () => start(vaultOf({ [EMPTY]: "" }), { store: () => Promise.reject(new Error("closed")) }),
    ],
    [
      "a backup store that never answers",
      () => start(vaultOf({ [EMPTY]: "" }), { store: () => new Promise<never>(() => undefined) }),
    ],
    [
      "a placeholder's size",
      () => {
        const vault = vaultOf({ [EMPTY]: "" });
        vault.file.stat.size = 530;
        return start(vault);
      },
    ],
  ])("stays held with %s, and says so once", async (_what, begin) => {
    const { calls } = begin();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(calls).toEqual(["held"]);
  });

  it("takes the text when a sync brings it, however late a look finds it", async () => {
    for (const [at, looks] of [
      [500, 1],
      [2000, 2],
      [9000, 3],
    ]) {
      const vault = vaultOf({ [EMPTY]: "" });
      // Being written: changed a moment ago.
      vault.file.stat.ctime = vault.file.stat.mtime = Date.now();
      const { calls } = start(vault);
      await vi.advanceTimersByTimeAsync(at);
      vault.texts.set(EMPTY, "ink");
      await vi.advanceTimersByTimeAsync(60_000);
      expect(calls).toEqual(["arrived ink"]);
      expect(vault.read).toHaveBeenCalledTimes(looks);
    }
  });

  it("looks again as soon as a new file has been quiet long enough", async () => {
    const vault = vaultOf({ [EMPTY]: "" });
    vault.file.stat.ctime = vault.file.stat.mtime = Date.now() - 7000;
    const { calls } = start(vault);
    await vi.advanceTimersByTimeAsync(3100);
    expect(calls).toEqual(["empty 0"]);
  });

  it("stays held when it cannot be read, and looks again", async () => {
    const vault = vaultOf({ [EMPTY]: "" });
    vault.read.mockRejectedValueOnce(new Error("evicted"));
    const { calls } = start(vault);
    await vi.advanceTimersByTimeAsync(1000);
    expect(calls).toEqual(["held"]);
    await vi.advanceTimersByTimeAsync(3000);
    expect(calls).toEqual(["held", "empty 0"]);
  });

  it("does nothing once the view has moved on or the check is stopped", async () => {
    const left = start(vaultOf({ [EMPTY]: "" }));
    left.state.waiting = false;
    const stopped = start(vaultOf({ [EMPTY]: "" }));
    stopped.check.stop();
    await vi.advanceTimersByTimeAsync(60_000);
    expect([...left.calls, ...stopped.calls]).toEqual([]);
  });
});
