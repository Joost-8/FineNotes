/**
 * The settings tab as Obsidian 1.13 drives it: the definitions it returns
 * (which rows, in what order, when each is shown), the conversions between
 * what a control shows and what `data.json` stores, and the rows it renders
 * itself (paper width, endpoint URL, notebook folder, API keys, OpenRouter).
 *
 * Wording is deliberately not pinned, apart from the words a row cannot do
 * without (the paper-width limits, a vendor's default model).
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AssetState, ModelAsset } from "../../src/downloads/model-manifest";

vi.mock("obsidian", () => import("../fakes/obsidian"));

const dialogs = vi.hoisted(() => ({
  keyModals: [] as Array<{
    title: string;
    placeholder: string;
    where: string;
    onSave: (key: string) => void;
  }>,
  confirms: [] as Array<{ title: string; message: string; cta: string }>,
  confirmAnswer: true,
  folderSuggests: [] as Array<{ inputEl: unknown; onPick: (path: string) => void }>,
  penModals: [] as Array<{
    pen: { type: string; color: string; size: number };
    index: number | null;
    pens: readonly unknown[];
    highlighterAlpha: number;
    onCustomColor?: (color: string) => void;
    onSave: (pen: { type: string; color: string; size: number }) => void;
  }>,
}));

vi.mock("../../src/ui/api-key-modal", () => ({
  ApiKeyModal: class {
    constructor(_app: unknown, options: (typeof dialogs.keyModals)[number]) {
      dialogs.keyModals.push(options);
    }
    open(): void {}
  },
}));
vi.mock("../../src/ui/confirm-modal", () => ({
  ConfirmModal: {
    confirm: (_app: unknown, options: (typeof dialogs.confirms)[number]) => {
      dialogs.confirms.push(options);
      return Promise.resolve(dialogs.confirmAnswer);
    },
  },
}));
vi.mock("../../src/view/saved-pen-modal", () => ({
  SavedPenModal: class {
    constructor(_app: unknown, options: (typeof dialogs.penModals)[number]) {
      dialogs.penModals.push(options);
    }
    open(): void {}
  },
}));
vi.mock("../../src/view/folder-suggest", () => ({
  FolderInputSuggest: class {
    constructor(_app: unknown, inputEl: unknown, onPick: (path: string) => void) {
      dialogs.folderSuggests.push({ inputEl, onPick });
    }
  },
}));

const { FakeEl, Menu, Platform, Setting } = await import("../fakes/obsidian");
const { DEFAULT_SETTINGS, GoodObsidianSettingTab, shortcutList } =
  await import("../../src/settings");
const { AUTO_RECOGNITION, SETTINGS_LINE_MAX, SETTINGS_SECTIONS } =
  await import("../../src/settings-data");
const { ShortcutStore } = await import("../../src/view/shortcut-store");
const { EINK_STORAGE_KEY, EinkScreen } = await import("../../src/view/eink-screen");
const { ExtensionHost } = await import("../../src/api/extension-host");
const { SHORTCUT_ACTIONS } = await import("../../src/model/shortcut-bindings");
const { t, useLanguage } = await import("../../src/i18n/translate");
const { ShortcutsModal } = await import("../../src/ui/shortcuts-modal");
const { PEN_SCALE } = await import("../../src/model/width-scale");
const { DEFAULT_MODELS, LLM_PROVIDER_ID, VENDOR_LABELS, VENDORS } =
  await import("../../src/recognition/llm-request");
const { DEFAULT_IMAGE_MODELS, imageUnsupportedReason } =
  await import("../../src/recognition/ai-image");
const { providerLabel } = await import("../../src/recognition/registry");
const { MANUAL_PROVIDER_ID } = await import("../../src/recognition/manual");
const { GRAPE_MODEL } = await import("../../src/recognition/hwr/grape-model");
const { speechAsset } = await import("../../src/audio/speech-models");
const { OCR_TIERS } = await import("../../src/recognition/ocr/ocr-model");
const { savedPenLabel } = await import("../../src/model/saved-pens");

type Settings = typeof DEFAULT_SETTINGS;
type FakeSetting = InstanceType<typeof Setting>;

// --- A fake plugin ------------------------------------------------------------

/** A downloaded file's store, holding one state and logging what is asked of it. */
function fakeStore(asset: ModelAsset, calls: string[]) {
  const listeners = new Set<() => void>();
  const store = {
    asset,
    state: { kind: "ready" } as AssetState,
    set(state: AssetState) {
      store.state = state;
      for (const l of listeners) l();
    },
    subscribe: (l: () => void) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    check: vi.fn(() => Promise.resolve(store.state)),
    download: vi.fn(() => {
      calls.push(`${asset.id}:download`);
      return Promise.resolve(true);
    }),
    redownload: vi.fn(() => {
      calls.push(`${asset.id}:redownload`);
      return Promise.resolve(true);
    }),
    remove: vi.fn(() => {
      calls.push(`${asset.id}:remove`);
      return Promise.resolve();
    }),
  };
  return store;
}

function makePlugin(overrides: Partial<Settings> = {}, keys: Record<string, string> = {}) {
  const calls: string[] = [];
  const settings: Settings = { ...structuredClone(DEFAULT_SETTINGS), ...overrides };
  const deviceStorage = new Map<string, string>();
  const grapeStore = fakeStore(GRAPE_MODEL, calls);
  const speechStore = fakeStore(speechAsset("whisper-base"), calls);
  // One store per OCR choice, as obsidianOcrDeps registers them (the chosen one is used).
  const ocrStores = OCR_TIERS.map((t) => fakeStore(t.asset, calls));
  const stores = [grapeStore, speechStore, ...ocrStores];
  /** The vault the learning rows look in: practice files and model files by path. */
  const files = new Map<string, string>();
  const learnerListeners = new Set<() => void>();
  const plugin = {
    settings,
    calls,
    keys: { secure: true },
    // A device that has not said it is an e-ink one: Auto leaves the E-ink screen off.
    eink: new EinkScreen({
      load: () => deviceStorage.get(EINK_STORAGE_KEY) ?? null,
      save: (choice) => {
        deviceStorage.set(EINK_STORAGE_KEY, choice);
      },
      bodies: () => [],
      apply: (on) => calls.push(`eink:${on}`),
    }),
    // No extension has added settings, unless a test adds one.
    api: new ExtensionHost({
      active: () => null,
      later: (deliver) => deliver(),
      log: () => undefined,
      settingsChanged: () => undefined,
    }),
    shortcuts: new ShortcutStore({
      loadLocalStorage: (key: string) => deviceStorage.get(key) ?? null,
      saveLocalStorage: (key: string, value: string) => {
        deviceStorage.set(key, value);
      },
    }),
    // No newer FineNotes known (update-notice.ts), unless a test says one is out.
    updates: {
      available: null as string | null,
      changed: vi.fn(),
      check: vi.fn(() => Promise.resolve()),
    },
    providers: new Map<string, unknown>([
      [MANUAL_PROVIDER_ID, {}],
      [LLM_PROVIDER_ID, {}],
    ]),
    saveSettings: vi.fn(() => {
      calls.push("save");
      return Promise.resolve();
    }),
    setDebugHud: vi.fn((on: boolean) => {
      calls.push(`debugHud:${on}`);
      settings.debugHud = on;
      return Promise.resolve();
    }),
    // As the plugin: both stored switches, and Grape offered when it reads.
    setHandwritingReader: vi.fn((choice: string) => {
      settings.handwritingOnDevice = choice !== "off";
      if (choice !== "off") settings.useLearnedHandwriting = choice === "mine";
      if (choice !== "off") calls.push("grape:offer:ask");
      return Promise.resolve();
    }),
    setPressureWidth: vi.fn((on: boolean) => {
      calls.push(`pressureWidth:${on}`);
      settings.pressureWidth = on;
      return Promise.resolve();
    }),
    files,
    ocr: {
      settingsChanged: vi.fn(() => calls.push("ocr:settings")),
      modelChanged: vi.fn(() => calls.push("ocr:model")),
    },
    removeOtherOcrModels: vi.fn(() => {
      calls.push("ocr:removeOthers");
      return Promise.resolve();
    }),
    models: {
      all: () => [...stores],
      get: (id: string) => stores.find((s) => s.asset.id === id),
    },
    speech: { store: () => speechStore },
    grape: {
      model: grapeStore,
      id: "grape-2",
      offer: vi.fn((how: string) => calls.push(`grape:offer:${how}`)),
    },
    // The reader: what model is loaded (none yet), and loading one.
    handwriting: {
      info: null as object | null,
      model: vi.fn(() => {
        calls.push("hwr:load");
        return Promise.resolve({});
      }),
    },
    learner: {
      progress: null as { step: number; steps: number; startedAt: number } | null,
      start: vi.fn(() => calls.push("learn")),
      stop: vi.fn(() => calls.push("stop")),
      subscribe: (l: () => void) => {
        learnerListeners.add(l);
        return () => learnerListeners.delete(l);
      },
    },
    learningHost: () => ({
      app: {
        vault: {
          getMarkdownFiles: () => [],
          getFileByPath: () => null,
          adapter: {
            exists: (path: string) => Promise.resolve(files.has(path)),
            read: (path: string) => Promise.resolve(files.get(path) ?? ""),
            stat: (path: string) =>
              Promise.resolve(
                files.has(path) ? { type: "file", size: files.get(path)?.length ?? 0 } : null,
              ),
            remove: (path: string) => {
              calls.push(`rm:${path}`);
              files.delete(path);
              return Promise.resolve();
            },
            rename: (from: string, to: string) => {
              files.set(to, files.get(from) ?? "");
              files.delete(from);
              return Promise.resolve();
            },
          },
        },
      },
      pluginDir: "plug",
      settings,
      baseId: "grape-2",
      saveSettings: () => {
        calls.push("save");
        return Promise.resolve();
      },
      reloadReader: () => calls.push("reload"),
      openNotebook: () => null,
      createPracticeFile: (set: number) => {
        calls.push(`practice:${set}`);
        return Promise.resolve(null);
      },
    }),
    closeSettings: vi.fn(() => calls.push("closeSettings")),
    modelReleased: vi.fn((id: string) => calls.push(`released:${id}`)),
    cancelOpenRouterConnect: vi.fn(() => calls.push("cancelConnect")),
    openLearnWindow: vi.fn(() => calls.push("learnWindow")),
    switchLlmVendor: vi.fn((vendor: Settings["llmVendor"]) => {
      calls.push("save");
      settings.llmVendor = vendor;
      return Promise.resolve();
    }),
    startOpenRouterConnect: vi.fn(() => {
      calls.push("startConnect");
      return Promise.resolve();
    }),
    apiKeyFor: (slot: string) => keys[slot] ?? "",
    aiSetup: () => ({
      vendor: settings.llmVendor,
      baseUrl: settings.llmBaseUrl,
      imageVendor: settings.imageVendor,
      hasKey: (slot: string) => (keys[slot] ?? "") !== "",
    }),
    storeApiKey: vi.fn((slot: string, key: string) => {
      calls.push(`store:${slot}:${key}`);
      keys[slot] = key;
      return true;
    }),
    removeApiKey: vi.fn((slot: string) => {
      calls.push(`remove:${slot}`);
      delete keys[slot];
    }),
    saveSavedPens: vi.fn((pens: Settings["savedPens"]) => {
      calls.push(`pens:${pens.length}`);
      settings.savedPens = pens.map((pen) => ({ ...pen }));
    }),
  };
  return plugin;
}

type Plugin = ReturnType<typeof makePlugin>;

function makeTab(plugin: Plugin) {
  const tab = new GoodObsidianSettingTab({} as never, plugin as never);
  const fake = tab as unknown as { updates: number; domRefreshes: number };
  const origUpdate = (tab as unknown as { update: () => void }).update.bind(tab);
  (tab as unknown as { update: () => void }).update = () => {
    plugin.calls.push("update");
    origUpdate();
  };
  return { tab, fake };
}

// --- Walking the definitions as Obsidian does --------------------------------

interface Def {
  name: string;
  desc?: string;
  aliases?: string[];
  searchable?: boolean | (() => boolean);
  visible?: boolean | (() => boolean);
  control?: {
    type: string;
    key: string;
    options?: Record<string, string>;
    placeholder?: string;
    min?: number;
    max?: number;
    step?: number;
  };
  render?: (setting: FakeSetting, group: unknown) => unknown;
  action?: (el: unknown, index: number) => unknown;
}

interface Row {
  heading: string;
  /** The section the row's group belongs to, "nav" for the list, "callouts" above it. */
  section: string;
  def: Def;
}

function rows(tab: InstanceType<typeof GoodObsidianSettingTab>): Row[] {
  const out: Row[] = [];
  for (const item of tab.getSettingDefinitions() as unknown[]) {
    const group = item as { type?: string; heading?: string; cls?: string; items?: Def[] };
    if (group.type === "group") {
      const section = /goodobsidian-sec-(\w+)/.exec(group.cls ?? "")?.[1] ?? group.cls ?? "";
      const name = section.replace(/^goodobsidian-(nav-group|callouts)$/, (_, kind: string) =>
        kind === "callouts" ? "callouts" : "nav",
      );
      for (const def of group.items ?? []) {
        out.push({ heading: group.heading ?? "", section: name, def });
      }
    } else out.push({ heading: "", section: "", def: item as Def });
  }
  return out;
}

