/**
 * The plugin's `data.json`: which keys it holds, what a fresh install writes,
 * and that a user's saved file survives a load and a save unchanged. The
 * keys and their stored shapes are a file format — every vault that ever ran
 * the plugin has one — so this file pins them literally, including the order
 * a fresh install writes them in.
 *
 * Loading is `Object.assign({}, DEFAULT_SETTINGS, saved)` (Obsidian's sample
 * plugin idiom, in `main.ts`), and saving writes the object back as JSON;
 * `loadAndSave` below does both.
 */

import { describe, expect, it } from "vitest";
import {
  DEFAULT_SETTINGS,
  type GoodObsidianSettings,
  PAPER_WIDTH_RANGE,
  changesTabLayout,
  deskChoiceOf,
  deskColorOf,
  endpointWarning,
  greyWhileErasingOf,
  laserDefaultColorOf,
  laserSustainOf,
  pagesAreDark,
  handwritingReaderOf,
  highlighterAlphaOf,
  highlighterTipOf,
  penPreferencesOf,
  paperWidthFrom,
  parseColorList,
  returnToPenOf,
  AUTO_RECOGNITION,
  recognitionChoiceOf,
  shownSectionOf,
  storeRecognitionChoice,
  snapCurveOf,
  snapModeOf,
  storeSnapMode,
  loadSnapSettings,
  shownPaperTheme,
  shownValue,
  pageAppearanceOf,
  storeHandwritingReader,
  storePenPreferences,
  switchLlmVendor,
  switchTranscribeVendor,
  modelIdOf,
  modelMemoryOf,
  storeReturnToPen,
  storeShownValue,
  withShownSection,
} from "../../src/settings-data";
import { LLM_PROVIDER_ID } from "../../src/recognition/llm-request";
import { DARK_PAPER, LIGHT_DESK, LIGHT_PAPER, pageLook } from "../../src/canvas/backdrop";

/**
 * What a fresh install writes, key for key and in this order. `twoFileStorage`
 * (false) followed `recognitionProviderId` until 2026-09: nothing read it, so
 * it went; vaults that have it keep it, as they keep any key (below).
 */
const FRESH_INSTALL = {
  drawAndHold: true,
  snapMode: "hold",
  snapCurvatureThreshold: 50,
  defaultTool: "pen",
  customColors: [],
  defaultColor: "#1a1a1a",
  laserDefaultColor: "#ff3b30",
  laserSustain: true,
  defaultSize: 3,
  eraserMode: "standard",
  eraserSize: 24,
  eraserFilter: { handwriting: true, highlighter: true, shapes: true, arrows: true },
  lassoMode: "freehand",
  lassoFilter: {
    handwriting: true,
    images: true,
    shapes: true,
    arrows: true,
    textBoxes: true,
    tables: true,
    graphs: true,
    shapeContent: true,
  },
  beautifyNeatness: 0.5,
  lassoTouches: true,
  highlighterAlpha: 0.4,
  paperWidth: 1024,
  newNotebookFolder: "",
  lastNotebookChoices: null,
  lastNotebookTemplate: null,
  recognitionProviderId: "manual",
  desynchronizedCanvas: true,
  debugHud: false,
  predictInk: false,
  scribbleNoticeShown: false,
  lastSeenVersion: "",
  newsSince: "",
  sponsorsSince: "",
  announcementsClosed: [],
  newsDotsUsed: [],
  checkForUpdates: true,
  updateReminders: true,
  llmVendor: "anthropic",
  llmModel: "",
  llmModels: {},
  llmTranscribeModel: "",
  llmFallbackModel: "",
  transcribeVendor: "same",
  llmTranscribeModels: {},
  llmFallbackModels: {},
  openRouterSkipCompressed: false,
  llmApiKey: "",
  llmBaseUrl: "",
  llmCustomApiKey: "",
  apiKeys: {},
  imageVendor: "same",
  imageModel: "",
  imageAspect: "square",
  askSaveChats: true,
  askLayout: "window",
  searchLayout: "sidebar",
  askVaultScope: "folder",
  askShowCost: false,
  cloudConsentGiven: false,
  customConsentGiven: false,
  homeCloudConsentGiven: false,
  homeCustomConsentGiven: false,
  autoRecognize: false,
  textStyle: { color: "#1a1a1a", fontSize: 22 },
  textToolPinned: false,
  textDragSize: false,
  textHintShown: 0,
  textHintDismissed: false,
  shapeHintShown: false,
  gestureHints: true,
  searchHidden: [],
  penAutoShape: false,
  penGestures: {
    scribbleErase: true,
    scribbleErasesAll: false,
    scribbleFill: true,
    circleLasso: true,
  },
  shapeColor: "#000000",
  stickerFolder: "FineNotes assets/Stickers",
  stickerFavourites: [],
  stickerRecent: [],
  imagesFolder: "",
  recordingsFolder: "",
  transcriptsFolder: "",
  chatsFolder: "",
  exportsFolder: "",
  pagesFolder: "",
  templateFolder: "FineNotes assets/Templates",
  templateGalleryUrl: "",
  recentColors: [],
  pressureWidth: false,
  freePageEdges: false,
  holdFitWidth: false,
  pencilTilt: false,
  returnToPenOnReselect: false,
  returnToPenAfterUse: false,
  keepOptionsAcrossTools: false,
  twoFingerTap: "none",
  twoFingerDoubleTap: "undo",
  oneFingerDoubleTap: "fit",
  handwritingOnDevice: true,
  replayInk: true,
  checkHandwrittenWords: false,
  calcNotes: true,
  columnSums: true,
  speechModel: "whisper-base",
  speechLanguage: "auto",
  speechService: "device",
  speechServiceModel: "",
  speechBaseUrl: "",
  interfaceLanguage: "auto",
  translateTo: "",
  translateFrom: "",
  notebookOwnFolder: true,
  showNewNotebookInContextMenu: true,
  showNewNotebookInExplorer: true,
  folderNotebooks: true,
  promptForSharedPdfs: true,
  pageAppearance: "light",
  handwriteBlocks: "note",
  handwriteGrows: true,
  handwriteBlocksChosen: false,
  handwriteNotebook: "",
  invertPdfPages: true,
  ocrScannedPdfs: true,
  ocrModel: "fast",
  exportWithoutTapes: false,
  desk: "auto",
  deskColor: "#3b3e45",
  exportPlainPaper: false,
  exportFormat: "pdf",
  exportMargins: "all",
  exportNames: {},

  savedPens: [
    { type: "ball", color: "#1971c2", size: 2, id: "pen1" },
    { type: "ball", color: "#e03131", size: 2, id: "pen2" },
    { type: "ball", color: "#2f9e44", size: 2, id: "pen3" },
    { type: "fountain", color: "#1971c2", size: 5, id: "pen4" },
    { type: "fountain", color: "#1a1a1a", size: 3, id: "pen5" },
    { type: "ball", color: "#1a1a1a", size: 1.22, id: "pen6" },
    { type: "brush", color: "#9c36b5", size: 3, id: "pen7" },
    { type: "highlighter", color: "#fab005", size: 5, id: "pen8" },
  ],
  toolbarLayout: {
    start: ["home", "thumbnails", "search", "ai", "calculator", "undo", "redo"],
    middle: ["select", "pen", "eraser", "text", "shape", "image", "pdf", "accessories"],
    end: ["fullscreen", "addPage", "share", "more", "settings"],
    off: [],
  },
  toolbarPreset: "own",
  toolbarEssentials: {
    start: ["thumbnails", "undo", "redo"],
    middle: ["select", "pen", "eraser", "text", "shape", "accessories"],
    end: [
      "fullscreen",
      "addPage",
      "search",
      "calculator",
      "ai",
      "share",
      "settings",
      "home",
      "more",
    ],
    off: ["pan", "zoom", "stylus", "fill"],
  },
  toolbarHomeAdded: true,
  simpleLook: false,
  simpleLookHinted: false,
  simpleLookShow: [],
  lookStyle: "default",
  hideStatusBar: true,
  lookPalette: "obsidian",
  libraryStars: [],
  libraryHidden: [],
  libraryFolders: {},
  myCovers: [],
  barrelButton: "erase",
  stylusButtonClick: "pen-menu",
  penPageKeys: false,
  penCursor: "ink",
  penCursorOutline: false,
  straightHighlighter: true,
  playGifs: true,
  highlighterSnapText: true,
  onlyStylusMode: false,
  tuckPenOptionsOnWrite: "off",
  zoomBoxLineStep: 0,
  zoomBoxAutoAdvance: false,
  zoomBoxAutoAdvanceThreshold: 33,
  magnifierZoomBox: false,
  greyWhileErasing: false,
  settingsOpen: [],
  scribbleTipDismissed: false,
  writingNoticeOff: false,
};