function inSection(all: Row[], section: string): Row[] {
  return all.filter((r) => r.section === section);
}

function shown(def: Def): boolean {
  const v = def.visible;
  return v === undefined ? true : typeof v === "function" ? v() : v;
}

function kind(def: Def): string {
  if (def.control) return `${def.control.type}:${def.control.key}`;
  return def.render ? "render" : def.action ? "action" : "none";
}

/** Render one row as Obsidian does: name and description first, then `render`. */
function renderRow(def: Def): FakeSetting {
  const setting = new Setting();
  setting.setName(def.name);
  if (def.desc) setting.setDesc(def.desc);
  def.render?.(setting, {});
  return setting;
}

function named(all: Row[], name: string): Def {
  const row = all.find((r) => r.def.name === name);
  if (!row) throw new Error(`no row "${name}"`);
  return row.def;
}

/** The unnamed block that directly follows the row called `name`. */
function blockAfter(all: Row[], name: string, skip = 0): Def {
  const at = all.findIndex((r) => r.def.name === name);
  const def = all[at + 1 + skip]?.def;
  if (at < 0 || !def || def.name !== "") throw new Error(`no block after "${name}"`);
  return def;
}

/** One row per default saved pen, named as the pen. */
const DEFAULT_PEN_NAMES = DEFAULT_SETTINGS.savedPens.map((pen) => savedPenLabel(pen));
const MODELS = "Models on this device";
const SHORTCUTS = "Shortcuts";
const FOOTER = "Feedback and community";

/** The Shortcuts section's actions, by the sub-heading each is under. */
const TOOL_ACTIONS = SHORTCUT_ACTIONS.filter((action) => action.id.startsWith("tool."));
const shortcutCards = [
  ["Tools", TOOL_ACTIONS],
  [
    "Selection and editing",
    SHORTCUT_ACTIONS.filter((a) => a.groupKey === "toolbar.shortcut.group.selectionEditing"),
  ],
  [
    "View and zoom",
    SHORTCUT_ACTIONS.filter((a) => a.groupKey === "toolbar.shortcut.group.viewZoom"),
  ],
  [
    "Toolbar",
    SHORTCUT_ACTIONS.filter(
      (a) => a.groupKey === "toolbar.shortcut.group.tools" && !TOOL_ACTIONS.includes(a),
    ),
  ],
  ["Saved pens", SHORTCUT_ACTIONS.filter((a) => a.groupKey === "toolbar.shortcut.group.savedPens")],
] as const;

/**
 * The Shortcuts section, top to bottom: the line on how, the (hidden)
 * conflict callout, each sub-heading's actions, and Reset all.
 */
const SHORTCUT_ROWS = [
  ["Tools", "(block)", "render"],
  ["Tools", "(block)", "render"],
  ...shortcutCards.flatMap(([heading, actions]) =>
    actions.map((action) => [heading, action.label, "render"]),
  ),
  ["", "Reset all shortcuts", "render"],
] as const;

beforeEach(() => {
  // The pen icons are SVG made in the row's document: a stand-in document.
  vi.stubGlobal("activeDocument", {
    body: { hasClass: () => false },
    createElementNS: (_ns: string, tag: string) => new FakeEl(tag),
    defaultView: {
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    },
  });
  dialogs.keyModals.length = 0;
  dialogs.confirms.length = 0;
  dialogs.confirmAnswer = true;
  dialogs.folderSuggests.length = 0;
  dialogs.penModals.length = 0;
  Platform.isIosApp = false;
  Platform.isTablet = false;
});

// --- Layout ------------------------------------------------------------------

/** "Models on this device", top to bottom. */
const MODEL_ROWS = [
  ["(block)", "render"],
  ["Voice · Whisper base", "render"],
  ["Size and language", "render"],
  ["Handwriting · Grape 3.0", "render"],
  ["Your handwriting model", "render"],
  ["Scanned pages · Fast", "render"],
] as const;

/** The head of Reading and voice: reading handwriting on this device. */
const READING_ROWS = [
  ["Read handwriting with", "dropdown:handwritingOnDevice"],
  ["Underline words it may have misread", "toggle:checkHandwrittenWords"],
  ["Calculate lines that end in =", "toggle:calcNotes"],
  ["Add up columns of numbers", "toggle:columnSums"],
  ["Learn your handwriting", "render"],
] as const;

describe("the rows", () => {
  it("list every shortcut in another language too", () => {
    const count = () => inSection(rows(makeTab(makePlugin()).tab), "shortcuts").length;
    const english = count();
    const german = JSON.parse(
      readFileSync(join(__dirname, "../../src/i18n/locales/de.json"), "utf8"),
    ) as Record<string, string>;
    useLanguage("de", german);
    try {
      expect(t("settings.shortcuts.heading")).not.toBe(SHORTCUTS);
      expect(count()).toBe(english);
    } finally {
      useLanguage("en");
    }
    expect(english).toBe(SHORTCUT_ROWS.length);
  });

  it("come in this order, section by section, under these sub-headings", () => {
    const { tab } = makeTab(makePlugin());
    const label = VENDORS.anthropic.label;
    expect(
      rows(tab).map((r) => [r.section, r.heading, r.def.name || "(block)", kind(r.def)]),
    ).toEqual([
      ["callouts", "", "(block)", "render"],
      ["nav", "", "(block)", "render"],
      ["nav", "", FOOTER, "render"],
      ["general", "", "Language", "render"],
      ["general", "", "Style", "render"],
      ["general", "", "Colours", "render"],
      ["general", "", "Simple look", "toggle:simpleLook"],
      ["general", "", "(block)", "render"],
      ["general", "", "Hide the status bar", "toggle:hideStatusBar"],
      ["general", "", "Hints for faster ways", "toggle:gestureHints"],
      ["general", "", "Keep tool options open or closed", "toggle:keepOptionsAcrossTools"],
      ["general", "", "Updates", "dropdown:checkForUpdates"],
      ["writing", "Pens", "Start with", "render"],
      ["writing", "Pens", "Saved pens", "render"],
      ...DEFAULT_PEN_NAMES.map((name) => ["writing", "Pens", name, "render"]),
      ["writing", "Gestures", "Two-finger double tap", "dropdown:twoFingerDoubleTap"],
      ["writing", "Gestures", "Two-finger tap", "dropdown:twoFingerTap"],
      ["writing", "Gestures", "One-finger double tap", "dropdown:oneFingerDoubleTap"],
      ["writing", "Gestures", "Lasso takes what it touches", "toggle:lassoTouches"],
      ["writing", "Gestures", "Drag to size text boxes", "toggle:textDragSize"],
      ["writing", "Stylus", "Stylus side button", "render"],
      ["writing", "Stylus", "Side buttons that turn the page", "toggle:penPageKeys"],
      ["writing", "Stylus", "Pressure-sensitive pens", "toggle:pressureWidth"],
      ["writing", "Stylus", "(block)", "render"],
      ["writing", "Stylus", "Pencil tilt", "toggle:pencilTilt"],
      ["writing", "Stylus", "E-ink screen", "render"],
      ["writing", "Colours", "Custom colors", "render"],
      ["pages", "Paper", "Page appearance", "dropdown:pageAppearance"],
      ["pages", "Paper", "Paper width", "render"],
      ["pages", "Paper", "Play GIFs", "toggle:playGifs"],
      ["pages", "New notebooks", "New notebooks go in", "render"],
      ["pages", "New notebooks", "Each notebook gets its own folder", "toggle:notebookOwnFolder"],
      ["pages", "New notebooks", "Ask where to put a shared PDF", "toggle:promptForSharedPdfs"],
      [
        "pages",
        "In Obsidian's file list",
        "New notebook in the right-click menu",
        "toggle:showNewNotebookInContextMenu",
      ],
      [
        "pages",
        "In Obsidian's file list",
        "Library button in the file explorer",
        "toggle:showNewNotebookInExplorer",
      ],
      [
        "pages",
        "In Obsidian's file list",
        "Show notebook folders as notebooks",
        "toggle:folderNotebooks",
      ],
      ["notes", "Ink inside Markdown notes", "Where Handwrite here saves", "render"],
      ["notes", "Ink inside Markdown notes", "Notebook for every sketch", "render"],
      [
        "notes",
        "Ink inside Markdown notes",
        "Handwriting blocks fit their ink",
        "toggle:handwriteGrows",
      ],
      ["notes", "Ink inside Markdown notes", "How to embed a notebook", "render"],
      ...SHORTCUT_ROWS.map(([heading, name, what]) => ["shortcuts", heading, name, what]),
      ...READING_ROWS.map(([name, what]) => ["reading", "Your handwriting", name, what]),
      ...MODEL_ROWS.map(([name, what]) => ["reading", MODELS, name, what]),
      ["ai", "Service", "AI service", "dropdown:llmVendor"],
      ["ai", "Service", "Endpoint URL", "render"],
      ["ai", "Service", "(block)", "render"],
      ["ai", "Service", "(block)", "render"],
      ["ai", "Service", "Connect OpenRouter", "render"],
      ["ai", "Service", "AI model", "text:llmModel"],
      ["ai", "Service", "Fallback model", "text:llmFallbackModel"],
      ["ai", "Service", `${label} API key`, "render"],
      ["ai", "Service", "(block)", "render"],
      ["ai", "Transcribing", "Handwriting recognition", "dropdown:recognitionProviderId"],
      ["ai", "Transcribing", "Transcribe pages with", "dropdown:transcribeVendor"],
      ["ai", "Transcribing", "Page transcription model", "text:llmTranscribeModel"],
      ["ai", "Transcribing", `${label} API key for transcription`, "render"],
      ["ai", "Recordings", "Transcribe recordings with", "dropdown:speechService"],
      ["ai", "Recordings", "Transcription model", "text:speechServiceModel"],
      ["ai", "Recordings", "Transcription server URL", "text:speechBaseUrl"],
      ["ai", "Recordings", "Groq API key for recordings", "render"],
      ["ai", "Ask AI", "Ask AI can read", "dropdown:askVaultScope"],
      ["ai", "Ask AI", "Show what each answer cost", "toggle:askShowCost"],
      ["ai", "Ask AI", "Skip compressed providers", "toggle:openRouterSkipCompressed"],
      ["ai", "Pictures", "Image generation", "dropdown:imageVendor"],
      ["ai", "Pictures", "(block)", "render"],
      ["ai", "Pictures", "Image model", "text:imageModel"],
      ["ai", "Pictures", `${label} API key for images`, "render"],
      ["files", "Stickers and templates", "Assets folder", "text:assetsFolder"],
      ["files", "Stickers and templates", "Stickers folder", "text:stickerFolder"],
      ["files", "Stickers and templates", "Templates folder", "text:templateFolder"],
      ["files", "Stickers and templates", "Template gallery", "text:templateGalleryUrl"],
      ...[
        ["Folder for pictures and PDFs", "imagesFolder"],
        ["Folder for recordings", "recordingsFolder"],
        ["Folder for recording transcripts", "transcriptsFolder"],
        ["Folder for AI chats", "chatsFolder"],
        ["Folder for PDF exports", "exportsFolder"],
        ["Folder for pages", "pagesFolder"],
      ].map(([name, key]) => [
        "files",
        "For notebooks without their own folder",
        name,
        `text:${key}`,
      ]),
      ["files", "Handwriting", "Handwriting model file", "text:hwrModelPath"],
      ["troubleshooting", "", "Input debug overlay", "toggle:debugHud"],
      ["troubleshooting", "", "Draw ahead of the pen", "toggle:predictInk"],
      ["troubleshooting", "", "Desynchronized canvas", "toggle:desynchronizedCanvas"],
    ]);
  });

  it("gives every setting a name and one short line, with no ⓘ and no More", () => {
    for (const vendor of ["anthropic", "custom", "openrouter", "google"] as const) {
      const plugin = makePlugin({ llmVendor: vendor, imageVendor: "openai" });
      for (const secure of [true, false]) {
        plugin.keys.secure = secure;
        const { tab } = makeTab(plugin);
        for (const { def } of rows(tab)) {
          expect(def.name).not.toBe("More");
          if (def.name === "") {
            expect(def.searchable).toBe(false);
            expect(def.render).toBeTypeOf("function");
          }
          if (typeof def.desc === "string") {
            expect(def.desc.length, def.name).toBeLessThanOrEqual(SETTINGS_LINE_MAX);
          }
        }
      }
    }
    const all = rows(makeTab(makePlugin()).tab);
    // These rows are drawn with their own line or none: a saved pen says its
    // own name, a model its state, an action only what its name cannot.
    const noLine = new Set([
      FOOTER,
      ...DEFAULT_PEN_NAMES,
      ...SHORTCUT_ACTIONS.filter((a) => !a.hint).map((a) => a.label),
      "Voice · Whisper base",
      "Handwriting · Grape 3.0",
      "Your handwriting model",
      "Scanned pages · Fast",
      "Learn your handwriting",
      // Only filled in while the service can make pictures.
      "Image model",
    ]);
    for (const { def } of all) {
      if (def.name && !noLine.has(def.name)) expect(def.desc, def.name).toBeTruthy();
    }
    // Two wrong readings of the mockup, kept out by what the code does.
    expect(named(all, "Lasso takes what it touches").desc).toMatch(/half/);
    expect(named(all, "New notebooks go in").desc).toMatch(/folder of the note/);
  });

  it("heads every setting with a drawing or a tile", () => {
    const { tab } = makeTab(makePlugin({ imageVendor: "openai" }));
    for (const { def, section } of rows(tab)) {
      if (!def.name || section === "nav" || DEFAULT_PEN_NAMES.includes(def.name)) continue;
      // A reference, not a setting: its cards take the whole row (Joost, 2026-11-26).
      if (def.name === "How to embed a notebook") continue;
      expect(tab.markOf(def.name), def.name).toBeDefined();
    }
    expect(tab.markOf("How to embed a notebook")).toBeUndefined();
    expect(tab.markOf("Pencil tilt")).toEqual({ art: "tilt" });
    expect(tab.markOf("Stickers folder")).toEqual({ icon: "sticker" });
  });
  it("finds every merged or renamed setting by its old words", () => {
    const { tab } = makeTab(makePlugin());
    const words = (name: string) => named(rows(tab), name).aliases ?? [];
    expect(words("Start with")).toEqual(
      expect.arrayContaining(["default tool", "default stroke size", "default ink color"]),
    );
    expect(words("Page appearance")).toEqual(expect.arrayContaining(["dark mode", "night mode"]));
    expect(words("New notebooks go in")).toContain("default folder for new notebooks");
    expect(words("Saved pens")).toEqual(expect.arrayContaining(["number key", "restore defaults"]));
    expect(words("Size and language")).toEqual(
      expect.arrayContaining(["voice model size", "spoken language"]),
    );
    expect(words("Your handwriting model")).toEqual(
      expect.arrayContaining([
        "learned handwriting model",
        "go back to the previous learned model",
        "delete my learned model",
      ]),
    );
    expect(words("Learn your handwriting")).toEqual(
      expect.arrayContaining(["write the practice sheets", "learn my handwriting"]),
    );
    expect(words("Style")).toEqual(expect.arrayContaining(["look", "theme"]));
    expect(words("Colours")).toEqual(expect.arrayContaining(["look", "palette"]));
    expect(words("Input debug overlay")).toContain("support");
    expect(words(FOOTER)).toEqual(
      expect.arrayContaining(["feedback", "report a bug", "Instagram", "YouTube"]),
    );
  });

  it("offers these choices", () => {
    const { tab } = makeTab(makePlugin());
    const all = rows(tab);
    const start = renderRow(named(all, "Start with"));
    expect(start.dropdowns[0].options).toEqual({
      pen: "Pen",
      highlighter: "Highlighter",
      eraser: "Eraser",
      select: "Select",
    });
    expect(start.dropdowns[1].options).toEqual(
      Object.fromEntries(PEN_SCALE.steps.map((s, i) => [String(s), String(i + 1)])),
    );
    expect(start.colors).toHaveLength(1);
    // Your model is offered once there is one (the learned-model tests below).
    expect(named(all, "Read handwriting with").control?.options).toEqual({
      off: "Off",
      grape: "Grape",
    });
    expect(Object.keys(named(all, "Page appearance").control?.options ?? {})).toEqual([
      "light",
      "dark",
      "system",
    ]);
    // Dark PDF pages and Desk live in the notebook's ⋯ menu, not here.
    expect(all.some((row) => row.def.name === "Dark PDF pages" || row.def.name === "Desk")).toBe(
      false,
    );
    // Automatic recognition is Cloud AI's own choice, right after it.
    expect(named(all, "Handwriting recognition").control?.options).toEqual({
      [MANUAL_PROVIDER_ID]: providerLabel(MANUAL_PROVIDER_ID),
      [LLM_PROVIDER_ID]: providerLabel(LLM_PROVIDER_ID),
      [AUTO_RECOGNITION]: "Cloud AI, by itself after you write",
    });
    expect(named(all, "AI service").control?.options).toEqual(VENDOR_LABELS);
    expect(Object.entries(named(all, "Image generation").control?.options ?? {})).toEqual([
      ["same", "Same as the AI service"],
      ["openai", "OpenAI (GPT Image)"],
      ["google", "Google (Gemini)"],
      ["openrouter", "OpenRouter"],
    ]);
    // These live where they are used now: the pen menu and the Zoom box's gear.
    for (const moved of [
      "Hide pen options while writing",
      "Highlighter opacity",
      "Straighten highlighter strokes",
      "Zoom box line spacing",
      "Zoom box auto-advance threshold",
      "Read with my model",
    ]) {
      expect(
        all.some((row) => row.def.name === moved),
        moved,
      ).toBe(false);
    }
  });

  it("names the vendor's default model where a model can be typed", () => {
    for (const vendor of ["anthropic", "openai", "google", "openrouter", "custom"] as const) {
      const { tab } = makeTab(makePlugin({ llmVendor: vendor }));
      const model = named(rows(tab), "AI model");
      expect(model.control?.placeholder).toBe(DEFAULT_MODELS[vendor]);
      expect(model.desc).toContain(DEFAULT_MODELS[vendor]);
    }
    for (const vendor of ["openai", "google", "openrouter"] as const) {
      const { tab } = makeTab(makePlugin({ imageVendor: vendor }));
      const model = named(rows(tab), "Image model");
      expect(model.control?.placeholder).toBe(DEFAULT_IMAGE_MODELS[vendor]);
      expect(model.desc).toContain(DEFAULT_IMAGE_MODELS[vendor]);
    }
  });
});