/**
 * A long-used vault's file: every key away from its default, the pre-0.5
 * plaintext keys still there, and keys this build no longer knows.
 */
const USED_VAULT = {
  drawAndHold: false,
  defaultTool: "highlighter",
  customColors: ["#ff8800", "#0ca"],
  defaultColor: "#2255aa",
  laserDefaultColor: "#00aaff",
  laserSustain: false,
  defaultSize: 5,
  eraserMode: "stroke",
  eraserSize: 40,
  eraserFilter: "highlighter",
  lassoMode: "rectangle",
  lassoFilter: {
    handwriting: true,
    images: false,
    shapes: true,
    arrows: false,
    textBoxes: true,
    tables: false,
    graphs: false,
  },
  beautifyNeatness: 0.75,
  lassoTouches: false,
  highlighterAlpha: 0.55,
  paperWidth: 1400,
  newNotebookFolder: "School/Notebooks",
  returnToPenOnReselect: true,
  returnToPenAfterUse: true,
  keepOptionsAcrossTools: true,
  twoFingerTap: "eraser",
  twoFingerDoubleTap: "last",
  oneFingerDoubleTap: "stylus",
  handwritingOnDevice: false,
  replayInk: false,
  checkHandwrittenWords: true,
  calcNotes: false,
  columnSums: false,
  speechModel: "whisper-tiny",
  speechLanguage: "nl",
  speechService: "groq",
  speechServiceModel: "whisper-large-v3",
  speechBaseUrl: "http://nas.local:8000/v1",
  interfaceLanguage: "de",
  translateTo: "en",
  translateFrom: "nl",
  notebookOwnFolder: false,
  showNewNotebookInContextMenu: false,
  showNewNotebookInExplorer: false,
  folderNotebooks: false,
  promptForSharedPdfs: false,
  lastNotebookChoices: { type: "notebook", cover: "plain", paper: "dotted", size: "a4" },
  lastNotebookTemplate: { path: "FineNotes templates/Papers/Planner.pdf", page: 0 },
  recognitionProviderId: "llm-byok",
  twoFileStorage: true,
  desynchronizedCanvas: false,
  debugHud: true,
  predictInk: true,
  scribbleNoticeShown: true,
  lastSeenVersion: "0.8.1",
  newsSince: "",
  sponsorsSince: "",
  announcementsClosed: [],
  newsDotsUsed: [],
  checkForUpdates: false,
  updateReminders: false,
  llmVendor: "custom",
  llmModel: "llava:13b",
  llmModels: { openai: "gpt-4o" },
  llmTranscribeModel: "moondream",
  llmFallbackModel: "llava:7b",
  transcribeVendor: "google",
  llmTranscribeModels: { openai: "gpt-4.1-mini" },
  llmFallbackModels: { openrouter: "google/gemma-3-27b-it:free" },
  openRouterSkipCompressed: true,
  llmApiKey: "sk-ant-legacy",
  llmBaseUrl: "http://nas.local:11434/v1",
  llmCustomApiKey: "local-secret",
  apiKeys: { openai: "sk-proj-1", google: "AIza-2" },
  imageVendor: "google",
  imageModel: "gemini-2.5-flash-image",
  imageAspect: "landscape",
  askSaveChats: true,
  askLayout: "sidebar",
  searchLayout: "original",
  askVaultScope: "vault",
  askShowCost: true,
  cloudConsentGiven: true,
  customConsentGiven: true,
  homeCloudConsentGiven: true,
  homeCustomConsentGiven: true,
  autoRecognize: true,
  textStyle: { color: "#aa0000", fontSize: 30, bold: true, font: "serif" },
  textToolPinned: true,
  textDragSize: true,
  textHintShown: 3,
  textHintDismissed: true,
  shapeHintShown: true,
  gestureHints: true,
  searchHidden: ["circleLasso"],
  penAutoShape: true,
  penGestures: {
    scribbleErase: false,
    scribbleErasesAll: true,
    scribbleFill: false,
    circleLasso: false,
  },
  shapeColor: "#0066ff",
  snapMode: "auto",
  snapCurvatureThreshold: 75,
  stickerFolder: "Art/Stickers",
  stickerFavourites: ["builtin:arrow-curve", "file:Art/Stickers/Travel/plane.png"],
  stickerRecent: ["file:Art/Stickers/Travel/plane.png"],
  imagesFolder: "Art/Pictures",
  recordingsFolder: "",
  transcriptsFolder: "",
  chatsFolder: "",
  exportsFolder: "",
  pagesFolder: "",
  templateFolder: "Shared/Templates",
  templateGalleryUrl: "https://example.org/index.json",
  recentColors: ["#123456", "#abcdef"],
  pressureWidth: true,
  freePageEdges: true,
  holdFitWidth: true,
  pencilTilt: true,
  pageAppearance: "system",
  handwriteBlocks: "one",
  handwriteGrows: false,
  handwriteBlocksChosen: true,
  handwriteNotebook: "Notes/All handwriting.notebook.md",
  invertPdfPages: false,
  ocrScannedPdfs: false,
  ocrModel: "accurate",
  exportWithoutTapes: true,
  desk: "custom",
  deskColor: "#204060",
  exportPlainPaper: true,
  exportFormat: "png",
  exportMargins: "inked",
  exportNames: {
    "Tutoring/Anna.notebook.md": { name: "Anna algebra", file: "Tutoring/Anna algebra.pdf" },
  },

  savedPens: [{ type: "brush", color: "#336699", size: 4.5 }],
  // Undo among the tools, the calculator in More tools, the hand and the mic hidden.
  toolbarLayout: {
    start: ["home", "thumbnails", "search", "ai", "redo"],
    middle: ["pen", "undo", "sticky", "select", "ruler", "accessories"],
    end: ["fullscreen", "addPage", "share", "more", "settings"],
    off: ["pan", "record"],
  },
  toolbarPreset: "own",
  toolbarEssentials: {
    start: ["thumbnails", "undo", "redo"],
    middle: ["select", "pen", "eraser", "text", "shape", "accessories"],
    end: [
      "fullscreen",
      "addPage",
      "search",
      "calculator",
      "ai",
      "share",
      "settings",
      "home",
      "more",
    ],
    off: ["pan", "zoom", "stylus", "fill"],
  },
  toolbarHomeAdded: true,
  simpleLook: true,
  simpleLookHinted: true,
  simpleLookShow: ["rightSidebar"],
  lookStyle: "glass",
  hideStatusBar: false,
  lookPalette: "nord",
  libraryStars: ["Maths", "Maths/Analysis.notebook.md"],
  libraryHidden: ["Archive"],
  libraryFolders: { Maths: { color: "#e5534b", icon: "calculator" } },
  myCovers: [],
  lastPen: { type: "highlighter", color: "#fab005", size: 8 },
  barrelButton: "pan",
  stylusButtonClick: "none",
  penPageKeys: true,
  penCursor: "crosshair",
  penCursorOutline: true,
  straightHighlighter: false,
  playGifs: false,
  highlighterSnapText: false,
  onlyStylusMode: true,
  tuckPenOptionsOnWrite: "until-tap",
  zoomBoxLineStep: -15,
  zoomBoxAutoAdvance: true,
  zoomBoxAutoAdvanceThreshold: 45,
  magnifierZoomBox: true,
  greyWhileErasing: true,
  settingsOpen: ["writing", "ai"],
  scribbleTipDismissed: true,
  writingNoticeOff: true,
  experimentalFutureFlag: 7,
};