// --- Visibility --------------------------------------------------------------

describe("which rows show", () => {
  function visibleNames(plugin: Plugin): string[] {
    const { tab } = makeTab(plugin);
    const all = rows(tab);
    return all.map((r, i) => (shown(r.def) ? r.def.name || `(block ${i})` : "")).filter(Boolean);
  }

  it("warns about pressure only while it is on", () => {
    const off = visibleNames(makePlugin());
    const on = visibleNames(makePlugin({ pressureWidth: true }));
    const toggle = "Pressure-sensitive pens";
    expect(off[off.indexOf(toggle) + 1]).toBe("Pencil tilt");
    expect(on[on.indexOf(toggle) + 1]).toMatch(/^\(block \d+\)$/);
  });

  it("by default: no iPad tip, every AI row shown without asking", () => {
    const label = VENDORS.anthropic.label;
    const names = visibleNames(makePlugin());
    expect(names.slice(0, 4)).toEqual([
      // The list of sections, and the footer at its foot.
      expect.stringMatching(/^\(block \d+\)$/),
      FOOTER,
      "Language",
      "Style",
    ]);
    const from = names.indexOf("AI service");
    expect(names.slice(from, names.indexOf("Assets folder"))).toEqual([
      "AI service",
      "AI model",
      "Fallback model",
      `${label} API key`,
      "Handwriting recognition",
      "Transcribe pages with",
      "Page transcription model",
      "Transcribe recordings with",
      "Ask AI can read",
      "Show what each answer cost",
      "Image generation",
      // Claude makes no pictures: the callout saying so.
      expect.stringMatching(/^\(block \d+\)$/),
    ]);
  });

  it("says a newer FineNotes is out, above everything, with Obsidian's Update a tap away", () => {
    const quiet = rows(makeTab(makePlugin()).tab);
    expect(
      quiet.some((r) => r.def.name === "" && /is out/.test(renderRow(r.def).settingEl.textContent)),
    ).toBe(false);
    const plugin = makePlugin();
    plugin.updates.available = "2.4.2";
    const drawn = renderRow(inSection(rows(makeTab(plugin).tab), "callouts")[0].def);
    expect(drawn.settingEl.find("goodobsidian-callout-title")?.textContent).toMatch(
      /^FineNotes 2\.4\.2 is out/,
    );
    const opened: string[] = [];
    vi.stubGlobal("window", { open: (url: string) => opened.push(url) });
    try {
      drawn.settingEl.find("mod-cta")?.dispatch("click");
    } finally {
      vi.unstubAllGlobals();
    }
    expect(opened).toEqual(["obsidian://show-plugin?id=finenotes"]);
  });

  it("switching update checks tells the marks at once, and checks when switched on", async () => {
    const plugin = makePlugin();
    const { tab } = makeTab(plugin);
    expect(tab.getControlValue("checkForUpdates")).toBe("remind");
    await tab.setControlValue("checkForUpdates", "off");
    expect(plugin.settings.checkForUpdates).toBe(false);
    expect(tab.getControlValue("checkForUpdates")).toBe("off");
    expect(plugin.updates.changed).toHaveBeenCalledTimes(1);
    expect(plugin.updates.check).not.toHaveBeenCalled();
    await tab.setControlValue("checkForUpdates", "remind");
    expect(plugin.settings.checkForUpdates).toBe(true);
    expect(plugin.settings.updateReminders).toBe(true);
    expect(plugin.updates.check).toHaveBeenCalledTimes(1);
    expect(plugin.calls).toContain("save");
  });

  it('"Dot on the gear" keeps checking and stops the pop-up; the choice reads back', async () => {
    const plugin = makePlugin();
    const { tab } = makeTab(plugin);
    await tab.setControlValue("checkForUpdates", "dot");
    expect(plugin.settings.checkForUpdates).toBe(true);
    expect(plugin.settings.updateReminders).toBe(false);
    expect(tab.getControlValue("checkForUpdates")).toBe("dot");
    expect(plugin.updates.changed).toHaveBeenCalledTimes(1);
  });

  it("shows the Scribble tip on an iPad only, with what to do, until it is dismissed", () => {
    Platform.isIosApp = true;
    Platform.isTablet = true;
    const plugin = makePlugin();
    const { tab, fake } = makeTab(plugin);
    const tip = inSection(rows(tab), "callouts")[0].def;
    expect(shown(tip)).toBe(true);
    const drawn = renderRow(tip);
    expect(drawn.find("goodobsidian-callout-title")?.text).toMatch(/Scribble/);
    expect(drawn.find("goodobsidian-callout-detail")?.text).toMatch(/Apple Pencil → Scribble/);
    drawn.find("goodobsidian-callout-close")?.dispatch("click");
    expect(plugin.settings.scribbleTipDismissed).toBe(true);
    expect(plugin.calls).toContain("save");
    expect(fake.domRefreshes).toBe(1);
    expect(shown(tip)).toBe(false);
    Platform.isTablet = false;
    expect(shown(inSection(rows(makeTab(makePlugin()).tab), "callouts")[0].def)).toBe(false);
  });

  it("offers the two Shortcuts-app shortcuts on Apple devices only, as icons that open them", async () => {
    expect(rows(makeTab(makePlugin()).tab).some((r) => r.def.name === "Shortcuts app")).toBe(false);
    Platform.isIosApp = true;
    const opened: string[] = [];
    vi.stubGlobal("window", { open: (url: string) => opened.push(url) });
    try {
      const row = renderRow(named(rows(makeTab(makePlugin()).tab), "Shortcuts app"));
      expect(row.extras.map((b) => [b.icon, b.tooltip])).toEqual([
        ["notebook-pen", "Add the New notebook shortcut"],
        ["file-input", "Add the PDF to notebook shortcut"],
      ]);
      for (const button of row.extras) await button.click();
      expect(opened).toEqual([
        "https://www.icloud.com/shortcuts/cdeb33cd23444704b9e94b065ff899e3",
        "https://www.icloud.com/shortcuts/cd6784b331634661a7d46b4d050798bf",
      ]);
    } finally {
      vi.unstubAllGlobals();
      Platform.isIosApp = false;
    }
  });

  it("offers to hide the status bar on tablets only, and says when it goes on Android", () => {
    const row = () => named(rows(makeTab(makePlugin()).tab), "Hide the status bar");
    expect(row().visible).toBe(false);
    Platform.isTablet = true;
    Platform.isAndroidApp = true;
    try {
      expect(row().visible).toBe(true);
      expect(JSON.stringify(row())).toContain("while a notebook is in full screen");
    } finally {
      Platform.isAndroidApp = false;
    }
    Platform.isIosApp = true;
    expect(row().visible).toBe(true);
    expect(JSON.stringify(row())).toContain("the iPad's clock and battery");
  });

  it("offers automatic recognition as a choice of its own, stored as the two keys it always was", async () => {
    const plugin = makePlugin({ recognitionProviderId: LLM_PROVIDER_ID, autoRecognize: true });
    const { tab } = makeTab(plugin);
    expect(visibleNames(plugin)).not.toContain("Recognize automatically");
    // A vault that had the switch on reads as the automatic choice.
    expect(tab.getControlValue("recognitionProviderId")).toBe(AUTO_RECOGNITION);
    await tab.setControlValue("recognitionProviderId", MANUAL_PROVIDER_ID);
    expect(plugin.settings).toMatchObject({
      recognitionProviderId: MANUAL_PROVIDER_ID,
      autoRecognize: false,
    });
    await tab.setControlValue("recognitionProviderId", AUTO_RECOGNITION);
    expect(plugin.settings).toMatchObject({
      recognitionProviderId: LLM_PROVIDER_ID,
      autoRecognize: true,
    });
    expect(plugin.calls).toContain("save");
  });

  it("keeps a folder or model file typed before the merge, shown so it can be cleared", () => {
    const fresh = visibleNames(makePlugin());
    for (const gone of [
      "Stickers folder",
      "Templates folder",
      "Folder for recording transcripts",
      "Handwriting model file",
    ]) {
      expect(fresh, gone).not.toContain(gone);
    }
    expect(fresh).toContain("Assets folder");
    // An old default, or the one from before 2.6, is no folder of the user's.
    expect(
      visibleNames(
        makePlugin({
          stickerFolder: "FineNotes stickers",
          templateFolder: "FineNotes assets/Templates",
        }),
      ),
    ).not.toContain("Stickers folder");
    const chosen = visibleNames(
      makePlugin({
        stickerFolder: "Art/My stickers",
        templateFolder: "Paper",
        transcriptsFolder: "Lectures/Text",
        hwrModelPath: "FineNotes/handwriting/grape-s3.bin",
      }),
    );
    for (const kept of [
      "Stickers folder",
      "Templates folder",
      "Folder for recording transcripts",
      "Handwriting model file",
    ]) {
      expect(chosen, kept).toContain(kept);
    }
  });

  it("shows the endpoint rows for a custom endpoint, and checks its URL as it is typed", () => {
    const plugin = makePlugin({ llmVendor: "custom" });
    const { tab } = makeTab(plugin);
    const all = rows(tab);
    expect(shown(named(all, "Endpoint URL"))).toBe(true);
    expect(named(all, "Endpoint API key")).toBeDefined();
    const invalid = blockAfter(all, "Endpoint URL");
    const plainHttp = blockAfter(all, "Endpoint URL", 1);

    // Evaluated again on every refreshDomState, without new definitions.
    const cases: Array<[string, boolean, boolean]> = [
      ["", false, false],
      ["localhost:11434", true, false],
      ["http://nas.local:11434/v1", false, true],
      ["https://box.tailnet.ts.net/v1", false, false],
    ];
    for (const [url, bad, http] of cases) {
      plugin.settings.llmBaseUrl = url;
      expect([url, shown(invalid), shown(plainHttp)]).toEqual([url, bad, http]);
    }
    expect(renderRow(invalid).find("goodobsidian-callout")).toBeDefined();
    expect(renderRow(plainHttp).settingEl.textContent).toMatch(/HTTPS/);
  });

  it("hides the endpoint rows and their warnings for a cloud vendor", () => {
    const plugin = makePlugin({ llmVendor: "openai", llmBaseUrl: "http://x.local/v1" });
    const all = rows(makeTab(plugin).tab);
    expect(shown(named(all, "Endpoint URL"))).toBe(false);
    expect(shown(blockAfter(all, "Endpoint URL"))).toBe(false);
    expect(shown(blockAfter(all, "Endpoint URL", 1))).toBe(false);
  });

  it("offers skipping compressed providers only for OpenRouter", () => {
    const toggle = "Skip compressed providers";
    expect(visibleNames(makePlugin({ llmVendor: "openrouter" }))).toContain(toggle);
    for (const vendor of ["anthropic", "openai", "google", "custom"] as const) {
      expect(visibleNames(makePlugin({ llmVendor: vendor })), vendor).not.toContain(toggle);
    }
  });

  it("shows a recordings service's model, key and server only once one is chosen", () => {
    const rowsFor = (overrides: Partial<Settings>) => {
      const names = visibleNames(makePlugin(overrides));
      const from = names.indexOf("Transcribe recordings with");
      return names.slice(from, names.indexOf("Ask AI can read"));
    };
    expect(rowsFor({})).toEqual(["Transcribe recordings with"]);
    expect(rowsFor({ speechService: "groq" })).toEqual([
      "Transcribe recordings with",
      "Transcription model",
      "Groq API key for recordings",
    ]);
    // The chat's own key row already holds OpenAI's key.
    expect(rowsFor({ speechService: "openai", llmVendor: "openai" })).toEqual([
      "Transcribe recordings with",
      "Transcription model",
    ]);
    expect(rowsFor({ speechService: "custom" })).toEqual([
      "Transcribe recordings with",
      "Transcription model",
      "Transcription server URL",
      "Endpoint API key",
    ]);
  });

  it("offers the OpenRouter connect only for OpenRouter", () => {
    expect(visibleNames(makePlugin({ llmVendor: "openrouter" }))).toContain("Connect OpenRouter");
    expect(visibleNames(makePlugin({ llmVendor: "openai" }))).not.toContain("Connect OpenRouter");
  });

  it("warns when there is no keychain", () => {
    const plugin = makePlugin();
    plugin.keys.secure = false;
    const all = rows(makeTab(plugin).tab);
    const warning = blockAfter(all, `${VENDORS.anthropic.label} API key`);
    expect(shown(warning)).toBe(true);
    expect(renderRow(warning).settingEl.textContent).toMatch(/keychain/i);
  });

  it("explains why the chosen image vendor cannot make pictures", () => {
    const all = rows(makeTab(makePlugin()).tab);
    const why = blockAfter(all, "Image generation");
    expect(shown(why)).toBe(true);
    const callout = renderRow(why).find("goodobsidian-callout");
    expect(callout?.find("goodobsidian-callout-title")?.text).toBe(
      `${imageUnsupportedReason("anthropic")}.`,
    );
    expect(callout?.children).toHaveLength(1);
    expect(shown(named(all, "Image model"))).toBe(false);
  });

  it("asks for a separate image key only when pictures come from another vendor", () => {
    const same = rows(makeTab(makePlugin({ llmVendor: "openai" })).tab);
    expect(shown(named(same, "Image model"))).toBe(true);
    expect(shown(named(same, `${VENDORS.openai.label} API key for images`))).toBe(false);
    expect(shown(blockAfter(same, "Image generation"))).toBe(false);

    const other = rows(makeTab(makePlugin({ imageVendor: "google" })).tab);
    expect(shown(named(other, `${VENDORS.google.label} API key for images`))).toBe(true);
  });
});

// --- Values -------------------------------------------------------------------

describe("control values", () => {
  it("shows stored values in the controls' own units", () => {
    const plugin = makePlugin({
      defaultSize: 5,
      highlighterAlpha: 0.35,
      customColors: ["#ff8800", "#0ca"],
      defaultColor: "#223344",
      defaultTool: "eraser",
    });
    const { tab } = makeTab(plugin);
    expect(tab.getControlValue("defaultSize")).toBe("5");
    expect(tab.getControlValue("highlighterAlpha")).toBe(35);
    expect(tab.getControlValue("customColors")).toBe("#ff8800, #0ca");
    expect(tab.getControlValue("defaultColor")).toBe("#223344");
    expect(tab.getControlValue("defaultTool")).toBe("eraser");
    expect(tab.getControlValue("pressureWidth")).toBe(false);
  });

  it("sets Page appearance without touching Dark PDF pages, and redraws notebooks (FineNotes#67)", async () => {
    const plugin = Object.assign(makePlugin({ pageAppearance: "dark", invertPdfPages: false }), {
      applyPageAppearance: vi.fn(() => Promise.resolve()),
    });
    const { tab } = makeTab(plugin);
    await tab.setControlValue("pageAppearance", "system");
    expect([plugin.settings.pageAppearance, plugin.settings.invertPdfPages]).toEqual([
      "system",
      false,
    ]);
    expect(plugin.applyPageAppearance).toHaveBeenCalledOnce();
  });

  it("sets the tool, width and colour a note starts with from Start with", async () => {
    const plugin = makePlugin({ defaultSize: 5, defaultColor: "#223344" });
    const row = renderRow(named(rows(makeTab(plugin).tab), "Start with"));
    expect([row.dropdowns[0].value, row.dropdowns[1].value, row.colors[0].value]).toEqual([
      "pen",
      "5",
      "#223344",
    ]);
    await row.dropdowns[0].pick("highlighter");
    await row.dropdowns[1].pick("8");
    await row.colors[0].pick("#112233");
    expect([plugin.settings.defaultTool, plugin.settings.defaultSize]).toEqual(["highlighter", 8]);
    expect(plugin.settings.defaultColor).toBe("#112233");
  });

  it.each(["showNewNotebookInContextMenu", "showNewNotebookInExplorer"] as const)(
    "saves %s without requiring a restart",
    async (key) => {
      const plugin = makePlugin();
      const { tab } = makeTab(plugin);
      expect(plugin.settings[key]).toBe(true);
      await tab.setControlValue(key, !plugin.settings[key]);
      expect(plugin.settings[key]).toBe(false);
      expect(plugin.saveSettings).toHaveBeenCalledOnce();
    },
  );

  it("shows Hide pen options while writing from when it was a switch, and stores a choice", async () => {
    const plugin = makePlugin({ tuckPenOptionsOnWrite: true as never });
    const { tab } = makeTab(plugin);
    expect(tab.getControlValue("tuckPenOptionsOnWrite")).toBe("until-tap");
    await tab.setControlValue("tuckPenOptionsOnWrite", "until-lift");
    expect(plugin.settings.tuckPenOptionsOnWrite).toBe("until-lift");
    expect(plugin.saveSettings).toHaveBeenCalledOnce();
  });

  it("stores what a control sets in data.json's units", async () => {
    const plugin = makePlugin();
    const { tab } = makeTab(plugin);
    await tab.setControlValue("defaultSize", "4");
    await tab.setControlValue("highlighterAlpha", 40);
    await tab.setControlValue("customColors", " #ff8800,#00CCAA , #abc,red, #12345, #1234567,,");
    await tab.setControlValue("llmModel", "  claude-haiku-4-5 ");
    await tab.setControlValue("imageModel", " gpt-image-1\n");
    await tab.setControlValue("llmTranscribeModel", " claude-haiku-4-5\t");
    await tab.setControlValue("llmFallbackModel", " claude-sonnet-4-5 ");
    await tab.setControlValue("defaultColor", "#123456");
    expect(plugin.settings.defaultSize).toBe(4);
    expect(plugin.settings.highlighterAlpha).toBe(0.4);
    expect(plugin.settings.customColors).toEqual(["#ff8800", "#00CCAA", "#abc"]);
    expect(plugin.settings.llmModel).toBe("claude-haiku-4-5");
    expect(plugin.settings.imageModel).toBe("gpt-image-1");
    expect(plugin.settings.llmTranscribeModel).toBe("claude-haiku-4-5");
    expect(plugin.settings.llmFallbackModel).toBe("claude-sonnet-4-5");
    expect(plugin.settings.defaultColor).toBe("#123456");
    expect(plugin.saveSettings).toHaveBeenCalledTimes(8);
    expect(plugin.calls).not.toContain("update");
  });

  it("clears the custom colours with an empty field", async () => {
    const plugin = makePlugin({ customColors: ["#ff8800"] });
    await makeTab(plugin).tab.setControlValue("customColors", "");
    expect(plugin.settings.customColors).toEqual([]);
  });

  it("rebuilds the tab after the keys that change which rows exist", async () => {
    for (const [key, value] of [
      ["recognitionProviderId", LLM_PROVIDER_ID],
      ["imageVendor", "google"],
    ] as const) {
      const plugin = makePlugin();
      await makeTab(plugin).tab.setControlValue(key, value);
      expect(plugin.settings[key]).toBe(value);
      expect(plugin.calls).toEqual(["save", "update"]);
    }
  });

  it("cancels an OpenRouter connect in progress when the AI service changes", async () => {
    const plugin = makePlugin();
    await makeTab(plugin).tab.setControlValue("llmVendor", "google");
    expect(plugin.settings.llmVendor).toBe("google");
    expect(plugin.calls).toEqual(["cancelConnect", "save", "update"]);
  });

  it("hands the debug overlay to the plugin, which saves it itself", async () => {
    const plugin = makePlugin();
    await makeTab(plugin).tab.setControlValue("debugHud", true);
    expect(plugin.setDebugHud).toHaveBeenCalledWith(true);
    expect(plugin.calls).toEqual(["debugHud:true"]);
  });

  it("hands pressure to the plugin, which redraws open notebooks, and shows the warning", async () => {
    const plugin = makePlugin();
    await makeTab(plugin).tab.setControlValue("pressureWidth", true);
    expect(plugin.setPressureWidth).toHaveBeenCalledWith(true);
    expect(plugin.calls).toEqual(["pressureWidth:true", "update"]);
  });
});

// --- Rows the tab renders itself -------------------------------------------------

describe("e-ink screen", () => {
  it("offers Auto, On and Off, says what Auto does here, and keeps the choice on this device", async () => {
    const plugin = makePlugin();
    const all = rows(makeTab(plugin).tab);
    const def = named(all, "E-ink screen");
    expect(def.visible).toBe(true);
    const dropdown = renderRow(def).dropdowns[0];
    expect(dropdown.options).toEqual({ auto: "Auto (off)", on: "On", off: "Off" });
    expect(dropdown.value).toBe("auto");

    await dropdown.pick("on");
    expect(plugin.eink.choice).toBe("on");
    expect(plugin.eink.on).toBe(true);
    expect(plugin.calls).toContain("eink:true");
    // Kept per device, never in the synced settings.
    expect(plugin.calls).not.toContain("save");
    expect(renderRow(def).dropdowns[0].value).toBe("on");
  });

  it("is not offered on an iPad or iPhone", () => {
    Platform.isIosApp = true;
    try {
      expect(named(rows(makeTab(makePlugin()).tab), "E-ink screen").visible).toBe(false);
    } finally {
      Platform.isIosApp = false;
    }
  });
});