/** What `main.ts` does on load, then what `saveData` writes. */
function loadAndSave(saved: unknown): Record<string, unknown> {
  return JSON.parse(JSON.stringify(Object.assign({}, DEFAULT_SETTINGS, saved)));
}

describe("data.json", () => {
  it("enables the notebook context menu for older settings and preserves an opt-out", () => {
    expect(loadAndSave({}).showNewNotebookInContextMenu).toBe(true);
    expect(loadAndSave({}).showNewNotebookInExplorer).toBe(true);
    expect(loadAndSave({ showNewNotebookInExplorer: false }).showNewNotebookInExplorer).toBe(false);
    expect(loadAndSave({ showNewNotebookInExplorer: true }).showNewNotebookInExplorer).toBe(true);
    expect(loadAndSave({ showNewNotebookInContextMenu: false }).showNewNotebookInContextMenu).toBe(
      false,
    );
  });
  it("a fresh install writes exactly these keys and values, in this order", () => {
    expect(Object.keys(DEFAULT_SETTINGS)).toEqual(Object.keys(FRESH_INSTALL));
    expect(JSON.parse(JSON.stringify(DEFAULT_SETTINGS))).toEqual(FRESH_INSTALL);
    expect(loadAndSave(null)).toEqual(FRESH_INSTALL);
  });

  it("a used vault's file survives a load and a save, every key and value", () => {
    const written = loadAndSave(USED_VAULT) as Record<string, unknown>;
    expect(written).toEqual(USED_VAULT);
    for (const key of Object.keys(FRESH_INSTALL)) expect(written).toHaveProperty([key]);
  });

  it("keeps the pre-0.5 plaintext keys readable, for the key-store migration", () => {
    const written = loadAndSave(USED_VAULT) as Record<string, unknown>;
    expect(written.llmApiKey).toBe("sk-ant-legacy");
    expect(written.llmCustomApiKey).toBe("local-secret");
    expect(typeof DEFAULT_SETTINGS.llmApiKey).toBe("string");
    expect(typeof DEFAULT_SETTINGS.llmCustomApiKey).toBe("string");
  });

  it("gives a file from before a key existed that key's default", () => {
    const old = { drawAndHold: false, defaultColor: "#333333", paperWidth: 900 };
    const written = loadAndSave(old) as Record<string, unknown>;
    expect(written).toEqual({ ...FRESH_INSTALL, ...old });
  });

  it("takes a vault's Make shapes from the two switches it replaced, then keeps them as mirrors", () => {
    const settings = structuredClone(DEFAULT_SETTINGS);
    storeSnapMode(settings, "auto");
    expect([settings.snapMode, settings.drawAndHold, settings.penAutoShape]).toEqual([
      "auto",
      true,
      true,
    ]);
    storeSnapMode(settings, "disabled");
    expect([settings.snapMode, settings.drawAndHold, settings.penAutoShape]).toEqual([
      "disabled",
      false,
      false,
    ]);
    const loaded = (saved: Partial<GoodObsidianSettings>): GoodObsidianSettings => {
      const merged = Object.assign(structuredClone(DEFAULT_SETTINGS), saved);
      loadSnapSettings(merged, saved);
      return merged;
    };
    expect(loaded({ penAutoShape: true })).toMatchObject({ snapMode: "auto", drawAndHold: true });
    expect(loaded({ drawAndHold: false })).toMatchObject({ snapMode: "disabled" });
    expect(loaded({ snapMode: "hold", penAutoShape: true })).toMatchObject({
      snapMode: "hold",
      penAutoShape: false,
    });
    expect(loaded({ snapCurvatureThreshold: 33 }).snapCurvatureThreshold).toBe(35);
  });

  it("reads the curve bar in steps of 5 from 10 to 100, and anything else as 50", () => {
    expect([snapCurveOf(10), snapCurveOf(73), snapCurveOf(100)]).toEqual([10, 75, 100]);
    expect([snapCurveOf(0), snapCurveOf(400)]).toEqual([10, 100]);
    expect([snapCurveOf("50"), snapCurveOf(NaN), snapCurveOf(undefined)]).toEqual([50, 50, 50]);
  });

  it("maps the three snapping modes and legacy settings", () => {
    expect(snapModeOf({ snapMode: "disabled" })).toBe("disabled");
    expect(snapModeOf({ snapMode: "hold" })).toBe("hold");
    expect(snapModeOf({ snapMode: "auto" })).toBe("auto");
    expect(snapModeOf({ drawAndHold: false })).toBe("disabled");
    expect(snapModeOf({ drawAndHold: true })).toBe("hold");
    expect(snapModeOf({ penAutoShape: true, drawAndHold: true })).toBe("auto");
  });

  it("stores the per-tool records as copies, so no host can edit a shared default", async () => {
    const { DEFAULT_LASSO_FILTER } = await import("../../src/canvas/lasso");
    const { DEFAULT_TEXT_STYLE } = await import("../../src/model/text-style");
    const { DEFAULT_PEN_GESTURES } = await import("../../src/ink/pen-gestures");
    expect(DEFAULT_SETTINGS.lassoFilter).not.toBe(DEFAULT_LASSO_FILTER);
    expect(DEFAULT_SETTINGS.textStyle).not.toBe(DEFAULT_TEXT_STYLE);
    expect(DEFAULT_SETTINGS.penGestures).not.toBe(DEFAULT_PEN_GESTURES);
    const { DEFAULT_SAVED_PENS } = await import("../../src/model/saved-pens");
    expect(DEFAULT_SETTINGS.savedPens).not.toBe(DEFAULT_SAVED_PENS);
    expect(DEFAULT_SETTINGS.savedPens[0]).not.toBe(DEFAULT_SAVED_PENS[0]);
  });
});

describe("dark pages", () => {
  it("are off by default, on when chosen, and follow Obsidian's theme when asked", () => {
    expect(DEFAULT_SETTINGS.pageAppearance).toBe("light");
    expect(pagesAreDark("light", true)).toBe(false);
    expect(pagesAreDark("dark", false)).toBe(true);
    expect(pagesAreDark("system", true)).toBe(true);
    expect(pagesAreDark("system", false)).toBe(false);
  });

  describe("laser pointer settings", () => {
    it("normalizes the missing and invalid colours to the built-in red", () => {
      expect(laserDefaultColorOf(undefined)).toBe("#ff3b30");
      expect(laserDefaultColorOf("#abc")).toBe("#abc");
      expect(laserDefaultColorOf("red")).toBe("#ff3b30");
    });

    it("keeps a configured colour through defaults merging", () => {
      expect(loadAndSave({ laserDefaultColor: "#123456" })).toMatchObject({
        laserDefaultColor: "#123456",
      });
    });

    it("normalizes laser sustain to true when missing or invalid", () => {
      expect(laserSustainOf(undefined)).toBe(true);
      expect(laserSustainOf("yes")).toBe(true);
      expect(laserSustainOf(false)).toBe(false);
    });
  });

  it("read anything they do not know as light", () => {
    for (const value of [undefined, null, "Dark", "auto", 1, true]) {
      expect(pagesAreDark(value, true)).toBe(false);
    }
  });

  it("give the paper theme, keeping PDFs only when PDF inversion is off", () => {
    expect(shownPaperTheme(DEFAULT_SETTINGS, true)).toBe(LIGHT_PAPER);
    const dark = { pageAppearance: "dark", invertPdfPages: true } as const;
    // With the pages, dark pages lie on the light pages' grey desk, which sets them apart.
    const night = shownPaperTheme(dark, false);
    expect(night).toEqual({ ...DARK_PAPER, desk: LIGHT_PAPER.desk });
    expect(shownPaperTheme(dark, false)).toBe(night);
    expect(shownPaperTheme({ ...dark, desk: "dark" }, false)).toBe(DARK_PAPER);
    const keep = shownPaperTheme({ ...dark, invertPdfPages: false }, false);
    expect(keep.night && keep.keepPdf).toBe(true);
    // The same theme object each time, so a view can tell nothing changed.
    expect(shownPaperTheme({ ...dark, invertPdfPages: false }, false)).toBe(keep);
  });

  it("read a desk choice they do not know as With the pages", () => {
    for (const desk of ["light", "dark", "custom", "auto"]) expect(deskChoiceOf(desk)).toBe(desk);
    for (const desk of [undefined, null, "blur", 1]) expect(deskChoiceOf(desk)).toBe("auto");
  });

  it("put the pages on the desk the Desk setting names, and theirs on With the pages", () => {
    expect(DEFAULT_SETTINGS.desk).toBe("auto");
    expect(deskColorOf(DEFAULT_SETTINGS)).toBeNull();
    expect(deskColorOf({ desk: "light" })).toBe(LIGHT_DESK);
    expect(deskColorOf({ desk: "dark" })).toBe(DARK_PAPER.desk);
    expect(deskColorOf({ desk: "custom", deskColor: "#ABCDEF" })).toBe("#abcdef");
    // A custom colour that is not one, or a choice this build does not know: the theme's own.
    expect(deskColorOf({ desk: "custom", deskColor: "teal-ish" })).toBeNull();
    expect(deskColorOf({ desk: "blur" as never })).toBeNull();

    const light = { pageAppearance: "light", invertPdfPages: true, desk: "dark" } as const;
    const theme = shownPaperTheme(light, false);
    expect([theme.desk, theme.paper, theme.night]).toEqual([
      DARK_PAPER.desk,
      LIGHT_PAPER.paper,
      undefined,
    ]);
    // The same object for the same choice; light Obsidian softens auto light pages to the light desk.
    expect(shownPaperTheme(light, false)).toBe(theme);
    const autoLight = shownPaperTheme({ ...light, desk: "auto" }, false);
    expect([autoLight.desk, autoLight.paper, autoLight.night]).toEqual([
      LIGHT_DESK,
      LIGHT_PAPER.paper,
      undefined,
    ]);
    expect(shownPaperTheme({ ...light, desk: "auto" }, false)).toBe(autoLight);
    expect(shownPaperTheme({ ...light, desk: "auto" }, true)).toBe(LIGHT_PAPER);
    const dark = shownPaperTheme(
      { pageAppearance: "dark", invertPdfPages: false, desk: "custom", deskColor: "#204060" },
      false,
    );
    expect([dark.desk, dark.night, dark.keepPdf]).toEqual(["#204060", true, true]);
  });
});