describe("paper width", () => {
  it("saves a whole number from 320 to 4096 and says in one red line why anything else is not", async () => {
    const plugin = makePlugin({ paperWidth: 1024 });
    const { tab } = makeTab(plugin);
    const setting = renderRow(named(rows(tab), "Paper width"));
    const error = setting.find("goodobsidian-field-error");
    const field = setting.texts[0];
    expect(field.value).toBe("1024");
    expect(error?.hasClass("is-hidden")).toBe(true);
    expect(error?.text).toContain("320");
    expect(error?.text).toContain("4096");

    const cases: Array<[string, number, boolean]> = [
      ["5000", 1024, true],
      ["319", 1024, true],
      ["abc", 1024, true],
      ["", 1024, true],
      ["320", 320, false],
      ["4096", 4096, false],
      ["1400px", 1400, false],
      ["800.9", 800, false],
    ];
    for (const [typed, stored, flagged] of cases) {
      await field.type(typed);
      expect([typed, plugin.settings.paperWidth, !error?.hasClass("is-hidden")]).toEqual([
        typed,
        stored,
        flagged,
      ]);
      expect(field.inputEl.hasClass("is-invalid")).toBe(flagged);
    }
    expect(plugin.saveSettings).toHaveBeenCalledTimes(4);
  });

  it("forgets a bad entry when the tab is drawn again", async () => {
    const all = rows(makeTab(makePlugin()).tab);
    await renderRow(named(all, "Paper width")).texts[0].type("99999");
    const again = renderRow(named(all, "Paper width"));
    expect(again.find("goodobsidian-field-error")?.hasClass("is-hidden")).toBe(true);
  });
});

describe("custom colors", () => {
  it("keeps the hex colours, marks the rest, and shows what was kept once left", async () => {
    const plugin = makePlugin({ customColors: ["#0ca"] });
    const field = renderRow(named(rows(makeTab(plugin).tab), "Custom colors")).texts[0];
    expect([field.value, field.placeholder]).toEqual(["#0ca", "#ff8800, #00ccaa"]);
    await field.type("#ff8800, red, #12345");
    expect(plugin.settings.customColors).toEqual(["#ff8800"]);
    expect(field.inputEl.hasClass("is-invalid")).toBe(true);
    await field.type("#ff8800, #00ccaa, ");
    expect(plugin.settings.customColors).toEqual(["#ff8800", "#00ccaa"]);
    expect(field.inputEl.hasClass("is-invalid")).toBe(false);
    await field.type("#ff8800, nope");
    field.inputEl.dispatch("blur");
    expect(field.value).toBe("#ff8800");
    expect(field.inputEl.hasClass("is-invalid")).toBe(false);
  });
});

describe("endpoint URL", () => {
  it("stores the URL trimmed and re-checks the warnings", async () => {
    const plugin = makePlugin({ llmVendor: "custom", llmBaseUrl: "http://old/v1" });
    const { tab, fake } = makeTab(plugin);
    const setting = renderRow(named(rows(tab), "Endpoint URL"));
    const field = setting.texts[0];
    expect(field.value).toBe("http://old/v1");
    expect(field.placeholder).toBe("http://localhost:11434/v1");
    expect(setting.settingEl.hasClass("goodobsidian-wide-text")).toBe(true);
    await field.type("  https://box.ts.net/v1 ");
    expect(plugin.settings.llmBaseUrl).toBe("https://box.ts.net/v1");
    expect(fake.domRefreshes).toBe(1);
    expect(plugin.saveSettings).toHaveBeenCalledTimes(1);
  });
});

describe("default folder for new notebooks", () => {
  it("stores a cleaned-up path, typed or picked", async () => {
    const plugin = makePlugin({ newNotebookFolder: "School" });
    const setting = renderRow(named(rows(makeTab(plugin).tab), "New notebooks go in"));
    const field = setting.texts[0];
    expect(field.value).toBe("School");
    expect(field.placeholder).toBe("Folder of the open note");
    await field.type(" School\\ Notes / ./");
    expect(plugin.settings.newNotebookFolder).toBe("School/Notes");

    expect(dialogs.folderSuggests).toHaveLength(1);
    expect(dialogs.folderSuggests[0].inputEl).toBe(field.inputEl);
    dialogs.folderSuggests[0].onPick("Journal/2026");
    expect(plugin.settings.newNotebookFolder).toBe("Journal/2026");
    expect(plugin.saveSettings).toHaveBeenCalledTimes(2);
  });
});

describe("OpenRouter connect", () => {
  it("connects, or reconnects when a key is already there", async () => {
    for (const [keys, text] of [
      [{}, "Connect OpenRouter"],
      [{ openrouter: "sk-or-1" }, "Reconnect"],
    ] as const) {
      const plugin = makePlugin({ llmVendor: "openrouter" }, { ...keys });
      const setting = renderRow(named(rows(makeTab(plugin).tab), "Connect OpenRouter"));
      expect(setting.buttons).toHaveLength(1);
      expect(setting.buttons[0].text).toBe(text);
      expect(setting.buttons[0].cta).toBe(true);
      await setting.buttons[0].click();
      expect(plugin.startOpenRouterConnect).toHaveBeenCalledTimes(1);
    }
  });
});

describe("API key rows", () => {
  function keyRow(plugin: Plugin, name: string): FakeSetting {
    return renderRow(named(rows(makeTab(plugin).tab), name));
  }

  it("says whether a key is set, never what it is", () => {
    const set = keyRow(
      makePlugin({}, { anthropic: "sk-ant-secret" }),
      "Anthropic (Claude) API key",
    );
    const status = set.find("goodobsidian-key-status");
    expect([status?.text, status?.hasClass("is-set")]).toEqual(["Set", true]);
    expect(set.buttons.map((b) => [b.text, b.cta])).toEqual([
      ["Replace", false],
      ["Remove", false],
    ]);
    expect(set.settingEl.textContent).not.toContain("sk-ant-secret");

    const unset = keyRow(makePlugin(), "Anthropic (Claude) API key");
    const none = unset.find("goodobsidian-key-status");
    expect([none?.text, none?.hasClass("is-set")]).toEqual(["Not set", false]);
    expect(unset.buttons.map((b) => [b.text, b.cta])).toEqual([["Add key", true]]);

    const custom = keyRow(makePlugin({ llmVendor: "custom" }), "Endpoint API key");
    expect(custom.find("goodobsidian-key-status")?.text).toBe("Not set (optional)");
    expect(custom.buttons.map((b) => [b.text, b.cta])).toEqual([["Add key", false]]);
  });

  it("says in one line where each key is kept and where it goes", () => {
    const { tab } = makeTab(makePlugin({ imageVendor: "openai" }));
    expect(named(rows(tab), "Anthropic (Claude) API key").desc).toBe(
      "In Obsidian's keychain; sent only to Anthropic (Claude).",
    );
    const insecure = makePlugin({ imageVendor: "openai" });
    insecure.keys.secure = false;
    expect(named(rows(makeTab(insecure).tab), "OpenAI (GPT) API key for images").desc).toBe(
      "In this vault's plugin data; sent only to OpenAI (GPT).",
    );
    expect(
      named(rows(makeTab(makePlugin({ llmVendor: "custom" })).tab), "Endpoint API key").desc,
    ).toBe("Optional. Sent only to your endpoint.");
  });

  it("adds a cloud key, cancelling a connect in progress, and redraws", async () => {
    const plugin = makePlugin();
    await keyRow(plugin, "Anthropic (Claude) API key").button("Add key").click();
    expect(dialogs.keyModals).toHaveLength(1);
    const modal = dialogs.keyModals[0];
    expect(modal.title).toBe("Anthropic (Claude) API key");
    expect(modal.placeholder).toBe("sk-…");
    expect(modal.where).toBe(
      "Saved in Obsidian's keychain on this device, not in the vault's files.",
    );
    modal.onSave("sk-ant-new");
    expect(plugin.calls).toEqual(["cancelConnect", "store:anthropic:sk-ant-new", "update"]);
  });

  it("adds an endpoint key without touching the OpenRouter connect", async () => {
    const plugin = makePlugin({ llmVendor: "custom" });
    plugin.keys.secure = false;
    await keyRow(plugin, "Endpoint API key").button("Add key").click();
    const modal = dialogs.keyModals[0];
    expect(modal.title).toBe("Endpoint API key");
    expect(modal.placeholder).toBe("(usually empty)");
    expect(modal.where).toBe("Saved in this vault's plugin data.");
    modal.onSave("local");
    expect(plugin.calls).toEqual(["store:custom:local", "update"]);
  });

  it("replaces a key through the same dialog", async () => {
    const plugin = makePlugin({ imageVendor: "google" }, { google: "AIza-old" });
    await keyRow(plugin, "Google (Gemini) API key for images").button("Replace").click();
    expect(dialogs.keyModals[0].title).toBe("Google (Gemini) API key");
  });

  it("removes a key only after confirming", async () => {
    const plugin = makePlugin({}, { anthropic: "sk-ant-1" });
    dialogs.confirmAnswer = false;
    await keyRow(plugin, "Anthropic (Claude) API key").button("Remove").click();
    expect(plugin.calls).toEqual([]);
    expect(dialogs.confirms[0]).toEqual({
      title: "Remove the Anthropic (Claude) key?",
      message: "AI features that need it stop working on this device until you add a key again.",
      cta: "Remove",
    });

    dialogs.confirmAnswer = true;
    await keyRow(plugin, "Anthropic (Claude) API key").button("Remove").click();
    expect(plugin.calls).toEqual(["remove:anthropic", "update"]);

    const custom = makePlugin({ llmVendor: "custom" }, { custom: "x" });
    await keyRow(custom, "Endpoint API key").button("Remove").click();
    expect(dialogs.confirms[2].title).toBe("Remove the endpoint key?");
  });
});