describe("grey out while erasing", () => {
  it("is off by default, and for a vault from before the setting", () => {
    expect(DEFAULT_SETTINGS.greyWhileErasing).toBe(false);
    const { greyWhileErasing } = loadAndSave({ straightHighlighter: false });
    expect(greyWhileErasingOf(greyWhileErasing)).toBe(false);
  });

  it("is on only for a stored true, whatever else a hand-edited file holds", () => {
    expect(greyWhileErasingOf(true)).toBe(true);
    for (const value of [false, undefined, null, "true", 1, "yes", {}]) {
      expect(greyWhileErasingOf(value)).toBe(false);
    }
  });
});

describe("skipping OpenRouter's compressed providers", () => {
  it("is off for a fresh install and for a vault from before the setting", () => {
    expect(DEFAULT_SETTINGS.openRouterSkipCompressed).toBe(false);
    expect(loadAndSave({ llmVendor: "openrouter" }).openRouterSkipCompressed).toBe(false);
  });
});

describe("paperWidthFrom", () => {
  it("takes whole pixels inside the range, reading leading digits as parseInt does", () => {
    expect(PAPER_WIDTH_RANGE).toEqual({ min: 320, max: 4096 });
    expect(paperWidthFrom("320")).toBe(320);
    expect(paperWidthFrom("4096")).toBe(4096);
    expect(paperWidthFrom(" 1024")).toBe(1024);
    expect(paperWidthFrom("1400px")).toBe(1400);
    expect(paperWidthFrom("800.9")).toBe(800);
  });

  it("refuses anything else", () => {
    for (const text of ["319", "4097", "-500", "", "wide", "px1024", "1e5"]) {
      expect(paperWidthFrom(text)).toBeNull();
    }
  });
});

describe("endpointWarning", () => {
  it("says nothing about an empty field or an HTTPS server", () => {
    expect(endpointWarning("")).toBeNull();
    expect(endpointWarning("https://box.tailnet.ts.net/v1")).toBeNull();
  });

  it("flags a URL no request can be made from", () => {
    expect(endpointWarning("localhost:11434")).toBe("incomplete");
    expect(endpointWarning("not a url")).toBe("incomplete");
  });

  it("flags plain HTTP, which phones and tablets tend to refuse", () => {
    expect(endpointWarning("http://localhost:11434/v1")).toBe("plain-http");
  });
});

describe("control values", () => {
  it("parses a colour list, keeping only #rgb and #rrggbb", () => {
    expect(parseColorList("#ff8800, #0CA,#12, #1234, #12345678, blue, ,#abcdef")).toEqual([
      "#ff8800",
      "#0CA",
      "#abcdef",
    ]);
    expect(parseColorList("")).toEqual([]);
  });

  it("shows and stores the converted keys in their controls' units", () => {
    const settings = structuredClone(DEFAULT_SETTINGS);
    storeShownValue(settings, "highlighterAlpha", 55);
    storeShownValue(settings, "defaultSize", "5");
    storeShownValue(settings, "customColors", "#111111, nope, #222");
    storeShownValue(settings, "llmModel", "  gpt-4o \t");
    storeShownValue(settings, "imageModel", "\nimagen ");
    expect(settings).toMatchObject({
      highlighterAlpha: 0.55,
      defaultSize: 5,
      customColors: ["#111111", "#222"],
      llmModel: "gpt-4o",
      imageModel: "imagen",
    });
    expect(shownValue(settings, "highlighterAlpha")).toBe(55);
    expect(shownValue(settings, "defaultSize")).toBe("5");
    expect(shownValue(settings, "customColors")).toBe("#111111, #222");
    expect(shownValue(settings, "llmModel")).toBe("gpt-4o");
  });

  it("passes every other key through untouched, inherited names included", () => {
    const settings = structuredClone(DEFAULT_SETTINGS);
    storeShownValue(settings, "defaultTool", "eraser");
    expect(shownValue(settings, "defaultTool")).toBe("eraser");
    expect(shownValue(settings, "pressureWidth")).toBe(false);
    expect(shownValue(settings, "toString")).toBe(Object.prototype.toString);
    storeShownValue(settings, "constructor", "x");
    expect(shownValue(settings, "constructor")).toBe("x");
  });

  it("rebuilds the tab only for the keys that add or remove rows", () => {
    // pressureWidth shows or hides its warning.
    for (const key of [
      "recognitionProviderId",
      "llmVendor",
      "imageVendor",
      "pressureWidth",
      "ocrModel",
    ]) {
      expect(changesTabLayout(key)).toBe(true);
    }
    for (const key of ["llmModel", "llmBaseUrl", "debugHud", "paperWidth", "defaultTool"]) {
      expect(changesTabLayout(key)).toBe(false);
    }
  });
});

describe("the section shown", () => {
  it("is General on a fresh install", () => {
    expect(shownSectionOf(undefined)).toBe("general");
    expect(shownSectionOf(DEFAULT_SETTINGS.settingsOpen)).toBe("general");
  });

  it("reads a hand-edited value without trusting it", () => {
    expect(shownSectionOf("writing")).toBe("general");
    expect(shownSectionOf(null)).toBe("general");
    expect(shownSectionOf(["nope", 7, "toString", "pages"])).toBe("pages");
  });

  it("keeps what the folding sections stored: the first one open", () => {
    expect(shownSectionOf(["writing"])).toBe("writing");
    expect(shownSectionOf(["shortcuts", "ai"])).toBe("shortcuts");
    expect(shownSectionOf(["on-device"])).toBe("reading");
    expect(shownSectionOf(["advanced", "pages"])).toBe("files");
  });

  it("stores the section as a one-id list", () => {
    expect(withShownSection("reading")).toEqual(["reading"]);
    expect(shownSectionOf(withShownSection("troubleshooting"))).toBe("troubleshooting");
  });
});