describe("the feedback footer", () => {
  it("links to Discussions, the bug report, Sponsors and FineNotes' accounts, in one line", () => {
    const opened: string[] = [];
    vi.stubGlobal("window", { open: (url: string) => opened.push(url) });
    try {
      const plugin = makePlugin();
      let reports = 0;
      Object.assign(plugin, { openReport: () => reports++ });
      const footer = renderRow(named(rows(makeTab(plugin).tab), FOOTER));
      expect(footer.settingEl.hasClass("goodobsidian-settings-footer")).toBe(true);
      const links = footer.settingEl.findAll("goodobsidian-footer-link");
      expect(links.map((l) => l.textContent)).toEqual([
        "Ideas and questions",
        "Report a bug",
        "",
        "X",
        "Instagram",
        "TikTok",
        "YouTube",
      ]);
      // The heart has no word; its name is its tooltip.
      expect(links[2].attrs["aria-label"]).toBe("Support FineNotes");
      for (const link of links) link.dispatch("click");
      // Report a bug searches the tips and the guide first; its last row opens GitHub.
      expect(reports).toBe(1);
      expect(opened).toEqual([
        "https://github.com/Joost-8/FineNotes/discussions",
        "https://github.com/sponsors/Joost-8",
        "https://x.com/finenotes_",
        "https://www.instagram.com/finenotesobsidian/",
        "https://www.tiktok.com/@finenotesobsidian",
        "https://www.youtube.com/@FineNotesAtObsidian",
      ]);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("marks the list it sits in, which styles.css takes the box off", () => {
    const list = new FakeEl("div", "setting-items");
    const setting = new Setting(list);
    named(rows(makeTab(makePlugin()).tab), FOOTER).render?.(setting as never, {} as never);
    expect(list.hasClass("goodobsidian-footer-items")).toBe(true);
  });
});

describe("callout blocks", () => {
  it("replace the whole row with a titled callout", () => {
    const plugin = makePlugin({ llmVendor: "custom", llmBaseUrl: "nope" });
    const all = rows(makeTab(plugin).tab);
    const setting = renderRow(blockAfter(all, "Endpoint URL"));
    expect(setting.settingEl.hasClass("goodobsidian-plain-row")).toBe(true);
    expect(setting.find("setting-item-name")).toBeUndefined();
    const callout = setting.find("goodobsidian-callout");
    expect(callout?.find("goodobsidian-callout-title")?.text).toBeTruthy();
    expect(callout?.children).toHaveLength(2);
  });
});

describe("refresh", () => {
  it("asks Obsidian to rebuild the tab", () => {
    const plugin = makePlugin();
    makeTab(plugin).tab.refresh();
    expect(plugin.calls).toEqual(["update"]);
  });
});

describe("pens and shortcuts (FineNotes#24, #25)", () => {
  /** The rows of the saved pens, drawn: one per pen, after "Saved pens". */
  function penRows(plugin: Plugin) {
    const all = inSection(rows(makeTab(plugin).tab), "writing");
    const from = all.findIndex((r) => r.def.name === "Saved pens");
    const count = plugin.settings.savedPens.length;
    return all.slice(from + 1, from + 1 + count).map((r) => renderRow(r.def));
  }

  it("lists each saved pen as a row: its key, its icon and its stroke in its ink, its name as its label", () => {
    const plugin = makePlugin();
    const pens = penRows(plugin);
    expect(pens).toHaveLength(8);
    const pen = plugin.settings.savedPens[1];
    const mark = pens[1].nameEl.find("goodobsidian-saved-pen-mark");
    // The name is the mark, with the pen's name in words.
    expect(pens[1].nameEl.children).toEqual([mark]);
    expect(mark?.find("goodobsidian-saved-pen-name")?.text).toBe(savedPenLabel(pen));
    expect(mark?.tag).toBe("button");
    expect(mark?.attrs["aria-label"]).toBe(`Pen 2: ${savedPenLabel(pen)}`);
    expect(mark?.find("goodobsidian-saved-pen-key")?.text).toBe("2");
    const glyph = mark?.children.find((c) => c.tag === "svg");
    const painted = (glyph?.children ?? []).flatMap((part) => Object.values(part.attrs));
    expect(painted).toContain(pen.color);
    // Its stroke heads the row, in the column of the drawings.
    const art = pens[1].settingEl.children.find((c) => c.hasClass("goodobsidian-pen-art"));
    const stroke = art?.find("goodobsidian-pen-sample")?.children[0]?.children[0];
    expect(stroke?.tag).toBe("path");
    expect(Object.values(stroke?.attrs ?? {})).toContain(pen.color);
    expect(named(rows(makeTab(plugin).tab), savedPenLabel(pen))).toBeDefined();
  });

  it("draws the highlighter's stroke at the page's highlighter opacity", () => {
    const plugin = makePlugin();
    plugin.settings.highlighterAlpha = 0.3;
    const at = plugin.settings.savedPens.findIndex((pen) => pen.type === "highlighter");
    const paper = penRows(plugin)[at].settingEl.find("goodobsidian-pen-sample");
    expect(paper?.hasClass("is-highlighter")).toBe(true);
    expect(paper?.children[0]?.children[0]?.attrs.opacity).toBe("0.3");
  });

  it("adds a pen with + beside Saved pens, while there is room", () => {
    const plugin = makePlugin();
    plugin.settings.savedPens = plugin.settings.savedPens.slice(0, 2);
    plugin.settings.lastPen = { type: "brush", color: "#e03131", size: 3 };
    const row = renderRow(named(rows(makeTab(plugin).tab), "Saved pens"));
    expect(row.descEl.text).toBeTruthy();
    expect(row.extras.map((b) => b.icon)).toEqual(["plus", "rotate-ccw"]);
    row.extras[0].click();
    const dialog = dialogs.penModals.at(-1);
    expect(dialog?.index).toBeNull();
    expect(dialog?.pen).toEqual(plugin.settings.lastPen);
    dialog?.onSave({ type: "calligraphy", color: "#2f9e44", size: 4 });
    expect(plugin.settings.savedPens).toHaveLength(3);
    expect(plugin.settings.savedPens[2]).toEqual({
      type: "calligraphy",
      color: "#2f9e44",
      size: 4,
    });
    expect(plugin.calls).toContain("update");
  });

  it("offers no + when eight are saved", () => {
    const plugin = makePlugin();
    const row = renderRow(named(rows(makeTab(plugin).tab), "Saved pens"));
    expect(row.extras[0].disabled).toBe(true);
    row.extras[0].click();
    expect(dialogs.penModals).toHaveLength(0);
  });

  it("changes a pen from a tap on its row, and refuses one that is saved already", () => {
    const plugin = makePlugin();
    const [, second, third] = plugin.settings.savedPens;
    const pens = penRows(plugin);
    pens[2].nameEl.find("goodobsidian-saved-pen-mark")?.dispatch("click");
    const dialog = dialogs.penModals.at(-1);
    expect(dialog?.index).toBe(2);
    expect(dialog?.pen).toEqual(third);
    dialog?.onSave({ ...second });
    expect(plugin.settings.savedPens[2]).toEqual(third);
    dialog?.onSave({ ...third, size: 5 });
    expect(plugin.settings.savedPens[2]).toEqual({ ...third, size: 5 });
    expect(plugin.settings.savedPens).toHaveLength(8);
  });

  it("remembers a custom colour made in the pen dialog", () => {
    const plugin = makePlugin();
    penRows(plugin)[0].infoEl.dispatch("click");
    dialogs.penModals.at(-1)?.onCustomColor?.("#123456");
    expect(plugin.settings.recentColors[0]).toBe("#123456");
    expect(plugin.calls).toContain("save");
  });

  it("deletes a pen from its row", async () => {
    const plugin = makePlugin();
    const [first, second] = plugin.settings.savedPens;
    const pens = penRows(plugin);
    expect(pens[0].extras.map((b) => b.icon)).toEqual(["trash-2"]);
    await pens[0].extras[0].click();
    expect(plugin.settings.savedPens).toHaveLength(7);
    expect(plugin.settings.savedPens[0]).toEqual(second);
    expect(plugin.settings.savedPens).not.toContainEqual(first);
    expect(plugin.calls).toContain("update");
  });

  it("draws a row again in place without a second icon", () => {
    const plugin = makePlugin();
    const all = rows(makeTab(plugin).tab);
    const def = named(all, savedPenLabel(plugin.settings.savedPens[0]));
    const setting = renderRow(def);
    def.render?.(setting, {});
    expect(setting.nameEl.findAll("goodobsidian-saved-pen-mark")).toHaveLength(1);
    expect(setting.settingEl.findAll("goodobsidian-pen-art")).toHaveLength(1);
  });

  it("restores the default pens only after asking", async () => {
    const plugin = makePlugin();
    plugin.settings.savedPens = plugin.settings.savedPens.slice(0, 4);
    const row = renderRow(named(rows(makeTab(plugin).tab), "Saved pens"));
    expect(row.extras[1].icon).toBe("rotate-ccw");
    dialogs.confirmAnswer = false;
    await row.extras[1].click();
    expect(plugin.settings.savedPens).toHaveLength(4);
    expect(dialogs.confirms.at(-1)?.title).toBe("Restore the default pens?");
    dialogs.confirmAnswer = true;
    await row.extras[1].click();
    expect(plugin.settings.savedPens).toHaveLength(8);
  });

  it("sets the side button in one row, two choices, and leaves the cursor to the pen's own settings", async () => {
    const plugin = makePlugin();
    const all = rows(makeTab(plugin).tab);
    // The side button is not in the key table yet: its own row still sets it.
    const button = renderRow(named(all, "Stylus side button"));
    expect(button.dropdowns.map((d) => Object.keys(d.options))).toEqual([
      ["erase", "erase-hover", "lasso", "pan", "none"],
      ["pen-menu", "eraser", "none"],
    ]);
    await button.dropdowns[0].pick("pan");
    await button.dropdowns[1].pick("eraser");
    expect(plugin.settings).toMatchObject({ barrelButton: "pan", stylusButtonClick: "eraser" });
    expect(all.find((row) => row.def.name === "Stylus side button")?.heading).toBe("Stylus");
    expect(all.some((row) => row.def.name === "Side button click")).toBe(false);
    // The cursor is chosen in the pen's own settings, in the notebook (#353).
    expect(all.some((row) => row.def.name === "Cursor over the page")).toBe(false);
    Platform.isMobile = true;
    Platform.isIosApp = true;
    try {
      const mobile = rows(makeTab(makePlugin()).tab);
      // The Apple Pencil has no side button to click, nor to hover with.
      const pencil = renderRow(named(mobile, "Stylus side button")).dropdowns;
      expect(pencil).toHaveLength(1);
      expect(Object.keys(pencil[0].options)).toEqual(["erase", "lasso", "pan", "none"]);
    } finally {
      Platform.isMobile = false;
      Platform.isIosApp = false;
    }
  });

  /** The ? sheet, as a notebook opens it. */
  function shortcutSheet(apple = false) {
    const modal = new ShortcutsModal({} as never, apple);
    modal.open();
    return (modal.contentEl as unknown as InstanceType<typeof FakeEl>).find(
      "goodobsidian-shortcuts",
    );
  }

  it("lists the shortcuts on their own sheet, each key a key cap, Ctrl or ⌘ by platform", () => {
    const list = shortcutSheet();
    expect(list?.findAll("goodobsidian-shortcut-group-title").map((el) => el.text)).toEqual([
      "Tools",
      "Pens",
      "Selection and editing",
      "View and zoom",
      "Stylus",
    ]);
    const line = (action: string) => {
      const found = list
        ?.findAll("goodobsidian-shortcut")
        .find((el) => el.find("goodobsidian-shortcut-action")?.text === action);
      if (!found) throw new Error(`no shortcut "${action}"`);
      return found;
    };
    const caps = (action: string) =>
      line(action)
        .findAll("goodobsidian-key")
        .map((el) => el.text);
    expect(caps("Redo")).toEqual(["Ctrl", "Shift", "Z"]);
    expect(line("Redo").find("goodobsidian-shortcut-keys")?.textContent).toBe("Ctrl+Shift+Z");
    expect(caps("Pen")).toEqual(["P", "W"]);
    expect(line("Pen").find("goodobsidian-shortcut-sep")?.text).toBe("or");
    expect(line("Saved pens 1 to 8").find("goodobsidian-shortcut-sep")?.text).toBe("–");
    expect(line("Move the page").find("goodobsidian-shortcut-gesture")?.text).toBe("+ drag");
    expect(caps("Erase")).toEqual([]);

    const redo = shortcutSheet(true)
      ?.findAll("goodobsidian-shortcut")
      .find((el) => el.find("goodobsidian-shortcut-action")?.text === "Redo");
    expect(redo?.findAll("goodobsidian-key").map((el) => [el.text, el.attrs.title])).toEqual([
      ["⌘", "Command"],
      ["⇧", "Shift"],
      ["Z", undefined],
    ]);
    // Glyphs sit side by side, as in Obsidian's Hotkeys tab: no "+" between them.
    expect(redo?.findAll("goodobsidian-shortcut-plus")).toEqual([]);
  });

  it("writes each shortcut as Obsidian prints a hotkey", () => {
    const pc = Object.fromEntries(shortcutList(false).map(([keys, action]) => [action, keys]));
    const mac = Object.fromEntries(shortcutList(true).map(([keys, action]) => [action, keys]));
    expect(pc.Pen).toBe("P or W");
    expect(pc["Saved pens 1 to 8"]).toBe("1 – 8");
    expect(pc.Redo).toBe("Ctrl + Shift + Z");
    expect(mac.Redo).toBe("⌘ ⇧ Z");
    expect(pc["Zoom about the pen, or draw the Zoom box"]).toBe("Alt + drag");
    expect(mac["Zoom about the pen, or draw the Zoom box"]).toBe("⌥ + drag");
    expect(pc["Lasso select"]).toBe("Ctrl + write");
    expect(pc.Erase).toBe("Write with the eraser end");
    expect(pc["Show or hide this list"]).toBe("?");
    expect(pc["Search this notebook"]).toBe("Ctrl + F");
    expect(shortcutList(false)).toHaveLength(25);
  });

  it("draws each action as its name and a key slot, with a line only for the two that need one", () => {
    const { tab } = makeTab(makePlugin());
    const all = rows(tab);
    for (const action of SHORTCUT_ACTIONS) expect(named(all, action.label).desc).toBe(action.hint);
    expect(named(all, "Laser pointer").desc).toMatch(/fades/);
    const pen = renderRow(named(all, "Pen"));
    const slot = pen.find("goodobsidian-shortcut-slot");
    // A clickable-icon, so the iPad's 20 px button padding stays off it.
    expect(slot?.hasClass("clickable-icon")).toBe(true);
    expect(slot?.findAll("goodobsidian-key").map((key) => key.text)).toEqual(["P", "W"]);
    expect(slot?.find("goodobsidian-shortcut-sep")?.text).toBe("or");
    expect(slot?.attrs["aria-label"]).toBe("Pen: P or W");
    // Hold is one icon, off; nothing to reset yet; no dropdown.
    expect(pen.extras.map((extra) => extra.icon)).toEqual(["hand-grab"]);
    expect(pen.dropdowns).toEqual([]);
    // A row with no key shows a dash, and its name says the rest.
    const fit = renderRow(named(all, "Fit the page"));
    expect(fit.find("goodobsidian-shortcut-unset")?.text).toBe("—");
  });

  it("offers Hold as one icon, only on a tool that has a key, and marks it while on", async () => {
    const plugin = makePlugin();
    const all = rows(makeTab(plugin).tab);
    // The hand's built-in way is held, as Space has always been.
    const hand = renderRow(named(all, "Hand"));
    expect(hand.extras.map((extra) => extra.icon)).toEqual(["hand-grab"]);
    expect(hand.extras[0]?.extraSettingsEl.hasClass("is-active")).toBe(true);
    expect(hand.extras[0]?.extraSettingsEl.attrs["aria-pressed"]).toBe("true");
    const eraser = renderRow(named(all, "Eraser"));
    expect(eraser.extras[0]?.extraSettingsEl.hasClass("is-active")).toBe(false);
    await eraser.extras[0]?.click();
    expect(plugin.shortcuts.table.rows.find((row) => row.action.id === "tool.eraser")?.mode).toBe(
      "hold",
    );
    // The magnifier has no key yet: nothing to hold.
    expect(renderRow(named(all, "Magnifier")).extras).toEqual([]);
    // Undo is one shot.
    expect(renderRow(named(all, "Undo")).extras).toEqual([]);
  });

  it("shows Reset only on a row that was changed", async () => {
    const plugin = makePlugin();
    plugin.shortcuts.set("edit.undo", { type: "key", key: "u", mods: [] }, "press");
    const undo = renderRow(named(rows(makeTab(plugin).tab), "Undo"));
    expect(undo.extras.map((extra) => extra.icon)).toEqual(["rotate-ccw"]);
    await undo.extras[0]?.click();
    expect(plugin.shortcuts.customized).toBe(0);
  });

  it("opens recording in the slot, and a second tap puts the row back", () => {
    const all = rows(makeTab(makePlugin()).tab);
    const pen = renderRow(named(all, "Pen"));
    const slot = pen.find("goodobsidian-shortcut-slot");
    slot?.dispatch("click");
    expect(slot?.find("goodobsidian-shortcut-recording")?.text).toBe("Press a key or button");
    slot?.dispatch("click");
    // Cancelling redraws the tab; the slot built here is the one that was
    // in recording mode.
    expect(slot?.hasClass("is-recording")).toBe(true);
  });

  it("says in one line, only while it is true, that two shortcuts share a key", () => {
    const plugin = makePlugin();
    const conflictBlock = (all: Row[]) => inSection(all, "shortcuts")[1].def;
    const quiet = conflictBlock(rows(makeTab(plugin).tab));
    expect(shown(quiet)).toBe(false);
    plugin.shortcuts.set("edit.undo", { type: "key", key: "p", mods: [] }, "press");
    const all = rows(makeTab(plugin).tab);
    const conflict = conflictBlock(all);
    expect(shown(conflict)).toBe(true);
    const drawn = renderRow(conflict);
    expect(drawn.find("goodobsidian-callout-title")?.text).toBe(
      "Two shortcuts share a key; neither works",
    );
    expect(drawn.find("goodobsidian-callout-detail")?.text).toBe(
      "P: Pen and Undo. Change or reset one of them.",
    );
    expect(renderRow(named(all, "Pen")).settingEl.hasClass("is-conflicted")).toBe(true);
  });

  it("resets every row on this device after asking", async () => {
    const plugin = makePlugin();
    const untouched = renderRow(named(rows(makeTab(plugin).tab), "Reset all shortcuts"));
    expect(untouched.button("Reset").disabled).toBe(true);
    plugin.shortcuts.set("tool.pen", { type: "key", key: "k", mods: [] }, "press");
    const { tab } = makeTab(plugin);
    const all = rows(tab);
    const reset = all.findIndex((row) => row.def.name === "Reset all shortcuts");
    expect(reset).toBeGreaterThan(0);
    const row = renderRow(all[reset].def);
    expect(row.button("Reset").destructive).toBe(true);
    await row.button("Reset").click();
    expect(plugin.shortcuts.customized).toBe(0);
    expect(dialogs.confirms[0]?.title).toBe("Reset every shortcut on this device?");
  });

  it("lists every action under its sub-heading", () => {
    const shortcutRows = inSection(rows(makeTab(makePlugin()).tab), "shortcuts");
    for (const [heading, actions] of shortcutCards) {
      for (const action of actions) {
        expect(
          shortcutRows.find((row) => row.def.name === action.label)?.heading,
          action.label,
        ).toBe(heading);
      }
    }
  });
});

describe("the section list", () => {
  function list(tab: InstanceType<typeof GoodObsidianSettingTab>) {
    const row = renderRow(rows(tab).filter((r) => r.section === "nav")[0].def);
    return {
      row,
      items: row.settingEl.findAll("goodobsidian-nav-item"),
      back: row.settingEl.find("goodobsidian-nav-back"),
    };
  }
  /** Each section's state in the list. */
  const states = (items: InstanceType<typeof FakeEl>[]) =>
    items.map((item) => item.find("goodobsidian-nav-state")?.textContent);

  it("shows the nine sections, General first on a fresh install", () => {
    const { tab } = makeTab(makePlugin());
    const { items } = list(tab);
    expect(items.map((item) => item.find("goodobsidian-nav-name")?.text)).toEqual([
      "General",
      "Writing",
      "Pages",
      "Embeds in notes",
      "Shortcuts",
      "Reading and voice",
      "AI",
      "Files and folders",
      "Troubleshooting",
    ]);
    expect(items.map((item) => item.attrs["aria-current"])).toEqual([
      "true",
      ...Array.from({ length: 8 }, () => undefined),
    ]);
    expect((tab.containerEl as unknown as InstanceType<typeof FakeEl>).attrs["data-section"]).toBe(
      "general",
    );
  });

  it("says each section's state, and follows a change made in the tab", async () => {
    const plugin = makePlugin({ defaultTool: "highlighter", defaultSize: 5, paperWidth: 900 });
    const { tab } = makeTab(plugin);
    const { items } = list(tab);
    expect(states(items)).toEqual([
      "English",
      "Highlighter, width\u00a06",
      "Light · 900 px",
      "Notebook per note",
      "",
      "VoiceHandwriting",
      "AI not set up",
      "",
      "",
    ]);
    expect(items[1].find("goodobsidian-status-swatch")?.style.backgroundColor).toBe(
      plugin.settings.defaultColor,
    );
    expect(items[5].findAll("goodobsidian-status-part").map((p) => [...p.classes])).toEqual([
      ["goodobsidian-status-part", "is-ready"],
      ["goodobsidian-status-part", "is-ready"],
    ]);
    await tab.setControlValue("defaultSize", "8");
    expect(states(items)[1]).toBe("Highlighter, width\u00a08");
    plugin.shortcuts.set("edit.undo", { type: "key", key: "u", mods: [] }, "press");
    expect(states(list(makeTab(plugin).tab).items)[4]).toBe("1 changed");
  });

  it("shows a tapped section, remembers it, and opens it over the list on a narrow pane", () => {
    const plugin = makePlugin();
    const { tab } = makeTab(plugin);
    const root = tab.containerEl as unknown as InstanceType<typeof FakeEl>;
    const { items, back } = list(tab);
    items[2].dispatch("click");
    expect(root.attrs["data-section"]).toBe("pages");
    expect(root.hasClass("is-section-open")).toBe(true);
    expect(items[2].attrs["aria-current"]).toBe("true");
    expect(items[0].attrs["aria-current"]).toBeUndefined();
    expect(back?.find("goodobsidian-nav-back-name")?.text).toBe("Pages");
    expect(plugin.settings.settingsOpen).toEqual(["pages"]);
    expect(plugin.calls).toEqual(["save"]);
    back?.dispatch("click");
    expect(root.hasClass("is-section-open")).toBe(false);
    // Tapping the section already shown saves nothing.
    items[2].dispatch("click");
    expect(plugin.calls).toEqual(["save"]);
    // Leaving the tab: a narrow pane starts on its list again.
    tab.hide();
    expect(root.hasClass("is-section-open")).toBe(false);
    expect(makeTab(plugin).tab.containerEl.hasClass("goodobsidian-settings")).toBe(true);
  });

  it("keeps every row of every section in what search can find", () => {
    const { tab } = makeTab(makePlugin({ settingsOpen: ["pages"] }));
    // Which section shows is never a row's `visible`.
    const names = rows(tab)
      .filter((r) => shown(r.def) && r.def.searchable !== false)
      .map((r) => r.def.name);
    expect(names).toEqual(
      rows(makeTab(makePlugin({ settingsOpen: ["troubleshooting"] })).tab)
        .filter((r) => shown(r.def) && r.def.searchable !== false)
        .map((r) => r.def.name),
    );
    for (const name of ["Folder for recordings", "Pencil tilt", "Reset all shortcuts", FOOTER]) {
      expect(names).toContain(name);
    }
    for (const section of SETTINGS_SECTIONS) {
      expect(inSection(rows(tab), section).length, section).toBeGreaterThan(0);
    }
  });

  it("switches to a flashed row's section, and scrolls to it again", () => {
    let observe: ((changes: unknown[]) => void) | undefined;
    vi.stubGlobal(
      "MutationObserver",
      class {
        constructor(callback: (changes: unknown[]) => void) {
          observe = callback;
        }
        observe(): void {}
      },
    );
    vi.stubGlobal("HTMLElement", FakeEl);
    try {
      const plugin = makePlugin();
      const { tab } = makeTab(plugin);
      const root = tab.containerEl as unknown as InstanceType<typeof FakeEl>;
      const group = root.createDiv({ cls: "goodobsidian-sec goodobsidian-sec-files" });
      const row = group.createDiv({ cls: "setting-item is-flashing" });
      observe?.([{ type: "attributes", target: row }]);
      expect(root.attrs["data-section"]).toBe("files");
      expect(root.hasClass("is-section-open")).toBe(true);
      expect(row.scrolledIntoView).toBe(1);
      expect(plugin.settings.settingsOpen).toEqual(["files"]);
      // A row that is not flashing moves nothing.
      observe?.([{ type: "attributes", target: group.createDiv({ cls: "setting-item" }) }]);
      expect(root.attrs["data-section"]).toBe("files");
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("heads a row with its drawing once, and gives it the settings' state", () => {
    const plugin = makePlugin({ lassoTouches: false });
    const { tab } = makeTab(plugin);
    rows(tab);
    const root = tab.containerEl as unknown as InstanceType<typeof FakeEl>;
    const row = root.createDiv({ cls: "setting-item" });
    row.createDiv({ cls: "setting-item-name", text: "Lasso takes what it touches" });
    const decorate = (tab as unknown as { decorate: () => void }).decorate.bind(tab);
    decorate();
    decorate();
    expect(row.children[0].hasClass("goodobsidian-art")).toBe(true);
    expect(row.findAll("goodobsidian-art")).toHaveLength(1);
    const parts = row.querySelectorAll("[data-when]");
    expect(parts.length).toBeGreaterThan(0);
    const on = parts.filter((part) => part.hasClass("is-on"));
    expect(on.map((part) => part.attrs["data-when"])).toEqual(["lasso=off"]);
  });
});

describe("Models on this device", () => {
  /** The buttons the row shows now (the fake keeps every one ever added). */
  const current = (setting: FakeSetting) =>
    setting.buttons.filter((b) => setting.controlEl.children.includes(b.buttonEl));
  const menuButtons = (setting: FakeSetting) =>
    setting.extras.filter((b) => setting.controlEl.children.includes(b.extraSettingsEl));
  const GRAPE = "Handwriting · Grape 3.0";
  const VOICE = "Voice · Whisper base";
  const status = (setting: FakeSetting) =>
    setting.descEl.find("goodobsidian-model-status")?.textContent ?? "";

  it("says in one line whether each model is here and how big it is", () => {
    const plugin = makePlugin();
    plugin.speech.store().state = { kind: "missing" };
    const { tab } = makeTab(plugin);
    const all = rows(tab);
    const grape = renderRow(named(all, GRAPE));
    expect(grape.descEl.textContent).toBe("Version 3.0, 5.7 MB, on this device.");
    expect(grape.descEl.find("goodobsidian-model-status")?.hasClass("is-ready")).toBe(true);
    const voice = renderRow(named(all, VOICE));
    expect(status(voice)).toBe("Not downloaded yet (83.4 MB).");
    expect(voice.descEl.find("goodobsidian-model-status")?.hasClass("is-missing")).toBe(true);
  });

  it("puts Re-download and Remove of a downloaded model in its ⋯", async () => {
    const plugin = makePlugin();
    const setting = renderRow(named(rows(makeTab(plugin).tab), GRAPE));
    expect(current(setting)).toHaveLength(0);
    const [more] = menuButtons(setting);
    expect(more.icon).toBe("more-horizontal");
    await more.click();
    const menu = Menu.shown.at(-1);
    expect(menu?.items.map((i) => [i.title, i.warning])).toEqual([
      ["Re-download", false],
      ["Remove", true],
    ]);
    await menu?.pick("Remove");
    expect(plugin.calls).toEqual(expect.arrayContaining(["released:grape-3", "grape-3:remove"]));
    await menu?.pick("Re-download");
    expect(plugin.calls).toContain("grape-3:redownload");
  });

  it("offers the download when a model is missing, and again after a failure", async () => {
    const plugin = makePlugin();
    plugin.grape.model.state = { kind: "missing" };
    const { tab } = makeTab(plugin);
    const row = named(rows(tab), GRAPE);
    let setting = renderRow(row);
    expect(status(setting)).toBe("Not downloaded yet (5.7 MB).");
    expect(current(setting).map((b) => [b.text, b.cta])).toEqual([["Download", true]]);
    expect(menuButtons(setting)).toHaveLength(0);
    await current(setting)[0].click();
    expect(plugin.calls).toContain("grape-3:download");
    plugin.grape.model.state = { kind: "failed", reason: "offline", detail: "" };
    setting = renderRow(row);
    expect(status(setting)).toBe("Downloads when you're online.");
    expect(current(setting).map((b) => b.text)).toEqual(["Try again"]);
  });

  it("shows no buttons while a download runs", () => {
    const plugin = makePlugin();
    plugin.grape.model.state = { kind: "downloading", received: 0, total: 0 };
    const setting = renderRow(named(rows(makeTab(plugin).tab), GRAPE));
    expect(current(setting)).toHaveLength(0);
    expect(menuButtons(setting)).toHaveLength(0);
    expect(status(setting)).toMatch(/^Downloading/);
  });

  it("sets the voice model's size and language side by side", async () => {
    const plugin = makePlugin();
    const row = renderRow(named(rows(makeTab(plugin).tab), "Size and language"));
    expect(row.dropdowns[0].value).toBe("whisper-base");
    expect(row.dropdowns[0].options["whisper-tiny"]).toMatch(/^Whisper tiny \(/);
    expect(row.dropdowns[1].value).toBe("auto");
    await row.dropdowns[1].pick("nl");
    expect(plugin.settings.speechLanguage).toBe("nl");
    await row.dropdowns[0].pick("whisper-tiny");
    expect(plugin.settings.speechModel).toBe("whisper-tiny");
    expect(plugin.calls).toContain("update");
  });

  describe("OCR model", () => {
    const SCANNED = "Scanned pages · Fast";

    it("is one row in Models on this device, with no choice, switch or cleanup button of its own", () => {
      const { tab } = makeTab(makePlugin());
      const all = rows(tab);
      expect(all.find((r) => r.def.name === SCANNED)?.heading).toBe(MODELS);
      // The switch is in the AI menu and the choice in the download offer (ocr-offer.ts).
      const names = all.map((r) => r.def.name);
      expect(names.filter((n) => /OCR|scanned pdf|figures/i.test(n))).toEqual([]);
    });

    it("names the row after the chosen model and shows that model's download", () => {
      const plugin = makePlugin({ ocrModel: "accurate" });
      const accurate = plugin.models.get("ocr-ppocrv6-small");
      if (!accurate) throw new Error("no accurate store");
      accurate.state = { kind: "missing" };
      const row = renderRow(named(rows(makeTab(plugin).tab), "Scanned pages · Accurate"));
      expect(row.descEl.find("goodobsidian-model-status")?.textContent).toBe(
        "Not downloaded yet (40.5 MB).",
      );
      expect(row.buttons.map((b) => b.text)).toEqual(["Download"]);
    });

    it("keeps no row for any OCR choice in the list of other models", () => {
      const plugin = makePlugin();
      const names = rows(makeTab(plugin).tab)
        .filter((r) => r.heading === MODELS)
        .map((r) => r.def.name);
      for (const tier of OCR_TIERS) expect(names).not.toContain(tier.asset.label);
      expect(names.filter((n) => n.includes("OCR") || n.startsWith("Scanned"))).toEqual([SCANNED]);
    });

    it("has the button that removes the other OCR models, and only that button", async () => {
      const plugin = makePlugin();
      const row = renderRow(named(rows(makeTab(plugin).tab), SCANNED));
      const trash = row.extras.find((e) => e.tooltip === "Remove other OCR models");
      if (!trash) throw new Error("no trash button");
      expect(plugin.removeOtherOcrModels).not.toHaveBeenCalled();
      await trash.click();
      expect(plugin.removeOtherOcrModels).toHaveBeenCalledTimes(1);
    });

    it("stays shown when reading is switched off, so the model can still be removed", () => {
      const off = makePlugin({ ocrScannedPdfs: false });
      expect(shown(named(rows(makeTab(off).tab), SCANNED))).toBe(true);
    });
  });

  it("lists a model of another feature at the end", () => {
    const plugin = makePlugin();
    const other = fakeStore({ ...GRAPE_MODEL, id: "other", label: "Other model" }, plugin.calls);
    plugin.models.all = () => [plugin.grape.model, plugin.speech.store(), other];
    const names = rows(makeTab(plugin).tab)
      .filter((r) => r.heading === MODELS)
      .map((r) => r.def.name);
    expect(names).toEqual([
      ...MODEL_ROWS.map(([name]) => (name === "(block)" ? "" : name)),
      "Other model",
    ]);
  });

  it("calculates by default, with no model check and no warning under it", () => {
    const plugin = makePlugin();
    expect(plugin.settings.calcNotes).toBe(true);
    const all = rows(makeTab(plugin).tab);
    const at = all.findIndex((r) => r.def.name === "Calculate lines that end in =");
    expect(shown(all[at].def)).toBe(true);
    // Column sums, on by default too, sits right under it.
    expect(all[at + 1].def.name).toBe("Add up columns of numbers");
    expect(plugin.settings.columnSums).toBe(true);
    expect(all[at + 2].def.name).toBe("Learn your handwriting");
  });

  it("offers Grape when reading or underlining is switched on", async () => {
    const plugin = makePlugin({ handwritingOnDevice: false });
    const { tab } = makeTab(plugin);
    await tab.setControlValue("handwritingOnDevice", "grape");
    await tab.setControlValue("checkHandwrittenWords", true);
    await tab.setControlValue("checkHandwrittenWords", false);
    expect(plugin.calls.filter((c) => c.startsWith("grape:offer"))).toEqual([
      "grape:offer:ask",
      "grape:offer:ask",
    ]);
  });
});

describe("the learned handwriting model", () => {
  const MODEL = "plug/handwriting/grape-2/personal.bin";
  const PREVIOUS = "plug/handwriting/grape-2/personal-prev.bin";
  const LEARNED = "Your handwriting model";
  const LEARN = "Learn your handwriting";
  const record = {
    learnedAt: "2026-10-21T20:00:00.000Z",
    lines: 240,
    tested: 60,
    before: 9.8,
    after: 4.1,
  };
  const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

  /** The tab after its learning rows have looked in the vault once. */
  async function loaded(plugin: Plugin) {
    const made = makeTab(plugin);
    renderRow(named(rows(made.tab), LEARNED));
    await flush();
    return made;
  }
  const visible = (tab: InstanceType<typeof GoodObsidianSettingTab>) =>
    rows(tab)
      .filter((r) => r.heading === MODELS && shown(r.def))
      .map((r) => r.def.name);

  /** The learned model's ⋯ menu, opened; undefined when the row has none. */
  async function learnedMenu(tab: InstanceType<typeof GoodObsidianSettingTab>) {
    const row = renderRow(named(rows(tab), LEARNED));
    const more = row.extras[0];
    if (!more) return undefined;
    await more.click();
    return Menu.shown.at(-1);
  }

  it("invites a first learning, with nothing to switch, undo or delete", async () => {
    const { tab } = await loaded(makePlugin());
    expect(visible(tab)).not.toContain("Read with my model");
    const head = renderRow(named(rows(tab), LEARNED));
    expect(head.descEl.textContent).toBe("Not learned yet");
    expect(await learnedMenu(tab)).toBeUndefined();
    const learn = renderRow(named(rows(tab), LEARN));
    expect(learn.descEl.text).toBe("0 of 3 sheets · 0 lines");
    // One button, named for the window's next step.
    expect(learn.buttons.map((b) => [b.text, b.cta])).toEqual([["Write sheet 1", true]]);
  });

  it("reads the vault only while the tab is on screen, not for Obsidian's search", async () => {
    // Obsidian asks for the rows when the plugin loads; what was read then
    // was shown when the tab opened, long after (Sheet 1 written, 0 lines).
    const plugin = makePlugin({ grape2Model: record });
    plugin.files.set(MODEL, "abcd");
    const { tab } = makeTab(plugin);
    const reader = () => named(rows(tab), "Read handwriting with").control?.options;
    expect(reader()).not.toHaveProperty("mine");
    await flush();
    expect(plugin.calls).not.toContain("update");
    expect(reader()).not.toHaveProperty("mine");
    // On screen, it reads them and draws the rows again with what it found.
    (tab.containerEl as unknown as { isConnected: boolean }).isConnected = true;
    reader();
    await flush();
    expect(plugin.calls).toContain("update");
    expect(reader()).toHaveProperty("mine", "Your model");
  });

  it("opens the Learn your handwriting window from its button, closing the settings", async () => {
    const plugin = makePlugin();
    const { tab } = await loaded(plugin);
    const learn = renderRow(named(rows(tab), LEARN));
    await learn.buttons[0].click();
    expect(plugin.calls.slice(-2)).toEqual(["closeSettings", "learnWindow"]);
    // The sheets and the symbol sheet are in the window now, not chips here.
    expect(learn.settingEl.findAll("goodobsidian-sheet-chip")).toEqual([]);
  });

  it("describes a learned model in one line: in use, and how much better it reads", async () => {
    const plugin = makePlugin({ grape2Model: record });
    plugin.files.set(MODEL, "abcd");
    const { tab } = await loaded(plugin);
    const head = renderRow(named(rows(tab), LEARNED));
    expect(head.descEl.textContent).toBe("In use · 9.8 % → 4.1 % · 1 KB");
    // A learned model here is offered as what reads, and reads by default.
    expect(named(rows(tab), "Read handwriting with").control?.options).toMatchObject({
      mine: "Your model",
    });
    expect(tab.getControlValue("handwritingOnDevice")).toBe("mine");
    expect((await learnedMenu(tab))?.items.map((i) => i.title)).toEqual(["Delete…"]);
  });

  it("switches to Grape alone without touching the file", async () => {
    const plugin = makePlugin({ grape2Model: record });
    plugin.files.set(MODEL, "abcd");
    const { tab } = await loaded(plugin);
    await tab.setControlValue("handwritingOnDevice", "grape");
    expect(plugin.settings.useLearnedHandwriting).toBe(false);
    expect(plugin.settings.handwritingOnDevice).toBe(true);
    expect(plugin.files.has(MODEL)).toBe(true);
    expect(plugin.settings.grape2Model).toBe(record);
    expect(plugin.calls.filter((c) => c.startsWith("rm:"))).toEqual([]);
    const head = renderRow(named(rows(tab), LEARNED));
    expect(head.descEl.textContent).toContain("Off · Grape alone");
  });

  it("deletes only after a confirmation that says what goes", async () => {
    const plugin = makePlugin({ grape2Model: record });
    plugin.files.set(MODEL, "abcd");
    plugin.files.set(PREVIOUS, "old");
    const { tab } = await loaded(plugin);
    const menu = await learnedMenu(tab);
    expect(menu?.items.map((i) => [i.title, i.warning])).toEqual([
      ["Go back to the previous model", false],
      ["Delete…", true],
    ]);
    dialogs.confirmAnswer = false;
    await menu?.pick("Delete…");
    await flush();
    expect(dialogs.confirms.at(-1)).toMatchObject({
      title: "Delete your learned handwriting model?",
      cta: "Delete",
      warning: true,
    });
    expect(dialogs.confirms.at(-1)?.message).toMatch(/Its file and the one before it are deleted/);
    expect(plugin.files.has(MODEL)).toBe(true);
    dialogs.confirmAnswer = true;
    await menu?.pick("Delete…");
    await flush();
    expect(plugin.files.size).toBe(0);
    expect(plugin.settings.grape2Model).toBeUndefined();
  });

  it("goes back to the previous model, keeping the current one to swap back", async () => {
    const older = { ...record, learnedAt: "2026-10-13", after: 6.2 };
    const plugin = makePlugin({ grape2Model: record, grape2ModelPrevious: older });
    plugin.files.set(MODEL, "new");
    plugin.files.set(PREVIOUS, "old");
    const { tab } = await loaded(plugin);
    await (await learnedMenu(tab))?.pick("Go back to the previous model");
    await flush();
    expect(plugin.files.get(MODEL)).toBe("old");
    expect(plugin.files.get(PREVIOUS)).toBe("new");
    expect(plugin.settings.grape2Model).toBe(older);
  });
});

describe("Embeds in notes (PR #312)", () => {
  it("is a section the stylesheet shows, as every section must be", () => {
    const css = readFileSync(join(__dirname, "../../styles.css"), "utf8").replace(/\s+/g, " ");
    for (const section of SETTINGS_SECTIONS) {
      expect(css, section).toContain(
        `[data-section="${section}"] > .setting-group.goodobsidian-sec-${section}`,
      );
    }
  });

  it("holds the handwriting rows, which read and write the same keys", async () => {
    const plugin = makePlugin({ settingsOpen: ["notes"], handwriteBlocks: "ask" });
    const { tab } = makeTab(plugin);
    const notes = inSection(rows(tab), "notes").map((r) => r.def.name);
    expect(notes).toEqual([
      "Where Handwrite here saves",
      "Notebook for every sketch",
      "Handwriting blocks fit their ink",
      "How to embed a notebook",
    ]);
    const row = renderRow(named(rows(tab), "Where Handwrite here saves"));
    expect(row.dropdowns[0].value).toBe("ask");
    expect(Object.keys(row.dropdowns[0].options)).toEqual(["note", "ask", "one"]);
    await row.dropdowns[0].pick("one");
    expect(plugin.settings.handwriteBlocks).toBe("one");
    expect(plugin.settings.handwriteBlocksChosen).toBe(true);
    // The second row only while every sketch goes to one notebook.
    const second = named(rows(tab), "Notebook for every sketch");
    expect(typeof second.visible === "function" && second.visible()).toBe(true);
    plugin.settings.handwriteBlocks = "note";
    expect(typeof second.visible === "function" && second.visible()).toBe(false);
  });
});

describe("extensions' settings", () => {
  it("adds a group under General per extension, headed by its name, drawn by it", () => {
    const plugin = makePlugin();
    const { tab } = makeTab(plugin);
    expect(rows(tab).some((row) => row.heading === "Stroke counter")).toBe(false);
    let drawn = 0;
    plugin.api.addSettings({ name: "Stroke counter", display: () => drawn++ });
    const ext = rows(tab).filter((row) => row.heading === "Stroke counter");
    expect(ext.map((row) => row.section)).toEqual(["general"]);
    renderRow(ext[0].def);
    expect(drawn).toBe(1);
  });

  it("survives an extension whose settings throw", () => {
    const plugin = makePlugin();
    const { tab } = makeTab(plugin);
    plugin.api.addSettings({
      name: "Broken",
      display: () => {
        throw new Error("extension bug");
      },
    });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const [row] = rows(tab).filter((r) => r.heading === "Broken");
    expect(() => renderRow(row.def)).not.toThrow();
    expect(warn).toHaveBeenCalledOnce();
    warn.mockRestore();
  });
});