describe("choices that set two switches", () => {
  it("reads and writes Back to the pen as both return switches", () => {
    const settings = structuredClone(DEFAULT_SETTINGS);
    expect(returnToPenOf(settings)).toBe("never");
    for (const [choice, reselect, afterUse] of [
      ["reselect", true, false],
      ["after-use", false, true],
      ["both", true, true],
      ["never", false, false],
    ] as const) {
      storeReturnToPen(settings, choice);
      expect([settings.returnToPenOnReselect, settings.returnToPenAfterUse]).toEqual([
        reselect,
        afterUse,
      ]);
      expect(returnToPenOf(settings)).toBe(choice);
    }
    storeReturnToPen(settings, "nonsense");
    expect(returnToPenOf(settings)).toBe("never");
  });

  it("reads and writes the pen menu's settings, leaving out what a change leaves out", () => {
    const settings = structuredClone(DEFAULT_SETTINGS);
    expect(penPreferencesOf(settings)).toEqual({
      snapMode: "hold",
      snapCurve: 50,
      tuckOnWrite: "off",
      returnToPen: "never",
      highlighterTip: "round",
      highlighterAlpha: 0.4,
      straightHighlighter: true,
      highlighterSnapText: true,
      cursor: "ink",
      cursorOutline: false,
    });
    storePenPreferences(settings, { tuckOnWrite: "until-lift" });
    expect(penPreferencesOf(settings)).toEqual({
      snapMode: "hold",
      snapCurve: 50,
      tuckOnWrite: "until-lift",
      returnToPen: "never",
      highlighterTip: "round",
      highlighterAlpha: 0.4,
      straightHighlighter: true,
      highlighterSnapText: true,
      cursor: "ink",
      cursorOutline: false,
    });
    storePenPreferences(settings, { cursor: "crosshair" });
    expect(settings.penCursor).toBe("crosshair");
    // On a tablet whose pen hover the page does not draw (Android) the row is not offered (#353).
    expect(penPreferencesOf(settings, { isLinux: true, isMobile: true }).cursor).toBeNull();
    expect(
      penPreferencesOf(settings, { isLinux: false, isMobile: true, isIosApp: true }).cursor,
    ).toBe("crosshair");
    storePenPreferences(settings, { snapMode: "disabled", snapCurve: 30, returnToPen: "both" });
    expect([settings.snapMode, settings.drawAndHold]).toEqual(["disabled", false]);
    expect(settings.snapCurvatureThreshold).toBe(30);
    expect([settings.returnToPenOnReselect, settings.returnToPenAfterUse]).toEqual([true, true]);
    expect(settings.tuckPenOptionsOnWrite).toBe("until-lift");
    storePenPreferences(settings, {});
    expect(penPreferencesOf(settings)).toEqual({
      snapMode: "disabled",
      snapCurve: 30,
      tuckOnWrite: "until-lift",
      returnToPen: "both",
      highlighterTip: "round",
      highlighterAlpha: 0.4,
      straightHighlighter: true,
      highlighterSnapText: true,
      cursor: "crosshair",
      cursorOutline: false,
    });
    storePenPreferences(settings, { tuckOnWrite: "until-tap" });
    expect(settings.tuckPenOptionsOnWrite).toBe("until-tap");
    storePenPreferences(settings, { cursorOutline: true });
    expect([settings.penCursorOutline, penPreferencesOf(settings).cursorOutline]).toEqual([
      true,
      true,
    ]);
  });

  it("keeps the highlighter's opacity and straightening from its own settings page", () => {
    const settings = structuredClone(DEFAULT_SETTINGS);
    storePenPreferences(settings, { highlighterAlpha: 0.63, straightHighlighter: false });
    // Opacity steps by 5%, as the slider does.
    expect(settings.highlighterAlpha).toBe(0.65);
    expect(settings.straightHighlighter).toBe(false);
    storePenPreferences(settings, { highlighterSnapText: false });
    expect(settings.highlighterSnapText).toBe(false);
    storePenPreferences(settings, { highlighterAlpha: 0 });
    expect(settings.highlighterAlpha).toBe(0.1);
    expect(highlighterAlphaOf(4)).toBe(1);
    expect(highlighterAlphaOf("half")).toBe(0.4);
    expect(penPreferencesOf(settings)).toMatchObject({
      highlighterAlpha: 0.1,
      straightHighlighter: false,
    });
  });

  it("keeps each AI service's model when another is tried and the first chosen again", () => {
    const settings = structuredClone(DEFAULT_SETTINGS);
    settings.llmModel = " claude-opus-5-5 ";
    switchLlmVendor(settings, "openai");
    expect([settings.llmVendor, settings.llmModel]).toEqual(["openai", ""]);
    settings.llmModel = "gpt-4o";
    switchLlmVendor(settings, "anthropic");
    expect([settings.llmVendor, settings.llmModel]).toEqual(["anthropic", "claude-opus-5-5"]);
    expect(settings.llmModels).toEqual({ openai: "gpt-4o" });
    // An emptied model is the service's default, so nothing is kept for it.
    settings.llmModel = "";
    switchLlmVendor(settings, "openai");
    expect(settings.llmModels).toEqual({});
    expect(settings.llmModel).toBe("gpt-4o");
    switchLlmVendor(settings, "openai");
    expect(settings.llmModel).toBe("gpt-4o");
  });

  it("keeps each service's transcription and fallback models the same way (FineNotes#265)", () => {
    const settings = structuredClone(DEFAULT_SETTINGS);
    settings.llmVendor = "openrouter";
    settings.llmTranscribeModel = " google/gemini-2.5-flash ";
    settings.llmFallbackModel = "google/gemma-3-27b-it:free";
    switchLlmVendor(settings, "openai");
    expect([settings.llmTranscribeModel, settings.llmFallbackModel]).toEqual(["", ""]);
    settings.llmTranscribeModel = "gpt-4.1-mini";
    switchLlmVendor(settings, "openrouter");
    expect([settings.llmTranscribeModel, settings.llmFallbackModel]).toEqual([
      "google/gemini-2.5-flash",
      "google/gemma-3-27b-it:free",
    ]);
    expect(settings.llmTranscribeModels).toEqual({ openai: "gpt-4.1-mini" });
    expect(settings.llmFallbackModels).toEqual({});
  });

  it("keeps transcription's own service and its model when the AI service changes", () => {
    const settings = structuredClone(DEFAULT_SETTINGS);
    settings.llmTranscribeModel = "claude-haiku-4-5";
    switchTranscribeVendor(settings, "google");
    expect(settings.transcribeVendor).toBe("google");
    // Anthropic's transcription model is kept for it; Google's starts empty.
    expect(settings.llmTranscribeModel).toBe("");
    expect(settings.llmTranscribeModels).toEqual({ anthropic: "claude-haiku-4-5" });
    settings.llmTranscribeModel = "gemini-3.5-flash-lite";
    // The AI service moves; transcription stays with Google, model and all.
    switchLlmVendor(settings, "openai");
    expect(settings.llmTranscribeModel).toBe("gemini-3.5-flash-lite");
    // Back to following the AI service (now OpenAI): Google's model is kept for later.
    switchTranscribeVendor(settings, "same");
    expect(settings.llmTranscribeModel).toBe("");
    expect(settings.llmTranscribeModels).toEqual({
      anthropic: "claude-haiku-4-5",
      google: "gemini-3.5-flash-lite",
    });
    switchTranscribeVendor(settings, "google");
    expect(settings.llmTranscribeModel).toBe("gemini-3.5-flash-lite");
    // Choosing the service the AI service already is changes no model.
    switchTranscribeVendor(settings, "openai");
    switchTranscribeVendor(settings, "same");
    expect(settings.transcribeVendor).toBe("same");
  });

  it("reads stored model ids and model memories, dropping what is not one", () => {
    expect(modelIdOf(" gpt-4o ")).toBe("gpt-4o");
    expect(modelIdOf(4)).toBe("");
    expect(modelIdOf(undefined)).toBe("");
    expect(modelMemoryOf(undefined)).toEqual({});
    expect(modelMemoryOf(["gpt-4o"])).toEqual({});
    expect(modelMemoryOf({ openai: " gpt-4o ", google: 3, mistral: "x", custom: "" })).toEqual({
      openai: "gpt-4o",
    });
    // Not an inherited member either.
    expect(modelMemoryOf(JSON.parse('{"toString":"x","anthropic":"claude-haiku-4-5"}'))).toEqual({
      anthropic: "claude-haiku-4-5",
    });
  });

  it("reads handwriting on this device as one choice, stored as its two switches", () => {
    const settings = structuredClone(DEFAULT_SETTINGS);
    expect(handwritingReaderOf(settings, false)).toBe("grape");
    expect(handwritingReaderOf(settings, true)).toBe("mine");
    storeHandwritingReader(settings, "grape");
    expect([settings.handwritingOnDevice, settings.useLearnedHandwriting]).toEqual([true, false]);
    expect(handwritingReaderOf(settings, true)).toBe("grape");
    storeHandwritingReader(settings, "mine");
    storeHandwritingReader(settings, "off");
    // Off leaves the learned model's switch as it was, for coming back.
    expect([settings.handwritingOnDevice, settings.useLearnedHandwriting]).toEqual([false, true]);
    expect(handwritingReaderOf(settings, true)).toBe("off");
    storeHandwritingReader(settings, "nonsense");
    expect(handwritingReaderOf(settings, false)).toBe("grape");
  });

  it("keeps the highlighter's tip, reading anything but the chisel as round", () => {
    const settings = structuredClone(DEFAULT_SETTINGS);
    expect(settings.highlighterTip).toBeUndefined();
    expect(penPreferencesOf(settings).highlighterTip).toBe("round");
    storePenPreferences(settings, { highlighterTip: "chisel" });
    expect(settings.highlighterTip).toBe("chisel");
    expect(penPreferencesOf(settings).highlighterTip).toBe("chisel");
    storePenPreferences(settings, { highlighterTip: "felt" as never });
    expect(penPreferencesOf(settings).highlighterTip).toBe("round");
    expect(highlighterTipOf(undefined)).toBe("round");
    expect(highlighterTipOf(7)).toBe("round");
  });

  it("reads a pen setting a file holds in another shape as its default", () => {
    const odd = { snapMode: "no", snapCurvatureThreshold: "x", tuckPenOptionsOnWrite: 1 } as never;
    expect(penPreferencesOf({ ...DEFAULT_SETTINGS, ...(odd as object) })).toMatchObject({
      snapMode: "hold",
      snapCurve: 50,
      tuckOnWrite: "off",
    });
  });

  it("reads Hide pen options while writing from when it was a switch", () => {
    const was = (on: boolean) => ({ ...DEFAULT_SETTINGS, tuckPenOptionsOnWrite: on as never });
    expect(penPreferencesOf(was(true)).tuckOnWrite).toBe("until-tap");
    expect(penPreferencesOf(was(false)).tuckOnWrite).toBe("off");
    // The settings tab's dropdown shows it the same way.
    expect(shownValue(was(true), "tuckPenOptionsOnWrite")).toBe("until-tap");
    const settings = structuredClone(DEFAULT_SETTINGS);
    storeShownValue(settings, "tuckPenOptionsOnWrite", "until-lift");
    expect(settings.tuckPenOptionsOnWrite).toBe("until-lift");
  });

  it("keeps PDFs as they are whichever page appearance is picked after (FineNotes#67)", () => {
    // The reported case: PDFs as they are, then Match Obsidian with Obsidian
    // dark. When the two were one dropdown, Match Obsidian turned PDFs dark.
    const settings = structuredClone(DEFAULT_SETTINGS);
    storeShownValue(settings, "invertPdfPages", false);
    for (const appearance of ["dark", "system", "light", "system"] as const) {
      storeShownValue(settings, "pageAppearance", appearance);
      expect(settings.invertPdfPages).toBe(false);
    }
    const pdf = { kind: "pdf", path: "Lecture.pdf", page: 0 } as const;
    const theme = shownPaperTheme(settings, true);
    expect(theme.night).toBe(true);
    expect(pageLook(pdf, theme).night).toBe(false);
  });

  it("shows Page appearance and Dark PDF pages as stored, anything unknown as the default", () => {
    for (const value of ["light", "dark", "system"] as const) {
      expect(pageAppearanceOf(value)).toBe(value);
    }
    expect(pageAppearanceOf("sepia")).toBe("light");
    const odd = { ...DEFAULT_SETTINGS, pageAppearance: 3 as never, invertPdfPages: "no" as never };
    expect([shownValue(odd, "pageAppearance"), shownValue(odd, "invertPdfPages")]).toEqual([
      "light",
      true,
    ]);
  });
});

describe("handwriting recognition as one choice", () => {
  const recognition = (provider: string, auto: boolean) => ({
    recognitionProviderId: provider,
    autoRecognize: auto,
  });

  it("reads the two stored keys as one choice", () => {
    expect(recognitionChoiceOf(recognition(LLM_PROVIDER_ID, true))).toBe(AUTO_RECOGNITION);
    expect(recognitionChoiceOf(recognition(LLM_PROVIDER_ID, false))).toBe(LLM_PROVIDER_ID);
    // The old switch only ever acted with Cloud AI: with Manual it is Manual.
    expect(recognitionChoiceOf(recognition("manual", true))).toBe("manual");
  });

  it("stores a choice as the two keys", () => {
    const settings = recognition("manual", false);
    storeRecognitionChoice(settings, AUTO_RECOGNITION);
    expect(settings).toEqual(recognition(LLM_PROVIDER_ID, true));
    storeRecognitionChoice(settings, LLM_PROVIDER_ID);
    expect(settings).toEqual(recognition(LLM_PROVIDER_ID, false));
    storeRecognitionChoice(settings, "manual");
    expect(settings).toEqual(recognition("manual", false));
  });
});
