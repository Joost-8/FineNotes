import { foldersChanged, pagesIdFor, setPagesRoot } from "./view/pages-place";
import { NotebooksSidebar, VIEW_TYPE_NOTEBOOKS } from "./view/notebooks-sidebar";
import { moveOutlineSeen } from "./view/pdf-outline-updates";
import {
  DEFAULT_GALLERY_URL,
  type GalleryEntry,
  TEMPLATE_EXTENSION,
  readGalleryIndex,
} from "./import/template-package";
import {
  ShareTemplateModal,
  TemplateFileSuggestModal,
  TemplateGalleryModal,
} from "./view/template-ui";
import type { PickedFile } from "./view/import-notebook-modal";
import { nightPdfPass } from "./canvas/night-gl";
import { mimeForExtension } from "./canvas/image-raster";
import {
  equationsChanged,
  onTypesettingWanted,
  setEquationTypesetter,
} from "./canvas/equation-paint";
import { asyncTypesetter } from "./canvas/async-typesetter";
import { MATHJAX_RUNTIME } from "./canvas/mathjax-asset";
import { MathJaxClient } from "./view/mathjax-client";
import { StickerModal } from "./view/sticker-modal";
import { stickerFileName, stickerSvg } from "./model/stickers";
import { type ShapeToolStyle, readShapeToolStyle } from "./model/shape-style";
import { DEFAULT_FILL_COLOR, type FillGap, readFillGap } from "./model/fill-region";
import { LibraryAi } from "./view/library-ai";
import { keepNotebookPaired } from "./view/notebook-pair";
import { HomeAsk } from "./view/home-ask";
import { EmptyTabHomeButton } from "./view/empty-tab-home-button";
import { openRecent, recentOnDevice } from "./view/empty-tab-recents";
import { newHomeLeaf } from "./view/home-leaf";
import { FileExplorerNotebookButton } from "./view/file-explorer-notebook-button";
import { ExplorerFolderNotebooks } from "./view/explorer-folder-notebooks";
import type { SharingFeature } from "./view/sharing-feature";
import { loadSharing } from "./view/sharing-load";
import { WordCheck, bundledWords } from "./view/word-check";
import { LanguagePacks } from "./view/language-packs";
import { NeatenService } from "./view/neaten";
import type { NeatnessControl } from "./view/neatness-row";
import { neatnessOf } from "./recognition/writer/neatness";
import { WriteInHand } from "./view/write-in-hand";
import { isNotebookOwnFolder, outsideNotebookFolder } from "./model/folder-notebook";
import { DEFAULT_SHAPE_COLOR, parseHexColor, recentColorsOf } from "./model/colors";
import {
  type TapeMode,
  tapeColorOf,
  tapeHeightOf,
  tapeHeightsOf,
  tapeModeOf,
} from "./model/cover-tape";
import { DEFAULT_PEN_GESTURES, type PenGestures, penGesturesOf } from "./ink/pen-gestures";
import {
  type Editor,
  MarkdownView,
  apiVersion,
  Notice,
  addIcon,
  getIcon,
  Platform,
  Plugin,
  type RequestUrlResponse,
  requestUrl,
  type TAbstractFile,
  TFile,
  TFolder,
  type ViewState,
  WorkspaceLeaf,
  normalizePath,
} from "obsidian";
import {
  fingerTapActionOf,
  oneFingerTapActionOf,
  storedDoubleTap,
  tapsToUndo,
} from "./input/finger-tap-action";
import { disposeVaultFonts } from "./view/font-store";
import { type OsFacts, bugFormDevice, bugReportUrl, osName } from "./model/bug-report";
import { readOsFacts } from "./view/os-facts";
import {
  ICON_IMPORT_NOTEBOOK,
  ICON_IMPORT_NOTEBOOK_SVG,
  ICON_LIBRARY,
  ICON_LIBRARY_SVG,
  ICON_NEW_NOTEBOOK,
  ICON_STYLUS_ONLY,
  ICON_STYLUS_ONLY_SVG,
  PREVIOUS_PLUGIN_ID,
  VIEW_TYPE_INK,
  VIEW_TYPE_NOTE,
  VIEW_TYPE_LIBRARY,
} from "./constants";
import { DEFAULT_SETTINGS, GoodObsidianSettingTab, type GoodObsidianSettings } from "./settings";
import { laserDefaultColorOf, laserSustainOf } from "./settings-data";
import {
  type PageAppearance,
  type PenPreferences,
  loadSnapSettings,
  modelIdOf,
  modelMemoryOf,
  shownPaperTheme,
  storeHandwritingReader,
  snapModeOf,
  storePenPreferences,
  switchLlmVendor,
  switchTranscribeVendor,
} from "./settings-data";
import { penCursorStyleOf } from "./view/pen-cursor";
import { openLearnWindowOnce } from "./view/learn-window";
import { fullScreenGroups, parseFullScreen, storedFullScreen } from "./view/full-screen-model";
import { findStatusBar, hidesStatusBar, SystemStatusBar } from "./view/system-status-bar";
import { EINK_STORAGE_KEY, EinkScreen } from "./view/eink-screen";
import { createExtensionApi, installExtensionApi } from "./view/extension-wiring";
import { type PillDock, parsePillDock } from "./view/pill-dock-model";
import { type BarDock, parseBarDock, pillAfterBarMove } from "./view/bar-dock-model";
import { initToolbarLock } from "./view/toolbar-lock";
import { parsePillRowOn } from "./view/pill-row-model";
import { ShortcutStore } from "./view/shortcut-store";
import { buildInkFile, parseInkFile } from "./model/serialize";
import { devicePagesNotebookText } from "./model/device-pages-writer";
import { notebookIdOfText } from "./model/device-pages";
import { movePagesFolder } from "./view/device-pages-files";
import {
  ReceivePages,
  type TransferTarget,
  prepareTransfer,
  rememberTarget,
  removePagesById,
  transferRefusal,
} from "./model/page-transfer";
import type { RecognitionProvider } from "./recognition/provider";
import { createProviderRegistry, resolveProvider } from "./recognition/registry";
import { MANUAL_PROVIDER_ID } from "./recognition/manual";
import { LlmProvider } from "./recognition/llm";
import { LLM_PROVIDER_ID, type LlmVendor, VENDORS } from "./recognition/llm-request";
import { transcriptionModel } from "./recognition/model-choice";
import {
  type AutoBackoff,
  NO_BACKOFF,
  afterAutoFailure,
  autoWaitLeft,
  showsAutoFailure,
} from "./recognition/auto-backoff";
import { postJson } from "./recognition/http";
import {
  type KeyStore,
  type SecretStorageLike,
  SecretKeyStore,
  SettingsKeyStore,
  migrateKeys,
} from "./recognition/key-store";
import {
  type AiSetup,
  TRANSCRIBE_VENDOR_CHOICES,
  type TranscribeVendorChoice,
  resolveImageVendor,
  resolveTranscribeVendor,
  textAvailability,
} from "./recognition/ai-menu-model";
import { DEFAULT_IMAGE_MODELS, canGenerateImages } from "./recognition/ai-image";
import {
  type AiVendorConfig,
  type ImageConfig,
  type SpeechConfig,
  assertSpeechConfigured,
  speechLabel,
  targetLabel,
  transcribeAudio,
} from "./recognition/ai-client";
import type { KeySlot } from "./recognition/audio-request";
import { isOnlineSpeechService, isSpeechService } from "./audio/online-speech";
import {
  OPENROUTER_CALLBACK_ACTION,
  buildKeyExchangeRequest,
  buildOpenRouterAuthUrl,
  codeChallenge,
  extractOpenRouterKey,
  generateCodeVerifier,
} from "./recognition/openrouter-auth";
import { INBOX_FOLDER, InboxRuns, isInboxPdf } from "./model/inbox";
import { PdfSharePrompt } from "./view/pdf-share-prompt";
import {
  FINENOTES_LINK_ACTION,
  parseFinenotesLink,
  pdfByName,
  pdfCandidates,
} from "./model/finenotes-link";
import { ConfirmModal } from "./ui/confirm-modal";
import { WhatsNewModal } from "./ui/whats-new-modal";
import { PLUGIN_PAGE_URL } from "./model/update-check";
import {
  HANDWRITING_FOLDER,
  folderMoves,
  legacyCorrectionsFile,
  movedPath,
  stickerFolderFor,
  templateFolderFor,
} from "./model/vault-folders";
import { UpdateNotice } from "./view/update-notice";
import { releasedChangelog } from "./changelog";
import {
  type HomeCardKind,
  highlightsSince,
  EARLIEST_NEWS,
  newsControls,
  nextNewsSince,
} from "./model/tips";
import { type TipsPage, TipsModal } from "./view/tips-modal";
import { ICON_TEXT_NOTE, TextNoteView } from "./view/note-view";
import { followNoteFiles } from "./view/note-files";
import { freeNoteName, isTextNoteName, newNoteFile } from "./model/text-note-file";
import {
  type Feature,
  PEN_GESTURE_PREFIX,
  featureById,
  hiddenFeatureIds,
  switchValue,
  withHiddenFeature,
} from "./model/feature-index";
import { TRY_PAGE_PATH, tryPageDocument } from "./model/try-page";
import type { FeatureHost } from "./view/feature-rows";
import {
  type NudgeEvent,
  type NudgeState,
  dayOf,
  dueNudge,
  markShown,
  parseNudges,
  recordUse,
} from "./model/nudges";
import { inlineEditorHost, registerHandwriteHere } from "./view/handwrite-here";
import { setActiveInlinePressureWidth } from "./view/inline-editor-registry";
import { cleanHandwriteSettings } from "./model/handwrite-blocks";
import { InkView } from "./view/ink-view";
import { CompanionPdfManager } from "./view/companion-pdf";
import { starsOf } from "./model/favorites";
import {
  type SimplePart,
  allSimpleClasses,
  simpleClasses,
  simplePartsOf,
} from "./model/simple-mode";
import {
  LOOK_PALETTES,
  LOOK_STYLES,
  lookClasses,
  lookPaletteNames,
  lookPaletteOf,
  lookStyleNames,
  lookStyleOf,
  nextLook,
} from "./model/look";
import { HOME_FILE, HOME_FILE_TEXT, isOwnHomeText } from "./model/home-file";
import {
  dropPaths,
  dropStyles,
  folderStylesOf,
  movePaths,
  moveStyles,
} from "./model/library-style";
import { exportNamesOf, movePdfNames } from "./export/export-name";
import { moveGuidePaths } from "./model/writing-guides";
import { prepareImageBytes } from "./view/image-import";
import { LibraryView, unstackTabsOf } from "./view/library-view";
import { MARKDOWN_VIEW_TYPE, ViewRouter, isInkNote, showAs } from "./view/view-routing";
import { PageEmbeds } from "./view/page-embed";
import { embedInsertion } from "./view/page-embed-model";
import type { EraserMode } from "./view/toolbar";
import type { EraserFilter } from "./ink/stroke-eraser";
import type { LassoFilter, LassoMode } from "./canvas/lasso";
import type { RulerKind } from "./canvas/ruler-geometry";
import {
  DEFAULT_NOTEBOOK_CHOICES,
  type NotebookChoices,
  type NotebookType,
  buildNewDocument,
  buildImageNotebook,
  buildPdfNotebook,
  cleanTitle,
  dialogChoices,
  joinVaultPath,
  newNoteBody,
  normalizeFolder,
  notebookPaths,
  parseNotebookChoices,
  parseNotebookTemplate,
  sanitizeFileName,
  stripInkSuffix,
  homeTargetFolder,
  targetFolder,
  uniqueFileName,
} from "./model/new-notebook";
import { NewNotebookModal } from "./view/new-notebook-modal";
import { type CoverPictureChoice, applyCoverPicture } from "./view/cover-picture-pick";
import { rememberMyCover } from "./view/my-covers-host";
import { openImportNotebookModal } from "./view/import-notebook-modal";
import {
  type StickerPaths,
  WELCOME_TITLE,
  buildWelcomeNotebook,
  shouldShowWelcome,
  welcomeStickerFiles,
} from "./model/welcome";
import { WelcomeModal } from "./view/welcome-modal";
import { type HomeCard, closeHomeCard, homeCardOf } from "./model/home-card";
import { saveImageAttachment } from "./view/image-import";
import { VaultPaperLibrary } from "./view/paper-library-host";
import { PdfBackdropCache } from "./view/pdf-backdrop";
import { VaultBackdropRenderer } from "./view/backdrop-renderer";
import { thumbnailRasterScale } from "./view/page-sidebar";
import { renderPageThumbnail } from "./canvas/renderer";
import { PAPER_COPY_PREFIX, type PaperEntry, paperName } from "./model/paper-library";
import { buildDesignedNotebook } from "./model/paper-design";

/** Where the name a user shares templates under is remembered, on this device. */
/** Set once the Notebooks view was added to the left sidebar, on this device. */
const NOTEBOOKS_SIDEBAR_ADDED_KEY = "finenotes-notebooks-sidebar-added";
const SHARE_AUTHOR_KEY = "finenotes:share-author";
/** The notebooks pages were sent to last, in this device's local storage. */
const RECENT_TARGETS_KEY = "goodobsidian:move-targets";
/** The notebook files this device has seen are endless boards (FineNotes#46), by path. */
const BOARDS_KEY = "goodobsidian:boards";

/** Pages were added to a notebook; `undo` takes exactly those pages (or the new notebook) away. */
export interface TransferReceipt {
  path: string;
  /** What the notebook is called, for the notice. */
  title: string;
  undo: () => Promise<void>;
}
import { FileMoveTracker } from "./view/file-moves";
import { Flashcards } from "./view/flashcards";
import { measurePdfPages } from "./view/pdf-pages";
import { setUpPdfPasswords } from "./view/pdf-password-modal";
import { pdfLabel, pdfPasswords } from "./view/pdf-password";
import { NotebookPickModal } from "./view/notebook-pick-modal";
import { readPdfOutline } from "./view/pdf-outline";
import { SetPagesContents } from "./model/contents";
import { addedEntries, outlineContents } from "./model/pdf-outline";
import { VaultPdfSuggestModal } from "./view/pdf-import-modal";
import { type PdfNotebookPick, askPdfNotebook } from "./view/pdf-notebook-ask";
import type { AttachmentFolders, InkDocument, Page, ScrollDirection } from "./model/document";
import { type ImageMenuContext, registerImageMenuEntry } from "./view/image-menu";
import type { InkSurface } from "./view/ink-surface";
import { GrapeFiles } from "./view/grape-files";
import { wireGrapeNews } from "./view/grape-news-card";
import { StartupLog } from "./view/startup-log";
import { DeviceTranscriber, decodeForSpeech } from "./view/device-transcriber";
import { ModelRegistry } from "./view/model-downloads";
import { Translator } from "./view/translator";
import { obsidianOcrDeps } from "./view/ocr-deps";
import { cleanupText, removeOtherOcrModels } from "./view/ocr-models";
import { OcrOfferModal } from "./view/ocr-offer";
import { isBusy } from "./downloads/model-manifest";
import { OcrService } from "./view/ocr-service";
import { OcrStatus } from "./view/ocr-status";
import { OCR_TIERS, effectiveOcrTier, ocrTiersFor } from "./recognition/ocr/ocr-model";
import { HandwritingReader, readingText } from "./view/handwriting";
import { writerGlyphs } from "./view/calc-notes";
import { ReadingGuard } from "./recognition/reading-guard";
import {
  type DrawnSheet,
  HandwritingLearner,
  type LearningHost,
  learnedModelPath,
  learnedRecord,
  showRelearnNotice,
  writePracticePage,
  writeSymbolPractice,
} from "./view/handwriting-learning";
import { buildDrawnFile, buildPracticeFile, isSymbolSet } from "./recognition/practice";
import { newCorrections, relearnDue } from "./recognition/hwr/learned-model";
import { NOTEBOOK_FILE_SUFFIX, PRACTICE_FILE_SUFFIX, SINGLE_PAGE_FILE_SUFFIX } from "./constants";
import { DEFAULT_PAGE_GEOMETRY } from "./model/document";
import type { TextStyle } from "./model/text-style";
import { errorMessage } from "./util/errors";
import changelogMd from "../CHANGELOG.md";
import { type PenInks } from "./model/pen-inks";
import { penSaveKeysOf, refillSettings, usableSettings } from "./model/synced-pens";
import { syncInlineEditors } from "./view/embed-inline-editor";
import { type WidthPresets } from "./model/width-presets";
import { type PenStabilization, penStabilizationOf } from "./model/pen-stabilization";
import { type SavedPen, savedPensOf, withPenIds } from "./model/saved-pens";
import {
  type BarPreset,
  type ToolbarLayout,
  essentialsLayout,
  isItemOff,
  layoutInUse,
  migrateLayout,
  normalizeLayout,
  parseBarPreset,
  placeOf,
} from "./view/toolbar-layout";
import {
  type CalculatorData,
  parseCalculatorData,
  renameCalculatorHistory,
} from "./model/calculator-store";
import { writeSystemText } from "./view/system-clipboard";
import { InterfaceLanguage } from "./view/interface-language";
import { EN } from "./i18n/en";
import { t, tn } from "./i18n/translate";

/** How many times the Text tool's hint pill is shown before it stops by itself. */
const TEXT_HINT_SHOWS = 3;

/** What this device counted for the earned hints: per device, never synced. */
const NUDGES_KEY = "finenotes:nudges";

/** Where "Ask for it" starts a request; the searched words become its title. */
const ASK_URL = "https://github.com/Joost-8/FineNotes/discussions/new?category=ideas";

/** The pen in hand is saved once it has been left alone this long, ms: a width slider drags. */
const LAST_PEN_SAVE_MS = 600;

/** How long after the layout is ready a bundled Grape is written to disk: off the startup path. */
const GRAPE_BRIDGE_DELAY_MS = 8000;
/** How long after startup the writer's readiness is first looked at (it reads the practice sheets). */
const WARM_WRITER_MS = 10_000;

/** How long after the layout is ready the daily update check runs: off the startup path. */
const UPDATE_CHECK_DELAY_MS = 20_000;
/** How long a new install waits before making the Home note: a vault syncing in has notes by then. */
const HOME_FILE_DELAY_MS = 5000;
/** How long an `obsidian://finenotes?do=pdf` link waits for its file to reach the vault. */
const PDF_LINK_WAIT_MS = 15_000;
/** How long an inbox notebook waits for a link to claim it before a notice says it is there. */
const INBOX_LINK_GRACE_MS = 1500;
/** This device's record of the last update check (update-notice.ts). */
const UPDATE_KEY = "finenotes:update-check";

/** How long after load the main thread is watched for stalls (startup-log.ts), and how often. */
const STARTUP_WATCH_MS = 90_000;
const STARTUP_TICK_MS = 250;

/**
 * What `runRecognition` transcribes: the notebook view. An interface so the
 * consent logic below does not depend on the view's whole surface.
 */
export interface RecognitionTarget {
  recognize(engine: RecognitionProvider, background?: boolean): Promise<void>;
}

/** Where a key exchange with OpenRouter ended: a key, or what to tell the user. */
type OpenRouterOutcome = { key: string } | { problem: string };

export default class GoodObsidianPlugin extends Plugin {
  private readonly explorerNotebookButton = new FileExplorerNotebookButton(
    () => void this.openLibrary(),
  );

  private readonly explorerFolderNotebooks = new ExplorerFolderNotebooks({
    folder: (path) => this.app.vault.getFolderByPath(path),
    activeFile: () => this.app.workspace.getActiveFile(),
    onFileOpen: (handler) => {
      const ref = this.app.workspace.on("file-open", handler);
      this.registerEvent(ref);
      return () => this.app.workspace.offref(ref);
    },
    activateLeaf: (leaf) => this.app.workspace.setActiveLeaf(leaf, { focus: true }),
    open: (file, newTab) => {
      const tab = this.app.workspace.getLeaf(newTab);
      void tab.setViewState({ type: VIEW_TYPE_INK, active: true, state: { file: file.path } });
    },
  });

  /** The AI on the library: Suggest name, Put in order, What's in here? (library-ai.ts). */
  readonly libraryAi = new LibraryAi(this);
  /** The chat over all notebooks, on Home (home-ask.ts); made when it is first opened. */
  private homeAsk: HomeAsk | null = null;

  private readonly emptyTabHome = new EmptyTabHomeButton(
    (leaf) => void this.openLibrary(leaf),
    () => recentOnDevice(this.app, (file) => this.isInkFile(file), this.settings.libraryHidden),
    (path, leaf) =>
      // Renamed or deleted since it was drawn: the list is drawn again.
      void openRecent(this.app, path, leaf).then((there) => {
        if (!there) this.syncExplorerNotebookButton();
      }),
  );

  private syncExplorerNotebookButton(): void {
    this.emptyTabHome.sync(
      this.app.workspace
        .getLeavesOfType("empty")
        .map((leaf) => ({ leaf, el: leaf.view.containerEl })),
    );
    const explorers = this.app.workspace.getLeavesOfType("file-explorer").map((leaf) => leaf.view);
    this.explorerNotebookButton.sync(
      explorers.map((view) => view.containerEl),
      this.settings.showNewNotebookInExplorer,
    );
    this.explorerFolderNotebooks.sync(explorers, this.settings.folderNotebooks);
  }

  override settings!: GoodObsidianSettings;
  /** `![[Notebook#page=3]]` previews in notes; repainted when the page appearance changes. */
  private pageEmbeds: PageEmbeds | null = null;

  activateInlineEmbed(file: TFile, pageId: string): void {
    this.pageEmbeds?.activateInline(file, pageId);
  }
  /** Transcription engines by id. Manual always; the cloud one is added on load. */
  readonly providers = createProviderRegistry();
  /** Where API keys live: Obsidian's keychain when it has one (see key-store.ts). */
  keys!: KeyStore;

  /**
   * The PKCE secret of the OpenRouter sign-in the user started, until the
   * browser comes back with a code or the settings change under it. Memory
   * only: saved with the settings it would sync to every device and outlive
   * an abandoned sign-in. Losing it (Obsidian restarted meanwhile) just means
   * pressing Connect again.
   */
  private openRouterVerifier: string | null = null;
  private settingTab: GoodObsidianSettingTab | null = null;

  /** True when this vault had no saved settings: a new install, with no news to show. */
  private firstInstall = false;
  /** A save of the pen in hand, waiting for the picking to rest. */
  private lastPenTimer = 0;

  /** Which view each note opens in (see view-routing.ts). */
  private readonly router = new ViewRouter();

  /** Models downloaded on first use, listed under Settings › Models on this device (model-downloads.ts). */
  readonly models = new ModelRegistry(this.app, () => this.pluginDir);

  /** Translating selected text on this device (translator.ts). */
  readonly translator = new Translator({
    app: this.app,
    models: this.models,
    pluginDir: () => this.pluginDir,
  });

  /** Transcribing recordings on this device: one job at a time (device-transcriber.ts). */
  readonly speech = new DeviceTranscriber({
    app: this.app,
    models: this.models,
    speechSettings: () => ({
      model: this.settings.speechModel,
      language: this.settings.speechLanguage,
    }),
  });

  /**
   * Reading scanned PDF pages on this device, for the notebooks that have
   * them open (ocr-service.ts); its model is offered when first needed.
   */
  readonly ocr = new OcrService(
    obsidianOcrDeps({
      app: this.app,
      pluginDir: () => this.pluginDir,
      models: this.models,
      enabled: () => this.settings.ocrScannedPdfs !== false,
      tier: () => effectiveOcrTier(this.settings.ocrModel, Platform.isMobile),
      mobile: () => Platform.isMobile,
      offer: (ask) => this.offerOcrReader(ask),
      guard: () => this.ocrGuard,
    }).deps,
  );

  /** Grape, downloaded on first use, or written from the bundle (grape-files.ts). */
  readonly grape = new GrapeFiles(this.models);
  /** Grape's language packs on this device (language-packs.ts). */
  readonly languagePacks = new LanguagePacks(this.app, () => this.pluginDir, this.models);
  /** Whether a newer FineNotes is out: the dot on the gear (update-notice.ts). */
  readonly updates = new UpdateNotice({
    current: this.manifest.version,
    enabled: () => this.settings.checkForUpdates,
    remind: () => this.settings.updateReminders,
    load: () => this.app.loadLocalStorage(UPDATE_KEY) as unknown,
    save: (record) => this.app.saveLocalStorage(UPDATE_KEY, record),
  });

  /** The language of the interface, and getting its table (interface-language.ts). */
  readonly language = new InterfaceLanguage({
    version: this.manifest.version,
    pluginDir: () => this.pluginDir,
    adapter: this.app.vault.adapter,
    chosen: () => this.settings.interfaceLanguage,
  });

  /** The first 90 s: steps and main-thread stalls, for the diagnostics export (startup-log.ts). */
  readonly startup = new StartupLog(() => performance.now());

  /** The on-device handwriting reader, started on first use. */
  readonly handwriting = new HandwritingReader(
    this.app,
    () => ({
      customPath: this.settings.hwrModelPath ?? "",
      // Each Grape reads with the model learned from it, when its file is
      // here and "Read with my learned model" is on. The file decides, not
      // the record: a model put back by hand reads too.
      learnedPath:
        this.settings.useLearnedHandwriting !== false
          ? learnedModelPath(this.pluginDir, false, this.grape.id)
          : "",
    }),
    () => this.grape.source(),
    () => this.languagePacks.ready(),
    (language) => this.languagePacks.seen(language),
  );

  /**
   * Keeps a page that took the app down while it was read on this device
   * from being read again at every launch (set up in `onload`).
   */
  readingGuard!: ReadingGuard;
  /** The same for reading PDF pages (ocr-service.ts); null until the plugin has loaded. */
  ocrGuard: ReadingGuard | null = null;

  /** Learning the user's handwriting, in the background; one run at a time. */
  readonly learner = new HandwritingLearner(() => this.learningHost());

  /** Checking words read on the device, and the answers to learn from. */
  readonly wordCheck = new WordCheck(
    this.app,
    () => this.pluginDir,
    bundledWords,
    (language) => this.languagePacks.words(language),
  );

  /** Neaten: selected handwriting rewritten in the writer's own hand (view/neaten.ts). */
  readonly neaten = new NeatenService({
    app: this.app,
    models: this.models,
    handwriting: this.handwriting,
    lexicon: () => this.wordCheck.lexicon(),
    learningHost: () => this.learningHost(),
    answers: (note, pageId) => this.wordCheck.answersOn(note, pageId),
    written: (note, pageId) => this.wordCheck.writtenOn(note, pageId),
    pauseOcr: () => this.ocr.pause(),
    neatness: () => neatnessOf(this.settings.beautifyNeatness),
  });

  /** Known text (a corrected word, a text box, an answer) written in the writer's hand. */
  readonly writeInHand = new WriteInHand(this.neaten, {
    off: () => this.settings.writingNoticeOff,
    turnOff: () => {
      this.settings.writingNoticeOff = true;
      void this.saveSettings();
    },
  });

  /** "Help improve Grape", in a build that has it (`view/sharing-load.ts`); else null. */
  sharing: SharingFeature | null = null;

  /** This plugin's folder in the vault. */
  get pluginDir(): string {
    return this.manifest.dir ?? `${this.app.vault.configDir}/plugins/${this.manifest.id}`;
  }

  /** What learning the user's handwriting needs from the plugin. */
  learningHost(): LearningHost {
    return {
      app: this.app,
      pluginDir: this.pluginDir,
      settings: this.settings,
      saveSettings: () => this.saveSettings(),
      createPracticeFile: (set, only, drawn) => this.createPracticeFile(set, only, drawn),
      reloadReader: () => this.handwriting.dispose(),
      baseId: this.grape.id,
      baseModel: async () => {
        const grape = await this.grape.source("ask");
        return grape ? grape.read() : null;
      },
      baseHere: async () => (await this.grape.model.file()) !== null,
      openNotebook: (path) => {
        for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE_INK)) {
          const view = leaf.view;
          if (view instanceof InkView && view.file?.path === path) return view.document;
        }
        return null;
      },
    };
  }

  /** Every notebook's flashcards. */
  flashcards!: Flashcards;

  /** Notes keep pointing at the PDFs, pictures and recordings that move (#14). */
  readonly fileMoves = new FileMoveTracker(this.app, {
    isInkFile: (file) => file instanceof TFile && this.isInkFile(file),
    openNotePaths: () =>
      new Set(this.openNotebooks().flatMap((view) => (view.file ? [view.file.path] : []))),
    relinkOpen: () => {
      for (const view of this.openNotebooks()) view.relinkMovedFiles();
    },
    paperWidth: () => this.settings.paperWidth,
  });

  /** Companion PDFs: this device's journal and the one export queue (`view/companion-pdf.ts`). */
  readonly companionPdfs = new CompanionPdfManager(this.app);

  /** The transcription engine chosen in the settings; Manual when it is gone. */
  activeProvider(): RecognitionProvider {
    return resolveProvider(this.providers, this.settings.recognitionProviderId);
  }

  override async onload(): Promise<void> {
    this.startup.mark("onload");
    this.watchStartup();
    // Each vendor reads only its own key slot, so a cloud key can never reach
    // an arbitrary user-configured URL (the custom endpoint has a slot of its own).
    // Registered before the settings load, which check the saved provider
    // against this registry; the config is read lazily, on each request.
    const cloud = new LlmProvider(() => this.transcriptionAiConfig());
    this.providers.set(cloud.id, cloud);

    await this.loadSettings();
    this.installTypesetter();
    // Lock toolbar (toolbar-lock.ts), kept per device as the bar's edge is.
    initToolbarLock(this.app.loadLocalStorage("goodobsidian:toolbar-locked"), (on) =>
      this.app.saveLocalStorage("goodobsidian:toolbar-locked", on ? "true" : null),
    );
    // Before anything with words in it is made.
    await this.language.start();
    // A notebook's typed export name (#318) names its companion PDF too, and
    // both keep one record of the file that is the notebook's own.
    this.companionPdfs.register(this, () => this.openNotebooks().map((view) => view.companion), {
      get: (path) => exportNamesOf(this.settings.exportNames)[path],
      setFile: (path, file) => {
        const names = exportNamesOf(this.settings.exportNames);
        const entry = names[path];
        if (!entry || entry.file === file) return;
        this.settings.exportNames = { ...names, [path]: { name: entry.name, file } };
        void this.saveSettings();
      },
    });
    this.addCommand({
      id: "update-companion-pdf",
      name: t("notebooks.companion.updateNow"),
      checkCallback: (checking) => {
        const view = this.app.workspace.getActiveViewOfType(InkView);
        if (!view?.companion.enabled) return false;
        if (!checking) void view.companion.updateNow();
        return true;
      },
    });
    this.installFullScreen();
    this.installEink();
    installExtensionApi(this, this.api);
    // The chosen speech model shows under Settings › Models on this device from the start.
    this.speech.store();
    await this.setUpKeyStore();
    setUpPdfPasswords(this.app);
    // A pen picked just before the plugin stops is still kept.
    this.register(() => {
      if (!this.lastPenTimer) return;
      window.clearTimeout(this.lastPenTimer);
      void this.saveSettings();
    });

    this.setUpReadingGuard();
    this.applySimpleLook();
    this.applyLook();
    this.register(() => this.wearLook([]));
    this.register(() => {
      if (typeof document !== "undefined") document.body.classList.remove(...allSimpleClasses());
    });
    // Fonts fetched for text boxes leave the document with the plugin.
    this.register(disposeVaultFonts);
    this.flashcards = new Flashcards(this);
    this.register(() => nightPdfPass.release());
    this.registerView(VIEW_TYPE_INK, (leaf) => new InkView(leaf, this));
    this.registerView(
      VIEW_TYPE_NOTE,
      (leaf) =>
        new TextNoteView(leaf, {
          pressure: () => this.settings.pressureWidth,
          highlighterAlpha: () => this.settings.highlighterAlpha,
          gestures: () => penGesturesOf(this.settings.penGestures),
          holdShapes: () => snapModeOf(this.settings) !== "disabled",
          onlyStylus: () => this.settings.onlyStylusMode,
          openLibrary: () => void this.openLibrary(),
          newNote: (folder) => void this.createTextNote(folder),
          fullScreenOffered: () => this.fullScreenOffered,
          fullScreen: () => this.fullScreen,
          toggleFullScreen: () => this.toggleFullScreen(),
          loadCalculator: () => parseCalculatorData(this.settings.calculator),
          saveCalculator: (data) => this.saveCalculator(data),
          reading: {
            enabled: () => this.settings.handwritingOnDevice !== false,
            guard: this.readingGuard,
            read: async (strokes) => {
              const reading = await this.handwriting.readPage(strokes);
              return {
                text: readingText(reading),
                lines: reading.lines.map((line) => ({ text: line.text, words: line.words })),
              };
            },
          },
          maths: {
            enabled: () =>
              this.settings.calcNotes === true && this.settings.handwritingOnDevice !== false,
            columns: () =>
              this.settings.columnSums === true && this.settings.handwritingOnDevice !== false,
            reader: this.handwriting,
            glyphs: () => writerGlyphs(this.app, this.learningHost()),
          },
          plugin: this,
        }),
    );
    const at = (shown: string) => homeTargetFolder(shown, this.settings.newNotebookFolder);
    this.registerView(
      VIEW_TYPE_LIBRARY,
      (leaf) =>
        new LibraryView(leaf, {
          ask: {
            offered: () => textAvailability(this.aiSetup()).enabled,
            chat: () => (this.homeAsk ??= new HomeAsk(this.app, this)),
          },
          newNotebook: (folder) => this.openNewNotebookDialog(at(folder)),
          newNote: (folder) => void this.createTextNote(at(folder)),
          newBoard: (folder) => this.openNewNotebookDialog(at(folder), "endless"),
          importFromApp: (folder) => this.openImportNotebook(at(folder)),
          importImage: (file, folder) => void this.createNotebookFromImage(file, at(folder)),
          openSettings: () => this.openOwnSettings(),
          openTips: (page) => this.openTips(page),
          features: this.featureHost(),
          homeCard: () => this.homeCard(),
          flashcards: this.flashcards,
          dismissHomeCard: (kind) => this.dismissHomeCard(kind),
          simpleLook: () => this.settings.simpleLook,
          setSimpleLook: (on) => this.setSimpleLook(on),
          simpleParts: () => this.settings.simpleLookShow,
          setSimpleParts: (parts) => this.setSimpleParts(parts),
          update: () => this.updates.available,
          openUpdate: () => this.openUpdatePage(),
          checkUpdate: () => this.updates.checkNow(),
          onUpdateChange: (listener) => this.updates.subscribe(listener),
          importPdf: (source, folder) => {
            const name = source.file.name.replace(/\.pdf$/i, "");
            void this.createNotebookFromPdfBytes(
              name,
              this.pdfNotebookChoices(),
              at(folder),
              () =>
                source.kind === "vault"
                  ? this.app.vault.readBinary(source.file)
                  : source.file.arrayBuffer(),
              source.kind === "vault" ? source.file.path : { name },
              true,
              true,
            ).then((made) => this.libraryAi.cameFromPdf(made));
          },
          stars: () => this.settings.libraryStars,
          setStars: (stars) => {
            this.settings.libraryStars = stars;
            void this.saveSettings();
          },
          hidden: () => this.settings.libraryHidden,
          setHidden: (hidden) => {
            this.settings.libraryHidden = hidden;
            void this.saveSettings();
          },
          folderStyles: () => this.settings.libraryFolders,
          setFolderStyles: (styles) => {
            this.settings.libraryFolders = styles;
            void this.saveSettings();
          },
          exportPdf: async (file) => {
            const leaf = this.app.workspace.getLeaf("tab");
            await leaf.openFile(file);
            if (leaf.view instanceof InkView) leaf.view.exportPdf();
          },
          isInkFile: (file) => this.isInkFile(file),
          ai: this.libraryAi,
        }),
    );
    this.registerView(
      VIEW_TYPE_NOTEBOOKS,
      (leaf) =>
        new NotebooksSidebar(leaf, {
          isInkFile: (file) => this.isInkFile(file),
          openLibrary: () => void this.openLibrary(),
          newNotebook: () => this.openNewNotebookDialog(),
        }),
    );
    // Notebooks in Obsidian's left sidebar, once: picked there like Files or
    // Bookmarks, and closed for good if the user closes it.
    this.app.workspace.onLayoutReady(() => {
      if (this.app.loadLocalStorage(NOTEBOOKS_SIDEBAR_ADDED_KEY)) return;
      this.app.saveLocalStorage(NOTEBOOKS_SIDEBAR_ADDED_KEY, "1");
      if (this.app.workspace.getLeavesOfType(VIEW_TYPE_NOTEBOOKS).length > 0) return;
      void this.app.workspace.getLeftLeaf(false)?.setViewState({ type: VIEW_TYPE_NOTEBOOKS });
    });
    // FineNotes' own icons, before any button that uses them is made.
    addIcon(ICON_IMPORT_NOTEBOOK, ICON_IMPORT_NOTEBOOK_SVG);
    addIcon(ICON_LIBRARY, ICON_LIBRARY_SVG);
    addIcon(ICON_STYLUS_ONLY, ICON_STYLUS_ONLY_SVG);
    // The image menu's "Generate with AI" row: the same modal as the AI menu,
    // listed only when an image service is configured.
    this.register(
      registerImageMenuEntry({
        id: "generate-ai",
        icon: "sparkles",
        label: t("notebooks.imageMenu.generateAi"),
        order: 50,
        isAvailable: () => this.imageAiConfig() !== null,
        run: () => this.app.workspace.getActiveViewOfType(InkView)?.openGenerateImage(),
      }),
    );
    // "Scan document": straight into the camera from the tap that chose it
    // (the scan sheet opens the picker synchronously).
    this.register(
      registerImageMenuEntry({
        id: "scan",
        icon: "scan-line",
        label: t("notebooks.imageMenu.scan"),
        order: 40,
        // A scan fills its page, and a board's page is metres across (FineNotes#46).
        isAvailable: () => this.app.workspace.getActiveViewOfType(InkView)?.isBoard !== true,
        run: () => this.app.workspace.getActiveViewOfType(InkView)?.scanDocument(),
      }),
    );
    this.registerEvent(
      this.app.workspace.on("file-menu", (menu, file, source) => {
        if (source === "file-explorer-context-menu" && this.settings.showNewNotebookInContextMenu) {
          const folder = file instanceof TFolder ? file : file.parent;
          menu.addItem((item) =>
            item
              .setTitle(t("notebooks.menu.newNotebook"))
              .setIcon(ICON_NEW_NOTEBOOK)
              .setSection("action-primary")
              .onClick(() =>
                this.openNewNotebookDialog(folder && !folder.isRoot() ? folder.path : ""),
              ),
          );
          // Right below it: a notebook from another app, into the folder clicked.
          menu.addItem((item) =>
            item
              .setTitle(t("notebooks.menu.importNotebook"))
              .setIcon(ICON_IMPORT_NOTEBOOK)
              .setSection("action-primary")
              .onClick(() =>
                this.openImportNotebook(folder && !folder.isRoot() ? folder.path : ""),
              ),
          );
          // And a text note, typed rather than written.
          menu.addItem((item) =>
            item
              .setTitle(t("notebooks.note.new"))
              .setIcon(ICON_TEXT_NOTE)
              .setSection("action-primary")
              .onClick(
                () => void this.createTextNote(folder && !folder.isRoot() ? folder.path : ""),
              ),
          );
        }
        if (!(file instanceof TFile) || file.extension.toLowerCase() !== "pdf") return;
        menu.addItem((item) =>
          item
            .setTitle(t("notebooks.menu.newFromPdf"))
            .setIcon(ICON_NEW_NOTEBOOK)
            .onClick(() => void this.createNotebookFromPdf(file, true, true)),
        );
        // Beside a notebook's notes, as a tab: the notebook is picked, opened on it.
        menu.addItem((item) =>
          item
            .setTitle(t("notebooks.menu.keepBeside"))
            .setIcon("panel-top")
            .onClick(() => this.keepPdfBesideNotebook(file)),
        );
        const view = this.app.workspace.getActiveViewOfType(InkView);
        if (!view) return;
        menu.addItem((item) =>
          item
            .setTitle(t("notebooks.menu.importPdfInto"))
            .setIcon("file-text")
            .onClick(() => void view.importVaultPdf(file.path)),
        );
      }),
    );
    this.routeInkNotes();
    registerHandwriteHere(this);
    // `![[Physics.notebook#page=3]]` in any note shows that page (page-embed.ts).
    this.pageEmbeds = this.addChild(
      new PageEmbeds({
        app: this.app,
        isInkFile: (file) => file instanceof TFile && this.isInkFile(file),
        paperWidth: () => this.settings.paperWidth,
        usePressure: () => this.settings.pressureWidth,
        highlighterAlpha: () => this.settings.highlighterAlpha,
        paper: () => shownPaperTheme(this.settings, document.body.hasClass("theme-dark")),
        ...inlineEditorHost(this),
      }),
    );
    this.registerEvent(this.app.vault.on("create", foldersChanged));
    this.registerEvent(this.app.vault.on("delete", foldersChanged));
    this.registerEvent(
      this.app.vault.on("rename", (file, oldPath) => {
        foldersChanged(file);
        // A companion PDF's own staging renames are not the user's moves.
        if (!this.companionPdfs.isInternal(oldPath)) this.fileMoves.renamed(file, oldPath);
        if (this.settings.folderNotebooks)
          keepNotebookPaired(this.app, file, oldPath, (one) => this.isInkFile(one));
        void this.followPagesFolder(file, oldPath);
        followNoteFiles(this.app, file, oldPath);
        moveOutlineSeen(this.app, oldPath, file.path);
        this.libraryPathChanged(oldPath, file.path);
        this.calculatorFileMoved(oldPath, file.path);
        this.practiceNotebookMoved(oldPath, file.path);
        if (this.knownBoards().has(oldPath)) {
          this.noteBoard(oldPath, false);
          this.noteBoard(file.path, true);
        }
      }),
    );
    this.registerEvent(this.app.vault.on("delete", (file) => this.libraryPathChanged(file.path)));
    this.register(() => this.fileMoves.destroy());
    this.wordCheck.answered = (count) => {
      this.remindToRelearn(count);
      this.sharing?.itemsAdded();
    };
    void loadSharing({
      app: this.app,
      learning: () => this.learningHost(),
      version: this.manifest.version,
      grape: () => `${this.grape.id}@${this.grape.model.asset.version}`,
    }).then((sharing) => {
      this.sharing = sharing;
      sharing?.start();
      if (sharing) this.register(() => sharing.destroy());
    });
    // The reader's and the learner's workers end with the plugin.
    this.register(() => {
      this.learner.dispose();
      this.handwriting.dispose();
      this.neaten.dispose();
      this.speech.dispose();
      this.translator.dispose();
      this.ocr.dispose();
      this.models.dispose();
    });
    // Translation models already downloaded show in Settings › Models on this device.
    this.app.workspace.onLayoutReady(() => void this.translator.registerStored());
    // Whether known text can be written in the writer's hand, looked at once after startup, so
    // the first menu after a launch already offers it (write-in-hand.ts).
    this.app.workspace.onLayoutReady(() => {
      const timer = window.setTimeout(() => this.writeInHand.warm(), WARM_WRITER_MS);
      this.register(() => window.clearTimeout(timer));
    });
    const ocrStatus = new OcrStatus(this.ocr);
    this.register(() => ocrStatus.dispose());
    // A release that still bundles Grape writes it to the handwriting folder,
    // once, in the background and well after startup (grape-files.ts).
    this.app.workspace.onLayoutReady(() => {
      this.startup.mark("layout ready");
      this.startInbox();
      this.startSharedPdfPrompt();
      wireGrapeNews(this.grape, this.learningHost(), () => this.learnInWindow());
      const timer = window.setTimeout(() => {
        const began = performance.now();
        void this.grape.bridge().finally(() => {
          this.startup.timed("grape bridge", performance.now() - began);
        });
      }, GRAPE_BRIDGE_DELAY_MS);
      this.register(() => window.clearTimeout(timer));
      const check = window.setTimeout(() => void this.updates.check(), UPDATE_CHECK_DELAY_MS);
      this.register(() => window.clearTimeout(check));
      this.moveOwnFolders().catch((error: unknown) => {
        console.warn("FineNotes: could not move its folders", error);
      });
    });

    this.register(() => this.explorerNotebookButton.destroy());
    this.register(() => this.emptyTabHome.destroy());
    this.register(() => this.explorerFolderNotebooks.destroy());
    this.registerEvent(
      this.app.workspace.on("layout-change", () => this.syncExplorerNotebookButton()),
    );
    this.app.workspace.onLayoutReady(() => this.syncExplorerNotebookButton());
    // The library is the way in: notebooks are made there (its +), not from a ribbon icon of their own.
    // Obsidian keeps a ribbon icon's place (hidden, moved) by its title, so the
    // title stays English; the tooltip shows the language in use.
    this.addRibbonIcon(
      ICON_LIBRARY,
      EN["notebooks.ribbon.library"],
      () => void this.openLibrary(),
    ).setAttribute("aria-label", t("notebooks.ribbon.library"));
    this.addCommands();

    this.settingTab = new GoodObsidianSettingTab(this.app, this);
    this.addSettingTab(this.settingTab);

    // OpenRouter's sign-in page sends the browser back to
    // obsidian://goodobsidian-openrouter with a one-time code.
    this.registerObsidianProtocolHandler(OPENROUTER_CALLBACK_ACTION, (params) => {
      void this.handleOpenRouterCallback(params);
    });
    // obsidian://finenotes?do=… from the Shortcuts app (finenotes-link.ts).
    // A cold start can hand the link over before the workspace is up.
    this.registerObsidianProtocolHandler(FINENOTES_LINK_ACTION, (params) => {
      this.app.workspace.onLayoutReady(() => void this.handleFinenotesLink(params));
    });
    this.startup.mark("onload done");
  }

  /**
   * A timer due every STARTUP_TICK_MS for the first STARTUP_WATCH_MS: how late
   * each one comes is how long the main thread was held (startup-log.ts).
   */
  private watchStartup(): void {
    const end = performance.now() + STARTUP_WATCH_MS;
    let due = performance.now() + STARTUP_TICK_MS;
    let timer = 0;
    const tick = (): void => {
      // A plugin built in a test and never unloaded must not outlive its window.
      if (typeof window === "undefined") return;
      const now = performance.now();
      this.startup.late(now - due);
      if (now >= end) {
        this.startup.stop();
        return;
      }
      due = now + STARTUP_TICK_MS;
      timer = window.setTimeout(tick, STARTUP_TICK_MS);
    };
    timer = window.setTimeout(tick, STARTUP_TICK_MS);
    this.register(() => window.clearTimeout(timer));
  }

  /** The notebook library: the tab that is already open, or a new one. */
  /** FineNotes' own page in Obsidian's settings. */
  private openOwnSettings(): void {
    const setting = (
      this.app as unknown as {
        setting?: { open(): void; openTabById(id: string): void };
      }
    ).setting;
    setting?.open();
    setting?.openTabById(this.manifest.id);
  }

  /** The Notebooks view in the left sidebar, made if it was closed, and shown. */
  async showNotebooksSidebar(): Promise<void> {
    let leaf: WorkspaceLeaf | null =
      this.app.workspace.getLeavesOfType(VIEW_TYPE_NOTEBOOKS)[0] ?? null;
    if (!leaf) {
      leaf = this.app.workspace.getLeftLeaf(false);
      await leaf?.setViewState({ type: VIEW_TYPE_NOTEBOOKS, active: true });
    }
    if (leaf) await this.app.workspace.revealLeaf(leaf);
  }

  async openLibrary(into?: WorkspaceLeaf): Promise<void> {
    const open = this.app.workspace.getLeavesOfType(VIEW_TYPE_LIBRARY)[0];
    const leaf = open ?? into ?? newHomeLeaf(this.app.workspace);
    if (!open) await leaf.setViewState({ type: VIEW_TYPE_LIBRARY, active: true });
    // Pinned, the first tab: a link or a notebook never replaces it.
    leaf.setPinned(true);
    await this.app.workspace.revealLeaf(leaf);
  }

  // --- Commands ---------------------------------------------------------------

  /**
   * The command palette's entries. Ids are what users' hotkeys are bound to,
   * so an id never changes once shipped, even where its name has.
   */
  private addCommands(): void {
    // The id predates the dialog; kept so existing hotkeys still work.
    this.addCommand({
      id: "create-handwriting-note",
      name: t("notebooks.command.newNotebookOrPage"),
      callback: () => this.openNewNotebookDialog(),
    });

    this.addCommand({
      id: "create-text-note",
      name: t("notebooks.note.command.new"),
      callback: () => void this.createTextNote(),
    });

    this.addCommand({
      id: "create-notebook-with-last-settings",
      name: t("notebooks.command.createWithLastSettings"),
      callback: () => void this.createNotebookWithLastSettings(),
    });

    this.addCommand({
      id: "insert-new-notebook",
      name: t("notebooks.command.insertNewNotebook"),
      editorCheckCallback: (checking, editor, ctx) => {
        const note = ctx.file;
        // Not inside a notebook's own Markdown, nor anywhere without a file to link from.
        if (!note || this.isInkFile(note)) return false;
        if (!checking) void this.insertNewNotebook(editor, note);
        return true;
      },
    });

    this.addCommand({
      id: "flashcards",
      name: t("flashcards.title"),
      callback: () => this.flashcards.open(null),
    });
    this.addCommand({
      id: "open-library",
      name: t("notebooks.command.openLibrary"),
      callback: () => void this.openLibrary(),
    });

    this.addCommand({
      id: "show-notebooks-sidebar",
      name: t("notebooks.command.showSidebar"),
      callback: () => void this.showNotebooksSidebar(),
    });

    this.addCommand({
      id: "show-tips",
      name: t("notebooks.command.tips"),
      callback: () => this.openTips(),
    });

    this.addCommand({
      id: "report-bug",
      name: t("notebooks.command.reportBug"),
      callback: () => this.openReport(),
    });

    this.addCommand({
      id: "show-whats-new",
      name: t("notebooks.command.whatsNew"),
      callback: () => this.showNewsAgain(),
    });
    this.addCommand({
      id: "next-look-style",
      name: t("notebooks.command.nextLookStyle"),
      callback: () =>
        void this.setLook(nextLook(LOOK_STYLES, lookStyleOf(this.settings.lookStyle)), undefined),
    });
    this.addCommand({
      id: "next-look-palette",
      name: t("notebooks.command.nextLookPalette"),
      callback: () =>
        void this.setLook(undefined, nextLook(LOOK_PALETTES, this.settings.lookPalette)),
    });

    this.addCommand({
      id: "toggle-simple-look",
      name: t("notebooks.command.simpleLook"),
      callback: () => this.setSimpleLook(!this.settings.simpleLook),
    });

    this.addCommand({
      id: "show-welcome",
      name: t("notebooks.command.showWelcome"),
      callback: () => this.showWelcome(),
    });

    this.addCommand({
      id: "create-notebook-from-pdf",
      name: t("notebooks.command.newFromPdf"),
      callback: () =>
        new VaultPdfSuggestModal(
          this.app,
          (file) => void this.createNotebookFromPdf(file, true, true),
        ).open(),
    });

    this.notebookCommand(
      "convert-to-notebook",
      t("notebooks.command.convertToNotebook"),
      (view) => view.convertToNotebook(),
      (view) => view.isSinglePage && !view.isBoard,
    );
    // An endless board (FineNotes#46) has no pages to add, scan or import
    // onto, link to or save as a template, and never a PDF's text.
    const pages = (view: InkView): boolean => !view.isBoard;
    this.notebookCommand(
      "scan-document",
      t("notebooks.command.scanDocument"),
      (view) => view.scanDocument(),
      pages,
    );
    this.notebookCommand(
      "import-pdf",
      t("notebooks.command.importPdf"),
      (view) => view.importPdf(),
      pages,
    );
    this.notebookCommand(
      "import-vault-pdf",
      t("notebooks.command.importVaultPdf"),
      (view) => view.importPdf(true),
      pages,
    );
    this.notebookCommand("search-notebook", t("notebooks.command.searchNotebook"), (view) =>
      view.openSearch(),
    );
    // The way in besides the More tools menu, whatever the bar shows.
    this.notebookCommand("customize-toolbar", t("toolbar.customize.title"), (view) =>
      view.customizeToolbar(),
    );
    this.notebookCommand(
      "copy-page-link",
      t("notebooks.command.copyPageLink"),
      (view) => view.copyPageLink(),
      pages,
    );
    this.notebookCommand(
      "copy-highlighted-text",
      t("notebooks.command.copyHighlighted"),
      (view) => view.copyHighlightedText(),
      pages,
    );
    // No default hotkey: desktop users give it one (FineNotes#42).
    this.notebookCommand(
      "turn-selection-into-text",
      t("notebooks.command.selectionToText"),
      (view) => view.turnSelectionIntoText(),
      (view) => view.hasInkSelected,
    );
    this.notebookCommand("export-pdf", t("notebooks.command.exportPdf"), (view) =>
      view.exportPdf(),
    );
    this.notebookCommand(
      "save-as-template",
      t("notebooks.command.saveAsTemplate"),
      (view) => view.saveAsTemplate(),
      pages,
    );
    this.notebookCommand(
      "save-page-as-template",
      t("notebooks.command.savePageAsTemplate"),
      (view) => {
        const shown = view.currentPageInk();
        if (shown) void view.savePageAsTemplate(shown.number - 1);
      },
      pages,
    );
    this.addCommand({
      id: "new-from-template",
      name: t("notebooks.command.newFromTemplate"),
      callback: () =>
        new TemplateFileSuggestModal(this.app, (file) =>
          this.openImportNotebook(undefined, [
            { name: file.name, read: () => this.app.vault.readBinary(file) },
          ]),
        ).open(),
    });
    this.addCommand({
      id: "template-gallery",
      name: t("notebooks.command.templateGallery"),
      callback: () => void this.openTemplateGallery(),
    });
    this.addCommand({
      id: "share-template",
      name: t("notebooks.command.shareTemplate"),
      callback: () => void this.openShareTemplate(),
    });

    this.addCommand({
      id: "toggle-canvas-markdown-view",
      name: t("notebooks.command.switchView"),
      checkCallback: (checking) => {
        const leaf = this.switchableLeaf();
        if (leaf && !checking) void this.switchView(leaf);
        return leaf !== null;
      },
    });

    this.notebookCommand("toggle-text-layer", t("notebooks.command.toggleTextLayer"), (view) =>
      view.toggleTextPanel(),
    );
    // A copy in one file, for a device that cannot update yet (#274).
    this.notebookCommand("export-one-file", t("notebooks.command.exportOneFile"), (view) =>
      view.exportOneFile(),
    );
    this.notebookCommand("transcribe-page", t("notebooks.command.transcribePage"), (view) =>
      view.transcribePageNow(),
    );
    this.notebookCommand("recognize-handwriting", t("notebooks.command.transcribe"), (view) =>
      this.runRecognition(view),
    );
    this.addCommand({
      id: "write-handwriting-practice",
      name: t("notebooks.command.practiceSet"),
      callback: () => void writePracticePage(this.learningHost()),
    });
    this.addCommand({
      id: "write-symbol-practice",
      name: t("notebooks.command.symbolPractice"),
      callback: () => void writeSymbolPractice(this.learningHost()),
    });
    this.addCommand({
      id: "learn-handwriting",
      name: t("notebooks.command.learnHandwriting"),
      callback: () => void this.learner.start(),
    });
    this.notebookCommand(
      "show-keyboard-shortcuts",
      t("notebooks.command.keyboardShortcuts"),
      (view) => view.toggleShortcuts(),
    );
    this.notebookCommand(
      "read-handwriting-on-device",
      t("notebooks.command.readOnDevice"),
      (view) => this.readOnDevice(view),
      () => this.settings.handwritingOnDevice !== false,
    );
    this.notebookCommand(
      "reread-scanned-pages",
      t("notebooks.command.rereadScannedPages"),
      (view) => view.rereadScannedPages(),
    );
    this.notebookCommand(
      "fit-reset-view",
      t("notebooks.command.fitReset"),
      (view) => view.resetView(),
      pages,
    );
    // The same on a board (FineNotes#46), which has no page or top to go to.
    this.notebookCommand(
      "fit-board-drawing",
      t("notebooks.command.fitBoardDrawing"),
      (view) => view.resetView(),
      (view) => view.isBoard,
    );
    // A board file's boards (discussion #160), in place of the page commands.
    this.notebookCommand(
      "add-board",
      t("notebooks.command.addBoard"),
      (view) => view.addBoard(),
      (view) => view.isBoard,
    );
    this.notebookCommand(
      "go-to-board",
      t("notebooks.command.goToBoard"),
      (view) => view.goToBoard(),
      (view) => view.isBoard && view.document.pages.length > 1,
    );
    this.notebookCommand("zoom-in", t("notebooks.command.zoomIn"), (view) => view.zoomIn());
    this.notebookCommand("zoom-out", t("notebooks.command.zoomOut"), (view) => view.zoomOut());

    this.addCommand({
      id: "toggle-only-stylus-mode",
      name: t("notebooks.command.stylusOnly"),
      callback: () => void this.setOnlyStylusMode(!this.stylusOnly),
    });

    this.addCommand({
      id: "toggle-input-debug-overlay",
      name: t("notebooks.command.debugOverlay"),
      callback: () => void this.setDebugHud(!this.settings.debugHud, true),
    });

    this.addCommand(this.eink.cleanCommand(t("notebooks.command.cleanEink")));

    this.addCommand({
      id: "copy-shape-diagnostics",
      name: t("notebooks.command.shapeDiagnostics"),
      callback: () => void this.copyShapeDiagnostics(),
    });

    this.addCommand({
      id: "view-changelog",
      name: t("notebooks.command.changelog"),
      callback: () => this.showChangelog(releasedChangelog(changelogMd)),
    });
    this.notebookCommand("copy-sync-diagnostics", "Copy sync diagnostics", (v) =>
      v.copySyncDiagnostics(),
    );
    this.notebookCommand("recover-local-backup", "Recover notebook from local backup", (v) =>
      v.openLocalRecovery(),
    );
  }

  /**
   * A command that is only offered while a notebook is the active view, and
   * acts on that view. `available` narrows it further (a single page, say).
   */
  private notebookCommand(
    id: string,
    name: string,
    act: (view: InkView) => unknown,
    available: (view: InkView) => boolean = () => true,
  ): void {
    this.addCommand({
      id,
      name,
      checkCallback: (checking) => {
        const view = this.app.workspace.getActiveViewOfType(InkView);
        if (!view || !available(view)) return false;
        if (!checking) void act(view);
        return true;
      },
    });
  }

  private showChangelog(markdown: string): void {
    new WhatsNewModal(this.app, markdown, this).open();
  }

  // --- Settings ---------------------------------------------------------------

  /** `raw`: settings already read and checked (a sync's, #353); else read now. */
  async loadSettings(raw?: Record<string, unknown>): Promise<void> {
    const own = (raw ?? (await this.loadData())) as Partial<GoodObsidianSettings> | null;
    const saved = own ?? (await this.settingsFromPreviousId());
    this.firstInstall = saved === null;
    this.settings = Object.assign({}, DEFAULT_SETTINGS, saved);
    setPagesRoot(this.settings.pagesFolder);
    this.settings.twoFingerTap = fingerTapActionOf(this.settings.twoFingerTap, "none");
    this.settings.twoFingerDoubleTap = storedDoubleTap({ ...saved });
    this.settings.oneFingerDoubleTap = oneFingerTapActionOf(this.settings.oneFingerDoubleTap);
    loadSnapSettings(this.settings, saved ?? {});
    this.settings.laserDefaultColor = laserDefaultColorOf(this.settings.laserDefaultColor);
    Object.assign(this.settings, cleanHandwriteSettings(this.settings));
    this.settings.laserSustain = laserSustainOf(this.settings.laserSustain);
    // A record of its own: the key store mutates it, and the default's must
    // stay empty.
    const keys = saved?.apiKeys;
    this.settings.apiKeys = typeof keys === "object" && keys !== null ? { ...keys } : {};
    // A saved provider this build does not have (on-device recognition,
    // "trocr-local", was removed in 2026-09) lands on Manual, so the settings
    // dropdown never shows a blank choice. The removed provider's own two
    // settings are dropped, so they are not written back.
    if (!isSpeechService(this.settings.speechService)) this.settings.speechService = "device";
    if (!this.providers.has(this.settings.recognitionProviderId)) {
      this.settings.recognitionProviderId = MANUAL_PROVIDER_ID;
    }
    const loaded = this.settings as unknown as Record<string, unknown>;
    delete loaded.experimentalTrocr;
    // The laser's dot frequency is gone: the trail is one smooth line now.
    delete loaded.laserDotFrequency;
    // "Pressure sensitivity", on by default until 2026-09-30: pressure is
    // now the advanced `pressureWidth`, off by default, and the old choice is
    // not carried over.
    delete loaded.pressureEnabled;
    delete loaded.trocrModel;
    // The folded sections before the compact settings (2026-10-21): now the
    // open ones are kept, and every section starts folded.
    delete loaded.foldedSettingsSections;
    // "Ask AI starts on the open page" is gone (2026-11-17): a chat starts
    // with no page picked, and Ask's own reach button took its row's place.
    delete loaded.askAttachPage;
    // Smart folders were tried on a local build and taken out (2026-11-22).
    delete loaded.smartFolders;
    // A list of its own, read as pens: the default's must stay as it is.
    // Each with an id, for a button of its own on the bar (FineNotes#211).
    this.settings.savedPens = withPenIds(savedPensOf(this.settings.savedPens));
    // The whole bar's layout (discussion #43) replaced the tools' three
    // lists: a vault that has only those is read as the bar it showed.
    const toolbar =
      saved !== null && "toolbarLayout" in saved
        ? normalizeLayout(this.settings.toolbarLayout)
        : migrateLayout(loaded.toolbarItems, loaded.toolbarOff, loaded.toolbarHome);
    // The Home button (2.8) joins a bar customized before it: once, at the
    // front of the start; a person who moves it away is not asked again.
    if (saved !== null && !("toolbarHomeAdded" in saved) && placeOf(toolbar, "home") === "menu") {
      toolbar.start.unshift("home");
    }
    this.settings.toolbarHomeAdded = true;
    this.settings.toolbarLayout = toolbar;
    this.settings.toolbarPreset = parseBarPreset(this.settings.toolbarPreset);
    this.settings.toolbarEssentials = normalizeLayout(
      saved !== null && "toolbarEssentials" in saved
        ? this.settings.toolbarEssentials
        : essentialsLayout(),
    );
    delete loaded.toolbarItems;
    delete loaded.toolbarOff;
    delete loaded.toolbarHome;
    this.settings.libraryStars = starsOf(this.settings.libraryStars);
    this.settings.libraryHidden = starsOf(this.settings.libraryHidden);
    this.settings.simpleLookShow = simplePartsOf(this.settings.simpleLookShow);
    this.settings.libraryFolders = folderStylesOf(this.settings.libraryFolders);
    // Stylus only shown nowhere cannot be on: nothing would show it or turn it off.
    if (isItemOff(this.toolbarLayoutNow(), "stylus")) this.settings.onlyStylusMode = false;
    // A Zoom box line step outside the slider's range is a hand-edited file,
    // not a value to honour; a negative step overlaps the next line.
    const lineStep = Number(this.settings.zoomBoxLineStep);
    this.settings.zoomBoxLineStep = Number.isFinite(lineStep)
      ? Math.max(-50, Math.min(100, lineStep))
      : 0;
    this.settings.openRouterSkipCompressed = this.settings.openRouterSkipCompressed === true;
    this.settings.llmModels = modelMemoryOf(this.settings.llmModels);
    this.settings.llmTranscribeModels = modelMemoryOf(this.settings.llmTranscribeModels);
    this.settings.llmFallbackModels = modelMemoryOf(this.settings.llmFallbackModels);
    this.settings.llmTranscribeModel = modelIdOf(this.settings.llmTranscribeModel);
    this.settings.llmFallbackModel = modelIdOf(this.settings.llmFallbackModel);
    this.settings.transcribeVendor = TRANSCRIBE_VENDOR_CHOICES.includes(
      this.settings.transcribeVendor,
    )
      ? this.settings.transcribeVendor
      : "same";
    this.settings.zoomBoxAutoAdvance = this.settings.zoomBoxAutoAdvance === true;
    this.settings.magnifierZoomBox = this.settings.magnifierZoomBox === true;
    // "Crosshair cursor" was a toggle until FineNotes#27: on is now the ink dot.
    this.settings.penCursor = penCursorStyleOf(this.settings.penCursor);
    // Settings found under the old id are written to this id's folder at
    // once, so the carry-over happens exactly one time.
    if (own === null && saved !== null) await this.saveSettings();
  }

  /**
   * After every `RELEARN_AFTER` corrected words, a notice offers to learn
   * the handwriting again (or for the first time, from corrections alone).
   */
  private remindToRelearn(count: number): void {
    if (this.learner.progress) return;
    const record = learnedRecord(this.settings, this.grape.id);
    const fresh = relearnDue(
      newCorrections(this.wordCheck.answeredAt, record),
      count,
      this.settings.relearnRemindedAt,
    );
    if (fresh === 0) return;
    this.settings.relearnRemindedAt = count;
    void this.saveSettings();
    // In the learn window, not in the background: the result, and the
    // invite to share under a result that helped, show there.
    showRelearnNotice(fresh, record !== undefined, () => this.learnInWindow());
  }

  /**
   * FineNotes' own folders, moved to where 2.6 keeps them
   * (model/vault-folders.ts): templates and stickers into FineNotes assets,
   * with the last template the New notebook dialog remembers; the corrected
   * words out of the plugin's folder (word-check.ts does that part). Run on
   * every start: each step does nothing once done, and catches an old folder
   * that sync brings back from a device on an older FineNotes.
   */
  private async moveOwnFolders(): Promise<void> {
    let changed = false;
    for (const move of folderMoves(this.settings)) {
      const old = this.app.vault.getFolderByPath(move.from);
      try {
        if (old) await this.mergeFolder(old, move.to);
      } catch (error) {
        console.warn(`FineNotes: could not move ${move.from} to ${move.to}`, error);
        continue;
      }
      const remembered = parseNotebookTemplate(this.settings.lastNotebookTemplate);
      const path = remembered && movedPath(remembered.path, move.from, move.to);
      if (move.key === "templateFolder" && remembered && path) {
        this.settings.lastNotebookTemplate = { path, page: remembered.page };
        changed = true;
      }
      if (this.settings[move.key] !== move.to) {
        this.settings[move.key] = move.to;
        changed = true;
      }
    }
    if (changed) await this.saveSettings();
    if (await this.app.vault.adapter.exists(normalizePath(legacyCorrectionsFile(this.pluginDir)))) {
      await this.wordCheck.reload();
    }
  }

  /**
   * Folder `from` moved to `to`; when `to` is there already, its contents
   * moved into it one by one. A file whose name is taken on both sides
   * stays where it was, and so does the old folder then.
   */
  private async mergeFolder(from: TFolder, to: string): Promise<void> {
    const { vault, fileManager } = this.app;
    const there = vault.getAbstractFileByPath(to);
    if (!there) {
      const parent = to.includes("/") ? to.slice(0, to.lastIndexOf("/")) : "";
      if (parent && !vault.getFolderByPath(parent)) await vault.createFolder(parent);
      await fileManager.renameFile(from, to);
      return;
    }
    if (!(there instanceof TFolder)) return;
    for (const child of [...from.children]) {
      const target = `${to}/${child.name}`;
      const taken = vault.getAbstractFileByPath(target);
      if (!taken) await fileManager.renameFile(child, target);
      else if (child instanceof TFolder && taken instanceof TFolder) {
        await this.mergeFolder(child, target);
      }
    }
    if (from.children.length === 0) await fileManager.trashFile(from);
  }

  /**
   * Obsidian keeps a plugin's settings in `plugins/<id>/data.json`, so a
   * plugin that changes its id starts from nothing. The first load under a
   * new id reads the folder of the id it was published under before. The
   * old folder is left alone: it belongs to whatever is installed there.
   */
  private async settingsFromPreviousId(): Promise<Partial<GoodObsidianSettings> | null> {
    if (this.manifest.id === PREVIOUS_PLUGIN_ID) return null;
    const { vault } = this.app;
    const path = `${vault.configDir}/plugins/${PREVIOUS_PLUGIN_ID}/data.json`;
    try {
      if (!(await vault.adapter.exists(path))) return null;
      const parsed: unknown = JSON.parse(await vault.adapter.read(path));
      return typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)
        ? parsed
        : null;
    } catch {
      // Unreadable or not JSON: start from the defaults, as a new install does.
      return null;
    }
  }

  /**
   * A model's files are about to be removed or replaced (Settings › Models on this device):
   * whatever holds it in memory lets go, and loads it again when next needed.
   */
  modelReleased(id: string): void {
    // A removed language pack leaves the worker too: the next read starts one without it.
    if (id === "grape" || id === "grape-2" || id === "grape-3" || this.languagePacks.released(id)) {
      this.handwriting.dispose();
    }
    if (id.startsWith("whisper-")) this.speech.release();
    if (OCR_TIERS.some((t) => t.asset.id === id)) this.ocr.releaseModel();
  }

  /** "Remove other OCR models": every OCR model but the chosen one, and the old version's folder. */
  async removeOtherOcrModels(): Promise<void> {
    const active = effectiveOcrTier(this.settings.ocrModel, Platform.isMobile).asset.id;
    const adapter = this.app.vault.adapter;
    const path = (folder: string): string => normalizePath(`${this.pluginDir}/${folder}`);
    const result = await removeOtherOcrModels(active, {
      store: (id) => this.models.get(id),
      folderExists: (folder) => adapter.exists(path(folder)),
      removeFolder: (folder) => adapter.rmdir(path(folder), true),
    });
    new Notice(cleanupText(result));
  }

  /** Whether the reader for scanned PDF pages is on this device (the AI menu shows a download mark if not). */
  ocrReaderReady(): boolean {
    const tier = effectiveOcrTier(this.settings.ocrModel, Platform.isMobile);
    return this.models.get(tier.asset.id)?.state.kind === "ready";
  }

  /** The AI menu's switch for reading scanned PDF pages. Pages read before stay read. */
  async setScanning(on: boolean): Promise<void> {
    this.settings.ocrScannedPdfs = on;
    await this.saveSettings();
    this.ocr.settingsChanged();
  }

  private ocrOfferOpen = false;
  private ocrOfferDeclined = false;

  /**
   * Ask which reader to download (ocr-offer.ts). Offered by the service when
   * a page with no text first needs it ("auto": once per session, and Not now
   * turns reading off until the AI menu turns it on) or from the AI menu
   * ("ask": always).
   */
  offerOcrReader(ask: boolean): void {
    if (this.ocrOfferOpen || (!ask && this.ocrOfferDeclined)) return;
    const mobile = Platform.isMobile;
    const chosen = effectiveOcrTier(this.settings.ocrModel, mobile);
    const store = this.models.get(chosen.asset.id);
    if (store && (store.state.kind === "ready" || isBusy(store.state))) return;
    this.ocrOfferOpen = true;
    new OcrOfferModal(this.app, ocrTiersFor(mobile), chosen.id, {
      download: (id) => {
        this.ocrOfferOpen = false;
        const tier = effectiveOcrTier(id, mobile);
        this.settings.ocrModel = tier.id;
        this.settings.ocrScannedPdfs = true;
        void this.saveSettings();
        const target = this.models.get(tier.asset.id);
        // The card shows the progress; the service reads the pages once it is ready.
        this.models.offer(tier.asset.id, "ask");
        void target?.download();
        this.ocr.modelChanged();
      },
      notNow: () => {
        this.ocrOfferOpen = false;
        this.ocrOfferDeclined = true;
        if (ask) return;
        this.settings.ocrScannedPdfs = false;
        void this.saveSettings();
        this.ocr.settingsChanged();
      },
    }).open();
  }

  /** Switch corrections (underlined misreads) on or off, and show it in every open notebook. */
  async setWordChecking(on: boolean): Promise<void> {
    this.settings.checkHandwrittenWords = on;
    await this.saveSettings();
    for (const view of this.openNotebooks()) view.wordCheckingChanged();
  }

  /**
   * Read handwriting on this device with nothing, Grape, or the model
   * learned from the user's (the AI menu's "Read with", the settings' "Read
   * handwriting with"). Grape is offered for download if it is needed now.
   */
  async setHandwritingReader(choice: string): Promise<void> {
    storeHandwritingReader(this.settings, choice);
    await this.saveSettings();
    if (choice !== "off") {
      await this.grape.model.check();
      this.grape.offer("ask");
    }
  }

  /** The Learn your handwriting window: the AI menu's row, the settings, a practice sheet's button. */
  openLearnWindow(): void {
    openLearnWindowOnce(this.app, this);
  }

  /** Open the learn window and start learning in it. */
  learnInWindow(): void {
    this.openLearnWindow();
    void this.learner.start();
  }

  /** Keep the calculator's switches and history (model/calculator-store.ts). */
  saveCalculator(data: CalculatorData): void {
    this.settings.calculator = data;
    void this.saveSettings();
  }

  /**
   * The practice notebook from before practice files is found by the path
   * the settings keep: that path follows the notebook when it moves.
   */
  private practiceNotebookMoved(from: string, to: string): void {
    if (this.settings.practiceNotebookPath !== from) return;
    this.settings.practiceNotebookPath = to;
    void this.saveSettings();
  }

  /** A notebook's calculator history follows it when it is renamed or moved. */
  private calculatorFileMoved(from: string, to: string): void {
    const moved = renameCalculatorHistory(parseCalculatorData(this.settings.calculator), from, to);
    if (moved) this.saveCalculator(moved);
  }

  /** Wear the body classes the simple look asks for now (none when it is off). */
  applySimpleLook(): void {
    if (typeof document === "undefined") return;
    const body = document.body;
    body.classList.remove(...allSimpleClasses());
    body.classList.add(...simpleClasses(this.settings.simpleLook, this.settings.simpleLookShow));
  }

  private lookWorn: string[] = [];

  private wearLook(classes: string[]): void {
    if (typeof document === "undefined") return;
    document.body.classList.remove(...this.lookWorn);
    document.body.classList.add(...classes);
    this.lookWorn = classes;
  }

  /** Wear the chrome's style and palette (`model/look.ts`). */
  applyLook(): void {
    this.wearLook(lookClasses(this.settings.lookStyle, this.settings.lookPalette));
  }

  /** Wear and keep a style or colours; `announce` names the look in a notice (the commands). */
  async setLook(
    style: string | undefined,
    palette: string | undefined,
    announce = true,
  ): Promise<void> {
    if (style !== undefined) this.settings.lookStyle = style;
    if (palette !== undefined) this.settings.lookPalette = palette;
    this.applyLook();
    if (announce)
      new Notice(
        t("settings.look.notice", {
          style: lookStyleNames()[lookStyleOf(this.settings.lookStyle)],
          palette: lookPaletteNames()[lookPaletteOf(this.settings.lookPalette)],
        }),
        1500,
      );
    await this.saveSettings();
  }

  setSimpleLook(on: boolean): void {
    // A sidebar the look shows starts closed, behind its button.
    if (on && !this.settings.simpleLook) this.collapseSidebars(this.settings.simpleLookShow);
    this.settings.simpleLook = on;
    this.settings.simpleLookHinted = true;
    void this.saveSettings();
  }

  /** Show these parts of Obsidian in the simple look; a sidebar brought back starts closed. */
  setSimpleParts(parts: SimplePart[]): void {
    const was = this.settings.simpleLookShow;
    const next = simplePartsOf(parts);
    if (this.settings.simpleLook) this.collapseSidebars(next.filter((p) => !was.includes(p)));
    this.settings.simpleLookShow = next;
    void this.saveSettings();
  }

  private collapseSidebars(parts: readonly SimplePart[]): void {
    if (parts.includes("leftSidebar")) this.app.workspace.leftSplit?.collapse();
    if (parts.includes("rightSidebar")) this.app.workspace.rightSplit?.collapse();
  }

  async saveSettings(): Promise<void> {
    this.applySimpleLook();
    setPagesRoot(this.settings.pagesFolder);
    await this.saveData(this.settings);
    this.syncExplorerNotebookButton();
  }

  /**
   * A sync replaced the settings file (#353): read it again, so the next save
   * here does not write this device's old copy over the other's. A pen change
   * here still waiting to be saved stays over it; a half-written file is
   * skipped. The settings object stays the same one (`refillSettings`).
   */
  override async onExternalSettingsChange(): Promise<void> {
    const kept = this.settings;
    const local = this.lastPenTimer ? penSaveKeysOf(kept) : {};
    try {
      const raw: unknown = await this.loadData();
      if (!usableSettings(raw)) return;
      await this.loadSettings(raw);
    } catch {
      return; // Mid-write: the sync's next change reads it again.
    }
    this.settings = refillSettings(kept, this.settings, local);
    this.applySimpleLook();
    this.syncFullScreen(); // "Hide the status bar" may have changed.
    for (const view of this.openNotebooks()) view.takeSyncedPens();
    syncInlineEditors();
  }

  /**
   * The reading guard, on this device's own storage, and what it found: if
   * the last run ended while a page was read, that page is skipped from now
   * on and automatic reading waits for the next start.
   */
  private setUpReadingGuard(): void {
    const key = "finenotes:device-reading";
    this.readingGuard = new ReadingGuard(
      {
        load: () => {
          const raw: unknown = this.app.loadLocalStorage(key);
          return raw;
        },
        save: (value) => this.app.saveLocalStorage(key, value),
      },
      this.manifest.version,
    );
    const crash = this.readingGuard.crash;
    if (crash) {
      const name = crash.path.split("/").pop() ?? crash.path;
      new Notice(t("notebooks.notice.readingCrash", { page: crash.page, name }), 20_000);
    }
    this.setUpOcrGuard();
  }

  /**
   * The OCR's own crash marks, beside the handwriting reader's: a PDF whose
   * reading took Obsidian down on this device is not read here again
   * (ocr-service.ts). Lifted while the app is in the background, which
   * iPadOS may end at any time through no fault of the PDF.
   */
  private setUpOcrGuard(): void {
    const key = "finenotes:device-ocr";
    const guard = new ReadingGuard(
      {
        load: () => {
          const raw: unknown = this.app.loadLocalStorage(key);
          return raw;
        },
        save: (value) => this.app.saveLocalStorage(key, value),
      },
      this.manifest.version,
    );
    this.ocrGuard = guard;
    if (typeof document !== "undefined") {
      this.registerDomEvent(document, "visibilitychange", () =>
        guard.setHidden(document.visibilityState === "hidden"),
      );
    }
    const crash = guard.crash;
    if (!crash) return;
    const name = crash.path.split("/").pop() ?? crash.path;
    new Notice(t("notebooks.notice.ocrCrash", { page: crash.page, name }), 20_000);
  }

  /**
   * Set typed equations in print quality: MathJax, run in a worker from a
   * file the user downloads (canvas/mathjax-asset), never part of main.js.
   * Its download is offered when an equation is typed, never fetched by
   * itself. Until then, and for any formula it cannot read, the built-in
   * layout sets it; formulas are drawn again as answers arrive.
   */
  private installTypesetter(): void {
    const store = this.models.register(MATHJAX_RUNTIME);
    const client = new MathJaxClient(store);
    this.register(() => client.dispose());
    this.register(onTypesettingWanted(() => this.models.offer(MATHJAX_RUNTIME.id, "auto")));
    // Answers come in a burst for a page of formulas: one redraw for the burst.
    let redraw = 0;
    const arrived = (): void => {
      redraw ||= window.setTimeout(() => {
        redraw = 0;
        equationsChanged();
      }, 60);
    };
    const install = (): void =>
      setEquationTypesetter(asyncTypesetter((tex, size) => client.typeset(tex, size), arrived));
    install();
    // Once the file is here, the formulas declined meanwhile are set again.
    let ready = store.state.kind === "ready";
    this.register(
      store.subscribe(() => {
        if (!ready && store.state.kind === "ready") install();
        ready = store.state.kind === "ready";
      }),
    );
  }

  // --- API keys and AI configuration -----------------------------------------

  /**
   * Pick the key store and move keys out of plain-text settings into it.
   * Obsidian's keychain (`app.secretStorage`, 1.11.4) is always there on the
   * versions this plugin supports; the check by shape only keeps a build
   * without it (the UI gallery's stand-in, say) on the plain-text store.
   */
  private async setUpKeyStore(): Promise<void> {
    const storage = this.app.secretStorage as SecretStorageLike | undefined;
    this.keys =
      storage && typeof storage.getSecret === "function" && typeof storage.setSecret === "function"
        ? new SecretKeyStore(storage)
        : new SettingsKeyStore(this.settings.apiKeys, () => void this.saveSettings());
    // Each plaintext copy is blanked only after its key reads back from the
    // store (key-store.ts `migrateKeys`).
    const moved = migrateKeys(this.settings, this.keys);
    if (moved === 0) return;
    await this.saveSettings();
    if (this.keys.secure) {
      new Notice(tn("notebooks.notice.keysMoved", moved), 12000);
    }
  }

  /**
   * The key for one vendor slot, or "". A pre-0.5 key whose vendor could not
   * be told from its prefix stays in `llmApiKey` (see `planKeyMigration`) and
   * keeps working exactly as it did: for the selected cloud vendor only.
   */
  apiKeyFor(slot: KeySlot): string {
    const stored = this.keys.get(slot);
    if (stored) return stored;
    if (slot === this.settings.llmVendor && !VENDORS[slot].userEndpoint) {
      return this.settings.llmApiKey.trim();
    }
    return "";
  }

  /** Store a key; false (with a notice) when it did not read back. */
  storeApiKey(slot: KeySlot, key: string): boolean {
    const ok = this.keys.set(slot, key);
    if (ok && slot === this.settings.llmVendor && this.settings.llmApiKey) {
      // The slot now has a key of its own; drop the unassigned legacy one.
      this.settings.llmApiKey = "";
      void this.saveSettings();
    }
    if (!ok) new Notice(t("notebooks.notice.keyNotStored"));
    return ok;
  }

  /**
   * Change the AI service and keep what the one left was set up with: its
   * key stays in its own slot, and its model comes back when it is chosen
   * again. A key from before 0.5 means "the service chosen", so it is
   * pinned to the service being left before the choice moves.
   */
  async switchLlmVendor(next: LlmVendor): Promise<void> {
    const from = this.settings.llmVendor;
    const legacy = this.settings.llmApiKey.trim();
    if (legacy && from !== next && !VENDORS[from].userEndpoint) {
      // Kept in `from`'s own slot (unless one is there already), it no
      // longer means "whichever service is chosen", so it must not follow.
      if (this.keys.get(from) || this.storeApiKey(from, legacy)) this.settings.llmApiKey = "";
    }
    switchLlmVendor(this.settings, next);
    await this.saveSettings();
  }

  /** Forget a key. */
  removeApiKey(slot: KeySlot): void {
    if (slot === this.settings.llmVendor && this.settings.llmApiKey) {
      this.settings.llmApiKey = "";
      void this.saveSettings();
    }
    if (!this.keys.remove(slot)) {
      new Notice(t("notebooks.notice.keyNotRemoved"));
    }
  }

  /** The text/vision vendor: questions, and transcription with {@link transcriptionAiConfig}. */
  textAiConfig(): AiVendorConfig {
    const vendor = this.settings.llmVendor;
    return {
      vendor,
      model: this.settings.llmModel,
      apiKey: this.apiKeyFor(vendor),
      baseUrl: this.settings.llmBaseUrl,
      skipCompressed: this.settings.openRouterSkipCompressed,
      fallbackModel: this.settings.llmFallbackModel,
    };
  }

  /** Who transcribes pages: the AI service, or the one chosen for transcription (FineNotes#265). */
  transcriptionVendor(): LlmVendor {
    return resolveTranscribeVendor(this.settings.transcribeVendor, this.settings.llmVendor);
  }

  /**
   * {@link textAiConfig} for page transcription: its own model when one is
   * set, and its own service and key when one is chosen. The fallback model
   * is the AI service's, so it only goes with that service.
   */
  transcriptionAiConfig(): AiVendorConfig {
    const config = this.textAiConfig();
    const vendor = this.transcriptionVendor();
    if (vendor === config.vendor) {
      return {
        ...config,
        model: transcriptionModel(config.model, this.settings.llmTranscribeModel),
      };
    }
    return {
      ...config,
      vendor,
      model: this.settings.llmTranscribeModel,
      apiKey: this.apiKeyFor(vendor),
      fallbackModel: "",
    };
  }

  /** Change who transcribes pages, keeping each service's transcription model. */
  async switchTranscribeVendor(next: TranscribeVendorChoice): Promise<void> {
    switchTranscribeVendor(this.settings, next);
    await this.saveSettings();
  }

  /** In memory only: pages written on in a notebook closed before they were transcribed, by path. */
  private waitingPages = new Map<string, string[]>();

  /** Keep a closing notebook's pages that were waiting for automatic transcription. */
  keepWaitingPages(path: string, pageIds: readonly string[]): void {
    if (pageIds.length > 0) this.waitingPages.set(path, [...pageIds]);
    else this.waitingPages.delete(path);
  }

  /** Take back the pages a notebook left waiting when it was closed (once). */
  takeWaitingPages(path: string): string[] {
    const ids = this.waitingPages.get(path) ?? [];
    this.waitingPages.delete(path);
    return ids;
  }

  /** The image vendor, or null when the configured one cannot make images. */
  imageAiConfig(): ImageConfig | null {
    const vendor = resolveImageVendor(this.settings.imageVendor, this.settings.llmVendor);
    if (!canGenerateImages(vendor)) return null;
    return {
      vendor,
      model: this.settings.imageModel.trim() || DEFAULT_IMAGE_MODELS[vendor],
      apiKey: this.apiKeyFor(vendor),
    };
  }

  /** What the AI menu needs to decide what is available. */
  aiSetup(): AiSetup {
    return {
      vendor: this.settings.llmVendor,
      baseUrl: this.settings.llmBaseUrl,
      imageVendor: this.settings.imageVendor,
      transcribeVendor: this.settings.transcribeVendor,
      speechService: this.settings.speechService,
      speechBaseUrl: this.speechBaseUrl(),
      hasKey: (slot) => this.apiKeyFor(slot) !== "",
    };
  }

  /** The transcription server of the user's own: its own address, else the AI service's. */
  speechBaseUrl(): string {
    return this.settings.speechBaseUrl?.trim() || this.settings.llmBaseUrl;
  }

  /** The online service recordings are transcribed with, or null for this device. */
  speechConfig(): SpeechConfig | null {
    const service = this.settings.speechService;
    if (!isOnlineSpeechService(service)) return null;
    const language = this.settings.speechLanguage;
    return {
      vendor: service,
      model: this.settings.speechServiceModel ?? "",
      apiKey: this.apiKeyFor(service),
      baseUrl: service === "custom" ? this.speechBaseUrl() : "",
      language: language && language !== "auto" ? language : undefined,
    };
  }

  /**
   * Whether the user has already agreed to send notes to `vendor`'s kind of
   * destination. The user's own endpoint and the named cloud services are
   * asked about separately.
   */
  consentedTo(vendor: KeySlot): boolean {
    return isUserEndpoint(vendor)
      ? this.settings.customConsentGiven
      : this.settings.cloudConsentGiven;
  }

  /**
   * One-time consent before the first request that sends anything off the
   * device, stating what goes where. Scoped: named cloud vendors and the
   * user-configured endpoint are different destinations, so consenting to one
   * must not silently authorize the other after a vendor switch. `action` and
   * `what` complete "<action> sends <what> to <destination>".
   */
  async confirmAiSend(
    target: { vendor: KeySlot; baseUrl: string },
    action: string,
    what: string,
  ): Promise<boolean> {
    const custom = isUserEndpoint(target.vendor);
    if (this.consentedTo(target.vendor)) return true;
    const confirmed = await ConfirmModal.confirm(this.app, {
      title: custom ? t("notebooks.consent.titleCustom") : t("notebooks.consent.titleCloud"),
      message: t(custom ? "notebooks.consent.messageCustom" : "notebooks.consent.messageCloud", {
        action,
        what,
        target:
          target.vendor === "groq"
            ? speechLabel({ vendor: "groq", baseUrl: "" })
            : targetLabel({ vendor: target.vendor, baseUrl: target.baseUrl }),
      }),
      cta: t("notebooks.consent.send"),
    });
    if (!confirmed) return false;
    this.settings[custom ? "customConsentGiven" : "cloudConsentGiven"] = true;
    await this.saveSettings();
    return true;
  }

  /**
   * Transcribe an audio recording with the online service chosen for
   * recordings, after the one-time consent. Resolves to the transcript, or
   * `null` when the user declined to send it; throws an `Error` with a
   * Notice-ready message otherwise (none chosen, no key, network, HTTP). A
   * recording over the service's upload limit is decoded here and sent in
   * windows. The audio feature's entry point — see `transcribeAudio` in
   * ai-client.ts.
   */
  async transcribeAudioFile(
    bytes: ArrayBuffer,
    mimeType: string,
    onProgress?: (message: string) => void,
  ): Promise<string | null> {
    const config = this.speechConfig();
    if (!config) throw new Error(`${t("ai.menu.speechOnDevice")}.`);
    // Refuse what cannot work before asking to send anything.
    assertSpeechConfigured(config);
    const action = t("notebooks.consent.audioAction");
    if (!(await this.confirmAiSend(config, action, t("notebooks.consent.audioWhat")))) {
      return null;
    }
    return transcribeAudio(config, bytes, mimeType, {
      onProgress,
      decode: () => decodeForSpeech(bytes),
    });
  }

  /** Close the settings window, to show a note opened from it (the same app API as below). */
  closeSettings(): void {
    (this.app as unknown as { setting?: { close?: () => void } }).setting?.close?.();
  }

  /** FineNotes' page under Community plugins, where Obsidian's own Update button is. */
  openUpdatePage(): void {
    window.open(PLUGIN_PAGE_URL);
  }

  /** "Update available" pops up every other day (on), or the gear's dot alone says it. */
  async setUpdateReminders(on: boolean): Promise<void> {
    this.settings.updateReminders = on;
    await this.saveSettings();
    this.updates.changed();
  }

  /** Open this plugin's settings tab (an undocumented but long-stable app API). */
  openSettingsTab(): void {
    const setting = (
      this.app as unknown as {
        setting?: { open?: () => void; openTabById?: (id: string) => unknown };
      }
    ).setting;
    if (setting?.open && setting.openTabById) {
      setting.open();
      setting.openTabById(this.manifest.id);
      return;
    }
    new Notice(t("notebooks.notice.openAiSettings"));
  }

  /**
   * After an update: remember where the news starts, for Home's card. Nothing
   * opens by itself. The version is kept in the plugin's data, which syncs
   * with the vault, so a user with three devices reads the news once.
   */
  private async showWhatsNew(): Promise<void> {
    const version = this.manifest.version;
    const seen = this.settings.lastSeenVersion;
    if (seen === version) return;
    this.settings.newsSince = nextNewsSince({
      firstInstall: this.firstInstall,
      lastSeen: seen,
      pending: this.settings.newsSince,
      current: version,
    });
    // Only this update's sponsors are new, even while older news waits unread.
    this.settings.sponsorsSince = this.firstInstall ? "" : seen;
    this.settings.lastSeenVersion = version;
    // An announcement follows an update; it does not greet someone new.
    if (this.firstInstall) closeHomeCard(this.settings, "announcement");
    // New news: every changed control gets its dot again.
    this.settings.newsDotsUsed = [];
    await this.saveSettings();
    this.syncNewsDots();
  }

  /** What Home's one card shows now, or null. */
  homeCard(): HomeCard | null {
    return homeCardOf(this.settings, this.manifest.version, Platform.isAndroidApp);
  }

  /** Whether an update's highlights are still waiting: the toolbar's Home button says so. */
  hasNews(): boolean {
    return highlightsSince(this.settings.newsSince, this.manifest.version).length > 0;
  }

  dismissHomeCard(kind: HomeCardKind): void {
    closeHomeCard(this.settings, kind);
    void this.saveSettings();
    this.syncNewsDots();
  }

  private syncNewsDots(): void {
    const on = this.hasNews();
    const controls = this.newsControlIds();
    for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE_INK)) {
      // A tab Obsidian has not loaded yet holds a placeholder view; it reads the dots when it opens.
      if (leaf.view instanceof InkView) leaf.view.setNewsDot(on, controls);
    }
  }

  /** The toolbar buttons an update's news sits behind, not used since. */
  newsControlIds(): string[] {
    const tips = highlightsSince(this.settings.newsSince, this.manifest.version);
    return newsControls(tips, this.settings.newsDotsUsed ?? []);
  }

  /** A dotted button was used: its dot goes, in every open notebook and on the other devices. */
  markNewsControlUsed(id: string): void {
    const used = this.settings.newsDotsUsed ?? [];
    if (used.includes(id)) return;
    this.settings.newsDotsUsed = [...used, id];
    void this.saveSettings();
    this.syncNewsDots();
  }

  /** Bring Home's what's-new card back, with the latest releases' highlights. */
  showNewsAgain(): void {
    this.settings.newsSince = EARLIEST_NEWS;
    // Sponsors were thanked when they were new; showing the news again does not repeat it.
    this.settings.sponsorsSince = "";
    void this.saveSettings();
    this.syncNewsDots();
    void this.openLibrary().then(() => {
      for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE_LIBRARY)) {
        (leaf.view as LibraryView).refreshCard();
      }
    });
  }

  /** Tips: the collections, or `page` when one is given. */
  /** Report a bug: Tips' search, asking what went wrong, then GitHub's form. */
  openReport(): void {
    this.openTips(null, true);
  }

  /**
   * This device's system, read when Tips opens so the report row can open
   * GitHub at once: `window.open` after an `await` may lose the tap that
   * allowed it.
   */
  private osFacts: OsFacts | null = null;

  /** Read this device's system once, in the background. */
  private learnOs(): void {
    if (this.osFacts) return;
    void readOsFacts().then((facts) => {
      this.osFacts = facts;
    });
  }

  /** GitHub's bug form, filled in with `title` and what FineNotes knows of this device. */
  private openBugForm(title: string): void {
    const facts = this.osFacts;
    window.open(
      bugReportUrl({
        title,
        plugin: this.manifest.version,
        obsidian: apiVersion,
        device: bugFormDevice(Platform),
        os: facts ? osName(facts) : null,
      }),
    );
  }

  openTips(page: TipsPage | null = null, reporting = false): void {
    this.learnOs();
    new TipsModal(
      this.app,
      {
        openTour: () => void this.openWelcomeTour(),
        openChangelog: () => this.showChangelog(releasedChangelog(changelogMd)),
        showNews: () => this.showNewsAgain(),
        showWelcome: () => this.showWelcome(),
        features: this.featureHost(),
      },
      page,
      reporting,
    ).open();
  }

  // --- Earned hints (model/nudges.ts) -------------------------------------------

  /** What this device counted, read once from its own storage. */
  private nudges: NudgeState | null = null;

  /**
   * Count `event`; when it was the slow way once too often for someone who
   * never used the fast way, say the fast way in the hint pill. A tap on
   * the line opens its tip.
   */
  noteUse(event: NudgeEvent, surface: InkSurface): void {
    if (!this.settings.gestureHints) return;
    const before: NudgeState =
      this.nudges ?? parseNudges(this.app.loadLocalStorage(NUDGES_KEY) as unknown);
    let state = recordUse(before, event);
    const day = dayOf(new Date());
    const taps = tapsToUndo({
      once: this.settings.twoFingerTap,
      twice: this.settings.twoFingerDoubleTap,
    });
    const rule = dueNudge(state, event, { day, touch: Platform.isMobile, taps });
    if (rule) {
      state = markShown(state, rule, day);
      const feature = featureById(rule.id);
      surface.showTextHint(
        // With one tap enough, the hint must not teach two: that undoes twice.
        t(taps === 1 && rule.once ? rule.once : rule.text),
        () => undefined,
        feature ? () => this.showFeature(feature) : undefined,
      );
    }
    this.nudges = state;
    this.app.saveLocalStorage(NUDGES_KEY, state);
  }

  /** Hints for faster ways on or off; off forgets what was counted. */
  async setGestureHints(on: boolean): Promise<void> {
    this.settings.gestureHints = on;
    if (!on) {
      this.nudges = null;
      this.app.saveLocalStorage(NUDGES_KEY, null);
    }
    await this.saveSettings();
  }

  // --- The feature index (model/feature-index.ts) ---------------------------------

  /** What a feature's row or a tip's button can do, wherever it is drawn. */
  featureHost(): FeatureHost {
    return {
      settingOn: (key) =>
        switchValue(
          this.settings as unknown as Record<string, unknown>,
          key,
          DEFAULT_PEN_GESTURES,
        ) === true,
      setSetting: async (key, on) => {
        if (key.startsWith(PEN_GESTURE_PREFIX)) {
          const name = key.slice(PEN_GESTURE_PREFIX.length);
          this.savePenGestures({
            ...penGesturesOf(this.settings.penGestures),
            [name]: on === true,
          });
          for (const view of this.openNotebooks()) view.syncPenPreferences();
        } else if (key === "simpleLook") this.setSimpleLook(on === true);
        else await this.settingTab?.setControlValue(key, on);
      },
      tryFeature: (feature) => void this.tryFeature(feature),
      hiddenFeatures: () => hiddenFeatureIds(this.settings.searchHidden),
      hideFeature: (id, hide) => {
        this.settings.searchHidden = withHiddenFeature(
          hiddenFeatureIds(this.settings.searchHidden),
          id,
          hide,
        );
        void this.saveSettings();
      },
      runCommand: (id) => this.runOwnCommand(id),
      show: (feature) => this.showFeature(feature),
      ask: (query) => {
        window.open(`${ASK_URL}&title=${encodeURIComponent(query)}`);
      },
      report: (query) => this.openBugForm(query),
    };
  }

  /** A feature's tip among its collection's; without a tip, its row in settings. */
  showFeature(feature: Feature): void {
    const tip = feature.tip;
    if (!tip) {
      this.openSettingsTab();
      this.settingTab?.revealRow(t(feature.title));
      return;
    }
    const tips = feature.collection?.tips ?? [tip];
    this.openTips({
      title: feature.collection ? t(feature.collection.title) : t(tip.title),
      tips,
      index: Math.max(0, tips.indexOf(tip)),
    });
  }

  /**
   * A tip's Try it: a scratch page (try-page.ts) in the current tab, with the
   * tip's picture over it until the gesture is done or the hint is closed.
   * Then the tab goes back to what it showed, and the page to the trash.
   */
  /** What the tab showed before the first Try it of a run, to go back to. */
  private tryBack: ViewState | null = null;

  async tryFeature(feature: Feature): Promise<void> {
    if (!feature.tip || !feature.tryOn) return;
    const leaf = this.app.workspace.getLeaf(false);
    const now = leaf.getViewState();
    // Trying another tip from the scratch page: go back to where the first try began.
    const onScratch = (now.state as { file?: unknown } | undefined)?.file === TRY_PAGE_PATH;
    const back: ViewState = onScratch ? (this.tryBack ?? { type: "empty" }) : now;
    this.tryBack = back;
    let file: TFile;
    try {
      const folder = TRY_PAGE_PATH.slice(0, TRY_PAGE_PATH.lastIndexOf("/"));
      if (!this.app.vault.getFolderByPath(folder)) await this.app.vault.createFolder(folder);
      const choices = parseNotebookChoices(this.settings.lastNotebookChoices);
      const title = t(feature.tip.title);
      const content = buildInkFile(
        newNoteBody(title, new Date().toISOString()),
        tryPageDocument(choices, title),
      );
      const existing = this.app.vault.getFileByPath(TRY_PAGE_PATH);
      if (existing) await this.app.vault.modify(existing, content);
      file = existing ?? (await this.app.vault.create(TRY_PAGE_PATH, content));
    } catch (error) {
      new Notice(errorMessage(error));
      return;
    }
    await leaf.setViewState({ type: VIEW_TYPE_INK, active: true, state: { file: file.path } });
    const view = leaf.view;
    if (!(view instanceof InkView)) return;
    view.startTry(feature, () => void this.endTry(leaf, back, file));
  }

  /** The try is over: the tab shows what it did before, and the scratch page goes. */
  private async endTry(leaf: WorkspaceLeaf, back: ViewState, file: TFile): Promise<void> {
    this.tryBack = null;
    if (back.type && back.type !== "empty") await leaf.setViewState(back);
    else leaf.detach();
    // Still open in another tab (a split): leave it, it is written over next time.
    const open = this.app.workspace
      .getLeavesOfType(VIEW_TYPE_INK)
      .some((other) => (other.view as { file?: TFile | null }).file?.path === file.path);
    if (!open) await this.app.fileManager.trashFile(file);
  }

  /**
   * A feature's Show me (a tip's button, a search row's →): one of this
   * plugin's commands, by its own id. Tips are mostly read on Home, so a
   * notebook command brings a notebook forward first: the open one, else the
   * last one opened. Obsidian 1.15's `executeCommandById` says true even when
   * a command's check refuses it, so the check is asked here.
   */
  private runOwnCommand(id: string): boolean {
    // The tip describes the window, not a run started out of sight.
    if (id === "learn-handwriting") {
      this.openLearnWindow();
      return true;
    }
    // From Home, opening Home shows nothing: go to its search field.
    if (id === "open-library") {
      void this.openLibrary().then(() => this.focusHomeSearch());
      return true;
    }
    const commands = (
      this.app as unknown as {
        commands?: {
          commands?: Record<string, { checkCallback?: (checking: boolean) => boolean | void }>;
          executeCommandById?: (id: string) => boolean;
        };
      }
    ).commands;
    const full = `${this.manifest.id}:${id}`;
    const command = commands?.commands?.[full];
    if (!command) return false;
    const available = (): boolean => !command.checkCallback || command.checkCallback(true) === true;
    if (available()) return commands?.executeCommandById?.(full) === true;
    void this.bringNotebookForward().then((brought) => {
      if (brought && available()) commands?.executeCommandById?.(full);
      else new Notice(t("notebooks.features.needsNotebook"));
    });
    return true;
  }

  /** The open notebook last used, made the active tab; else the last notebook opened. */
  private async bringNotebookForward(): Promise<boolean> {
    const workspace = this.app.workspace;
    const time = (leaf: WorkspaceLeaf): number =>
      (leaf as unknown as { activeTime?: number }).activeTime ?? 0;
    const open = workspace
      .getLeavesOfType(VIEW_TYPE_INK)
      .filter((leaf) => leaf.view instanceof InkView)
      .sort((a, b) => time(b) - time(a))[0];
    if (open) {
      await workspace.revealLeaf(open);
      workspace.setActiveLeaf(open, { focus: true });
      return true;
    }
    const last = workspace
      .getLastOpenFiles()
      .map((path) => this.app.vault.getFileByPath(path))
      .find((file): file is TFile => file !== null && this.isInkFile(file));
    if (!last) return false;
    const leaf = workspace.getLeaf("tab");
    await leaf.openFile(last, { active: true });
    return leaf.view instanceof InkView;
  }

  private focusHomeSearch(): void {
    const leaf = this.app.workspace.getLeavesOfType(VIEW_TYPE_LIBRARY)[0];
    leaf?.view.containerEl
      .querySelector<HTMLInputElement>(".goodobsidian-library-search input")
      ?.focus();
  }

  /** Remember the eraser's mode and size for the next session (and device). */
  saveEraser(mode: EraserMode, size: number): void {
    this.settings.eraserMode = mode;
    this.settings.eraserSize = size;
    void this.saveSettings();
  }

  /** Remember which kinds of ink the eraser erases, for the next session. */
  saveEraserFilter(filter: EraserFilter): void {
    this.settings.eraserFilter = filter;
    void this.saveSettings();
  }

  /** Remember "Grey out while erasing" (the eraser's mode list), for the next session. */
  saveEraserGrey(on: boolean): void {
    this.settings.greyWhileErasing = on;
    void this.saveSettings();
  }

  /** Remember which pen gestures are on, for the next session. */
  /** Remember the ruler's kind and its angle snapping, for the next session. */
  saveRuler(kind: RulerKind, snap: number): void {
    this.settings.ruler = { kind, snap };
    void this.saveSettings();
  }

  savePenGestures(gestures: PenGestures): void {
    this.settings.penGestures = penGesturesOf(gestures);
    void this.saveSettings();
  }

  /** Store what a pen menu changed for every pen, and give it to every open notebook. */
  savePenPreferences(patch: Partial<PenPreferences>): void {
    const alpha = this.settings.highlighterAlpha;
    storePenPreferences(this.settings, patch);
    for (const view of this.openNotebooks()) {
      view.syncPenPreferences();
      // The cursor shows the highlighter's tip and the dot's outline.
      if (patch.cursor || patch.highlighterTip || "cursorOutline" in patch)
        view.setPenCursor(this.settings.penCursor);
      // Opacity is how highlights already on the page are drawn too.
      if (this.settings.highlighterAlpha !== alpha) view.setHighlighterAlpha();
    }
    void this.saveSettings();
  }

  /** Remember the Shape tool's colour, for the next session. */
  saveShapeColor(color: string): void {
    this.settings.shapeColor = parseHexColor(color) ?? DEFAULT_SHAPE_COLOR;
    void this.saveSettings();
  }

  /** Remember cover tape's colour, height, the pill's three heights and mode, for the next session. */
  saveTape(color: string, height: number, mode: TapeMode, heights: readonly number[]): void {
    this.settings.tapeColor = tapeColorOf(color);
    this.settings.tapeHeight = tapeHeightOf(height);
    this.settings.tapeHeights = tapeHeightsOf(heights);
    this.settings.tapeMode = tapeModeOf(mode);
    void this.saveSettings();
  }

  /** Remember whether a cover tape snaps to a PDF's text, for the next session. */
  saveTapeSnapText(on: boolean): void {
    this.settings.tapeSnapText = on;
    void this.saveSettings();
  }

  /** Remember whether new tables get a header row, for the next session. */
  saveTableHeader(on: boolean): void {
    this.settings.tableHeader = on;
    void this.saveSettings();
  }

  /** Remember how far the Fill tool reaches past gaps, for the next session. */
  saveFillColor(color: string): void {
    this.settings.fillColor = parseHexColor(color) ?? DEFAULT_FILL_COLOR;
    void this.saveSettings();
  }

  /** Remember how far the Fill tool reaches past gaps, for the next session. */
  saveFillGap(gap: FillGap): void {
    this.settings.fillGap = readFillGap(gap);
    void this.saveSettings();
  }

  /** Remember the Shape tool's fill, line, corners and arrowheads, for the next session. */
  saveShapeStyle(style: ShapeToolStyle): void {
    this.settings.shapeStyle = readShapeToolStyle(style);
    void this.saveSettings();
  }

  /** Remember the custom colours picked lately, for every colour picker. */
  saveRecentColors(colors: readonly string[]): void {
    this.settings.recentColors = recentColorsOf(colors);
    void this.saveSettings();
  }

  /** A colour picked over a reserved swatch: the default colour, then the custom ones (#353). */
  saveReservedColors([color, ...custom]: string[]): void {
    if (!color) return;
    this.settings.defaultColor = color;
    this.settings.customColors = custom;
    void this.saveSettings();
  }

  /** Remember the pen row's picked colours, for every notebook. */
  savePenColors(colors: readonly string[]): void {
    this.settings.penColors = [...colors];
    void this.saveSettings();
  }

  /** Remember the pen types' order in the pen's row, for every notebook. */
  savePenTypeOrder(order: readonly string[]): void {
    this.settings.penTypeOrder = [...order];
    void this.saveSettings();
  }

  /** Remember which pen types the pen's row leaves out, for every notebook. */
  savePenTypesHidden(hidden: readonly string[]): void {
    this.settings.penTypesHidden = [...hidden];
    void this.saveSettings();
  }

  /**
   * Remember each pen type's stroke stabilization, for every notebook. Saved
   * once the slider rests: it reports every step of a drag.
   */
  savePenStabilization(all: PenStabilization): void {
    this.settings.penStabilization = penStabilizationOf(all);
    window.clearTimeout(this.lastPenTimer);
    this.lastPenTimer = window.setTimeout(() => {
      this.lastPenTimer = 0;
      void this.saveSettings();
    }, LAST_PEN_SAVE_MS);
  }

  /**
   * Remember each pen type's width presets (FineNotes#210), for every
   * notebook. Saved once the slider rests, as the pen inks are.
   */
  saveWidthPresets(presets: WidthPresets): void {
    this.settings.widthPresets = { ...presets };
    this.saveSoon();
  }

  /** Remember the eraser's preset sizes, for every notebook. Saved once the slider rests. */
  saveEraserPresets(presets: number[]): void {
    this.settings.eraserPresets = [...presets];
    this.saveSoon();
  }

  /** Save once the picking rests, on the last pen's timer (flushed on unload). */
  private saveSoon(): void {
    window.clearTimeout(this.lastPenTimer);
    this.lastPenTimer = window.setTimeout(() => {
      this.lastPenTimer = 0;
      void this.saveSettings();
    }, LAST_PEN_SAVE_MS);
  }

  /**
   * Remember each pen type's own colour, row and width, for every notebook.
   * Saved once the picking rests, as the last pen is: the width slider
   * reports every step of a drag.
   */
  savePenInks(inks: PenInks): void {
    this.settings.penInks = { ...inks };
    window.clearTimeout(this.lastPenTimer);
    this.lastPenTimer = window.setTimeout(() => {
      this.lastPenTimer = 0;
      void this.saveSettings();
    }, LAST_PEN_SAVE_MS);
  }

  /**
   * Remember the pen in hand (type, colour, width) for every notebook and
   * the next start (FineNotes#24). Saved once the picking rests, since a
   * width slider reports every step of a drag.
   */
  saveLastPen(pen: SavedPen): void {
    this.settings.lastPen = { ...pen };
    window.clearTimeout(this.lastPenTimer);
    this.lastPenTimer = window.setTimeout(() => {
      this.lastPenTimer = 0;
      void this.saveSettings();
    }, LAST_PEN_SAVE_MS);
  }

  /** Keep the saved pens (FineNotes#24), and show them in every open notebook's toolbar. */
  saveSavedPens(pens: readonly SavedPen[]): void {
    this.settings.savedPens = withPenIds(pens);
    void this.saveSettings();
    // A pen on the bar as a button of its own follows its saved pen (FineNotes#211).
    for (const view of this.openNotebooks()) view.refreshSavedPens();
  }

  /**
   * "Stickers", the tool bar's own button: the built-in pack and the user's
   * own collections. A pick is saved beside the notebook (a copy, never a
   * link to the stickers folder) and placed like any picture.
   */
  openStickerPicker(ctx: Pick<ImageMenuContext, "insertBytes">): void {
    new StickerModal(
      this.app,
      stickerFolderFor(this.settings),
      (choice) => {
        void (async () => {
          if (choice.kind === "builtin") {
            const svg = stickerSvg(choice.sticker, choice.color);
            const bytes = new TextEncoder().encode(svg).buffer;
            await ctx.insertBytes(
              bytes,
              "image/svg+xml",
              stickerFileName(choice.sticker, choice.color),
            );
            return;
          }
          const bytes = await this.app.vault.readBinary(choice.file);
          const mime = mimeForExtension(choice.file.extension) ?? "image/png";
          await ctx.insertBytes(bytes, mime, choice.file.basename);
        })();
      },
      {
        favourites: this.settings.stickerFavourites,
        recent: this.settings.stickerRecent,
        save: (favourites, recent) => {
          this.settings.stickerFavourites = favourites;
          this.settings.stickerRecent = recent;
          void this.saveSettings();
        },
      },
    ).open();
  }

  /** The layout the bar shows: the preset's (Essentials) or the person's own. */
  toolbarLayoutNow(): ToolbarLayout {
    return layoutInUse(
      this.settings.toolbarLayout,
      this.settings.toolbarEssentials,
      this.settings.toolbarPreset,
      this.pillRow,
    );
  }

  /** Customize toolbar switched the bar's preset: every open notebook shows its layout. */
  setToolbarPreset(preset: BarPreset): void {
    if (preset === this.settings.toolbarPreset) return;
    this.settings.toolbarPreset = preset;
    void this.saveSettings();
    const toolbar = this.toolbarLayoutNow();
    const shown = this.pillRow ? preset : "own";
    for (const view of this.openNotebooks()) view.showToolbarPreset(shown, toolbar);
    if (this.settings.onlyStylusMode && isItemOff(toolbar, "stylus")) {
      void this.setOnlyStylusMode(false);
    }
  }

  /** Customize toolbar changed the bar or its menu: every open notebook shows the new one. */
  saveToolbarLayout(layout: ToolbarLayout, target?: "essentials" | "own"): void {
    const toolbar = normalizeLayout(layout);
    // The preset in use keeps the change; the other layout stays as it was.
    const activeEssentials = this.settings.toolbarPreset === "essentials" && this.pillRow;
    const saveEssentials = target !== undefined ? target === "essentials" : activeEssentials;
    if (saveEssentials) this.settings.toolbarEssentials = toolbar;
    else this.settings.toolbarLayout = toolbar;
    void this.saveSettings();
    if (saveEssentials !== activeEssentials) return;
    // Each notebook ends what an item now shown nowhere left on (effectsOfOffItems).
    for (const view of this.openNotebooks()) view.setToolbarItems(toolbar);
    if (this.settings.onlyStylusMode && isItemOff(toolbar, "stylus")) {
      void this.setOnlyStylusMode(false);
    }
  }

  /** "Free page edges" changed: every open notebook may scroll past its pages' edges. */
  async setFreePageEdges(on: boolean): Promise<void> {
    this.settings.freePageEdges = on;
    await this.saveSettings();
    for (const view of this.openNotebooks()) view.setFreePageEdges(on);
  }

  /** "Lock fit to width" changed (the ⋯ panel): every open notebook holds or frees a fitted page. */
  async setHoldFitWidth(on: boolean): Promise<void> {
    this.settings.holdFitWidth = on;
    await this.saveSettings();
    for (const view of this.openNotebooks()) view.setHoldFitWidth();
  }

  /**
   * Stylus-only mode was switched from the toolbar or a command: save it and
   * give every open notebook its toggle in one go.
   */
  async setOnlyStylusMode(on: boolean): Promise<void> {
    // Shown nowhere, Stylus only stays off: a command must not turn it on unseen.
    if (on && isItemOff(this.toolbarLayoutNow(), "stylus")) return;
    this.settings.onlyStylusMode = on;
    // Asking for the pen alone means the Pencil is in hand: fingers stop drawing.
    if (on) this.setFingerDrawing(false);
    await this.saveSettings();
    for (const view of this.openNotebooks()) view.setOnlyStylusMode(on);
  }

  /** Switch Stylus only from `was`: whether it is on now, or null where it may not be turned on. */
  toggleStylusOnly(was = this.stylusOnly): boolean | null {
    if (!was && isItemOff(this.toolbarLayoutNow(), "stylus")) return null;
    void this.setOnlyStylusMode(!was);
    return !was;
  }

  /**
   * Fingers draw while the Pencil is away (`input/finger-draw.ts`, the ⋯
   * panel's "Draw with finger"). Not a setting: the first pen event ends it,
   * and so does closing Obsidian. While it is on, Stylus-only mode rests.
   */
  fingerDrawing = false;

  /** Whether only the pen acts on the page now: the setting, unless fingers draw. */
  get stylusOnly(): boolean {
    return this.settings.onlyStylusMode === true && !this.fingerDrawing;
  }

  /** Fingers start or stop drawing, in every open notebook at once. */
  setFingerDrawing(on: boolean): void {
    if (this.fingerDrawing === on) return;
    this.fingerDrawing = on;
    for (const view of this.openNotebooks()) view.setFingerDrawing(on);
  }

  /** Toggle laser Hold mode across every open notebook at once. */
  setLaserSustain(on: boolean): void {
    this.settings.laserSustain = on;
    void this.saveSettings();
    for (const view of this.openNotebooks()) view.syncLaserSustain();
  }

  /** Beautify's neatness slider at the AI menu's end, while Beautify can write in the hand; null when it only tidies. */
  beautifyNeatness(): NeatnessControl | null {
    if (!this.neaten.writesInHand()) return null;
    return {
      get: () => this.settings.beautifyNeatness,
      set: (neatness) => {
        this.settings.beautifyNeatness = neatnessOf(neatness);
        void this.saveSettings();
      },
    };
  }

  /** Remember the lasso's type and what it picks up, for the next session. */
  saveLasso(mode: LassoMode, filter: LassoFilter): void {
    this.settings.lassoMode = mode;
    this.settings.lassoFilter = { ...filter };
    void this.saveSettings();
  }

  /** Remember the Text tool's style for new boxes and its pin, for the next session. */
  saveTextTool(style: TextStyle, pinned: boolean, dragSize: boolean): void {
    this.settings.textStyle = { ...style };
    this.settings.textToolPinned = pinned;
    this.settings.textDragSize = dragSize;
    void this.saveSettings();
  }

  /**
   * The Text tool's hint pill, as GoodNotes shows it: the first few times the
   * tool is picked, and never again once its × was tapped. Kept in plugin
   * data (per vault, so it syncs) rather than `app.saveLocalStorage`.
   */
  offerTextHint(surface: InkSurface): void {
    const settings = this.settings;
    if (settings.textHintDismissed || settings.textHintShown >= TEXT_HINT_SHOWS) return;
    settings.textHintShown += 1;
    void this.saveSettings();
    surface.showTextHint(t("notebooks.hint.text"), () => {
      settings.textHintDismissed = true;
      void this.saveSettings();
    });
  }

  /**
   * The first time a pen stroke snaps to a shape, once per vault: where to
   * change when that happens (Pen gestures › Make shapes), in the Text
   * tool's hint pill.
   */
  offerShapeHint(surface: InkSurface): void {
    if (this.settings.shapeHintShown) return;
    this.settings.shapeHintShown = true;
    void this.saveSettings();
    surface.showTextHint(t("notebooks.hint.shape"), () => undefined);
  }

  /**
   * On an iPad, the first time a notebook opens: iPadOS Scribble can take
   * fast Pencil strokes as handwriting for itself before the page ever sees
   * them, and only the user can switch it off. The notice stays until it is
   * tapped away, and the flag syncs, so it is shown once per vault.
   */
  async maybeShowScribbleNotice(): Promise<void> {
    const onIPad = Platform.isIosApp && Platform.isTablet;
    if (!onIPad || this.settings.scribbleNoticeShown) return;
    this.settings.scribbleNoticeShown = true;
    await this.saveSettings();
    new Notice(t("notebooks.notice.scribble"), 0);
  }

  /**
   * Transcribe `target` with the engine chosen in the settings. An engine
   * that sends pages off the device needs the user's consent first; a
   * background run (`background`) never asks, and goes ahead only where that
   * consent was already given.
   */
  /** Automatic transcription's wait after failures, shared by every notebook (`auto-backoff.ts`). */
  private autoBackoff: AutoBackoff = NO_BACKOFF;

  /** How long automatic transcription still waits after a failure, in ms; 0: it may run. */
  autoTranscriptionWait(): number {
    return autoWaitLeft(this.autoBackoff, Date.now());
  }

  /** An automatic transcription failed: wait before the next. True when this failure is the one to show. */
  autoTranscriptionFailed(): boolean {
    this.autoBackoff = afterAutoFailure(this.autoBackoff, Date.now());
    return showsAutoFailure(this.autoBackoff);
  }

  /** A transcription, automatic or by hand, went through: automatic runs may go again. */
  transcriptionWorked(): void {
    this.autoBackoff = NO_BACKOFF;
  }

  async runRecognition(target: RecognitionTarget, background = false): Promise<void> {
    const engine = this.activeProvider();
    if (engine.requiresNetwork && !(await this.maySendPages(background))) return;
    await target.recognize(engine, background);
  }

  private maySendPages(background: boolean): Promise<boolean> {
    if (background) return Promise.resolve(this.consentedTo(this.transcriptionVendor()));
    return this.confirmAiSend(
      this.transcriptionAiConfig(),
      t("notebooks.consent.pagesAction"),
      t("notebooks.consent.pagesWhat"),
    );
  }

  /**
   * The engine the AI menu's "Transcribe" entries use: cloud AI — also when
   * the recognition setting says "manual", since tapping Transcribe in the AI
   * menu is asking for a machine transcription.
   */
  aiTranscriber(): RecognitionProvider {
    return resolveProvider(this.providers, LLM_PROVIDER_ID);
  }

  // --- OpenRouter's one-click connect -------------------------------------------

  /**
   * Send the user to OpenRouter to approve a key for FineNotes (OAuth
   * with PKCE). Pressing Connect again before coming back reuses the same
   * secret, so whichever browser tab the user approves in still matches.
   */
  async startOpenRouterConnect(): Promise<void> {
    this.openRouterVerifier ??= generateCodeVerifier();
    const challenge = await codeChallenge(this.openRouterVerifier);
    window.open(buildOpenRouterAuthUrl(challenge));
  }

  /**
   * Forget a sign-in in progress. The settings call this when the vendor or a
   * key is changed by hand, so an approval that arrives later cannot undo
   * what the user set up in the meantime.
   */
  cancelOpenRouterConnect(): void {
    this.openRouterVerifier = null;
  }

  /** The browser came back from OpenRouter: exchange its code, and use the key. */
  async handleOpenRouterCallback(params: Record<string, string>): Promise<void> {
    const outcome = await this.exchangeOpenRouterCode(params.code);
    if ("problem" in outcome) {
      new Notice(outcome.problem);
      return;
    }
    if (!this.storeApiKey("openrouter", outcome.key)) return;
    // The key is OpenRouter's, whatever vendor was picked while the browser was open.
    this.settings.llmVendor = "openrouter";
    await this.saveSettings();
    new Notice(t("notebooks.openRouter.connected"));
    // The settings may be open behind the notice: show them the new key.
    const tab = this.settingTab;
    if (tab && tab.containerEl.isConnected) tab.refresh();
  }

  /**
   * Trade the one-time `code` for a key. The secret is spent by the attempt,
   * whether it works or not: a code can be exchanged once.
   */
  private async exchangeOpenRouterCode(code: string | undefined): Promise<OpenRouterOutcome> {
    if (!code) return { problem: t("notebooks.openRouter.noCode") };
    const verifier = this.openRouterVerifier;
    if (verifier === null) {
      return { problem: t("notebooks.openRouter.notWaiting") };
    }
    this.openRouterVerifier = null;
    const request = buildKeyExchangeRequest(code, verifier);
    let reply: RequestUrlResponse;
    try {
      reply = await postJson(request.url, request.headers, request.body);
    } catch {
      return { problem: t("notebooks.openRouter.unreachable") };
    }
    const succeeded = reply.status >= 200 && reply.status < 300;
    if (!succeeded) {
      return { problem: t("notebooks.openRouter.refused", { status: reply.status }) };
    }
    let key = "";
    try {
      key = extractOpenRouterKey(reply.json);
    } catch {
      // A body that is not JSON carries no key either.
    }
    return key ? { key } : { problem: t("notebooks.openRouter.noKey") };
  }

  // --- Diagnostics ----------------------------------------------------------------

  /** The input debug overlay, on or off in every open notebook (the setting and the command). */
  async setDebugHud(enabled: boolean, announce = false): Promise<void> {
    this.settings.debugHud = enabled;
    await this.saveSettings();
    for (const view of this.openNotebooks()) view.setDebug(enabled);
    if (announce) {
      new Notice(t(enabled ? "notebooks.notice.debugShown" : "notebooks.notice.debugHidden"));
    }
  }

  /** Read the page in view on this device and show what it says, line by line. */
  /** Read the page in view on this device, and show what it says. */
  async readOnDevice(view: InkView): Promise<void> {
    const { showPageReading } = await import("./view/hwr-reader");
    await showPageReading(this.app, this.handwriting, view);
  }

  /** Pressure-sensitive pens, on or off, in every open notebook (the setting). */
  async setPressureWidth(enabled: boolean): Promise<void> {
    this.settings.pressureWidth = enabled;
    await this.saveSettings();
    for (const view of this.openNotebooks()) view.setPressureWidth(enabled);
    setActiveInlinePressureWidth(enabled);
  }

  /** Show pages light, dark or as Obsidian's theme is, in every open notebook (the setting). */
  async setPageAppearance(appearance: PageAppearance): Promise<void> {
    this.settings.pageAppearance = appearance;
    await this.applyPageAppearance();
  }

  /** Save the dark pages settings, and redraw every open notebook with them. */
  async applyPageAppearance(): Promise<void> {
    await this.saveSettings();
    for (const view of this.openNotebooks()) view.syncPaperTheme();
    this.pageEmbeds?.repaintAll();
  }

  // --- E-ink screen (#309) -------------------------------------------------------

  /** The popout windows' bodies, which take the e-ink class as the main one does. */
  private readonly popoutBodies = new Set<HTMLElement>();

  /** The extension API, at `app.plugins.plugins.finenotes.api` (`view/extension-wiring.ts`). */
  readonly api = createExtensionApi(this.app, () => this.settingTab);

  /** The E-ink screen setting on this device (`view/eink-screen.ts`). */
  readonly eink = new EinkScreen({
    load: () => this.app.loadLocalStorage(EINK_STORAGE_KEY) as unknown,
    save: (choice) => this.app.saveLocalStorage(EINK_STORAGE_KEY, choice),
    bodies: () => [
      ...(typeof document === "undefined" ? [] : [document.body]),
      ...this.popoutBodies,
    ],
    apply: () => {
      for (const view of this.openNotebooks()) view.setDevice(this.eink.traits);
    },
  });

  private installEink(): void {
    this.registerEvent(
      this.app.workspace.on("window-open", (_win, popout) => {
        this.popoutBodies.add(popout.document.body);
        this.eink.sync();
      }),
    );
    this.registerEvent(
      this.app.workspace.on("window-close", (_win, popout) => {
        this.popoutBodies.delete(popout.document.body);
      }),
    );
    this.eink.start();
    this.register(() => this.eink.stop());
  }

  // --- Full screen (tablets) ---------------------------------------------------

  private static readonly FULL_SCREEN_KEY = "goodobsidian:full-screen";
  /** On a tab group showing a notebook full screen; styles.css hides its chrome. */
  private static readonly FULL_SCREEN_CLASS = "goodobsidian-full-screen";

  /** Whether notebooks show full screen on this device (stored per device). */
  fullScreen = false;
  /** The tab groups given the full-screen class, each to get its chrome back. */
  private fullScreenGroups = new Set<HTMLElement>();
  /** The tablet's clock and battery, hidden by the setting (`system-status-bar.ts`). */
  private statusBar = new SystemStatusBar(Platform.isTablet ? findStatusBar(window) : null);

  /**
   * Full screen is a tablet's: there Obsidian's tab bar and view header take
   * 90 px above the page. A desktop window keeps its own controls in that bar.
   */
  get fullScreenOffered(): boolean {
    return Platform.isTablet;
  }

  toggleFullScreen(): void {
    this.fullScreen = !this.fullScreen;
    this.app.saveLocalStorage(
      GoodObsidianPlugin.FULL_SCREEN_KEY,
      storedFullScreen(this.fullScreen),
    );
    for (const view of this.openNotebooks()) view.showFullScreen(this.fullScreen);
    this.syncFullScreen();
  }

  /** Put the class on the tab groups whose tab in front is a notebook, and only on those. */
  syncFullScreen(): void {
    const views = [
      ...this.openNotebooks(),
      ...this.app.workspace
        .getLeavesOfType(VIEW_TYPE_NOTE)
        .map((leaf) => leaf.view)
        .filter((view) => view instanceof TextNoteView),
    ];
    const places = views.flatMap((view) => {
      const group = view.containerEl.closest<HTMLElement>(".workspace-tabs");
      return group ? [{ group, shown: view.containerEl.isShown() }] : [];
    });
    const groups = fullScreenGroups(this.fullScreen && this.fullScreenOffered, places);
    const cls = GoodObsidianPlugin.FULL_SCREEN_CLASS;
    for (const group of this.fullScreenGroups) if (!groups.has(group)) group.removeClass(cls);
    for (const group of groups) group.addClass(cls);
    this.fullScreenGroups = groups;
    const { hideStatusBar } = this.settings;
    this.statusBar.set(hidesStatusBar(hideStatusBar, Platform.isIosApp, groups.size > 0));
  }

  private installFullScreen(): void {
    this.fullScreen = parseFullScreen(
      this.app.loadLocalStorage(GoodObsidianPlugin.FULL_SCREEN_KEY),
    );
    if (!this.fullScreenOffered) return;
    const sync = (): void => this.syncFullScreen();
    this.registerEvent(this.app.workspace.on("layout-change", sync));
    this.registerEvent(this.app.workspace.on("active-leaf-change", sync));
    this.app.workspace.onLayoutReady(sync);
    // Another vault opens by a reload that unloads no plugin.
    this.registerDomEvent(window, "pagehide", () => this.statusBar.release());
    this.registerDomEvent(window, "pageshow", sync); // Back from a pagehide that kept the page.
    if (Platform.isAndroidApp) this.register(this.statusBar.hideAgainOnReturn(window));
    this.register(() => {
      for (const group of this.fullScreenGroups) {
        group.removeClass(GoodObsidianPlugin.FULL_SCREEN_CLASS);
      }
      this.fullScreenGroups.clear();
      this.statusBar.release();
    });
  }

  // --- Shortcuts on this device -------------------------------------------------

  /**
   * This device's shortcut rows (`view/shortcut-store.ts`), read once from
   * `localStorage`: a laptop's keys and an Android tablet's stylus button do
   * not belong in the synced settings.
   */
  get shortcuts(): ShortcutStore {
    this.shortcutsSeen ??= new ShortcutStore(this.app);
    return this.shortcutsSeen;
  }

  private shortcutsSeen: ShortcutStore | null = null;

  // --- Where the tool options pill rests ---------------------------------------

  private static readonly PILL_DOCK_KEY = "goodobsidian:pill-dock";

  /**
   * Where the tool options pill rests (pill-dock-model.ts): every tool's,
   * in every notebook, kept per device, as the iPad and a laptop want
   * different places.
   */
  get pillDock(): PillDock {
    this.pillDockSeen ??= parsePillDock(
      this.app.loadLocalStorage(GoodObsidianPlugin.PILL_DOCK_KEY),
    );
    return this.pillDockSeen;
  }

  private pillDockSeen: PillDock | null = null;

  /** The pill was dragged to `dock` in one notebook: keep it, and move every other's. */
  setPillDock(dock: PillDock): void {
    if (dock === this.pillDock) return;
    this.pillDockSeen = dock;
    this.app.saveLocalStorage(GoodObsidianPlugin.PILL_DOCK_KEY, dock);
    for (const view of this.openNotebooks()) view.showPillDock(dock);
  }

  private static readonly PILL_ROW_KEY = "goodobsidian:pill-row";

  /**
   * "Dock tool options" (pill-row-model.ts): the pill by a bar along the top
   * or bottom becomes a row the page starts past. Off until chosen, so no
   * one's page moves; kept per device, as the bar's and the pill's places are.
   */
  get pillRow(): boolean {
    this.pillRowSeen ??= parsePillRowOn(this.app.loadLocalStorage(GoodObsidianPlugin.PILL_ROW_KEY));
    return this.pillRowSeen;
  }

  private pillRowSeen: boolean | null = null;

  /** The ⋯ panel switched "Dock tool options": keep it on this device, in every open notebook. */
  setPillRow(on: boolean): void {
    if (on === this.pillRow) return;
    this.pillRowSeen = on;
    this.app.saveLocalStorage(GoodObsidianPlugin.PILL_ROW_KEY, on ? "on" : null);
    for (const view of this.openNotebooks()) view.showPillRow(on);
    // Essentials is for docked options: it comes and goes with them.
    if (this.settings.toolbarPreset === "essentials") {
      const toolbar = this.toolbarLayoutNow();
      const preset = on ? "essentials" : "own";
      for (const view of this.openNotebooks()) view.showToolbarPreset(preset, toolbar);
    }
  }

  private static readonly BAR_DOCK_KEY = "goodobsidian:bar-dock";

  /**
   * Where the tool bar rests (bar-dock-model.ts): along the top until the
   * "Toolbar" setting says otherwise. Kept per device, as the pill's place is,
   * not in the synced settings: an iPad and a laptop want different places.
   */
  get barDock(): BarDock {
    this.barDockSeen ??= parseBarDock(this.app.loadLocalStorage(GoodObsidianPlugin.BAR_DOCK_KEY));
    return this.barDockSeen;
  }

  private barDockSeen: BarDock | null = null;

  /**
   * The "Toolbar" setting chose `dock`: keep it on this device and move every
   * open notebook's bar. A pill resting by the bar goes with it
   * (`pillAfterBarMove`).
   */
  setBarDock(dock: BarDock): void {
    const from = this.barDock;
    if (dock === from) return;
    this.barDockSeen = dock;
    this.app.saveLocalStorage(GoodObsidianPlugin.BAR_DOCK_KEY, dock);
    for (const view of this.openNotebooks()) view.showBarDock(dock);
    this.setPillDock(pillAfterBarMove(this.pillDock, from, dock));
  }

  /** Every notebook view open in the workspace. */
  private openNotebooks(): InkView[] {
    return this.app.workspace
      .getLeavesOfType(VIEW_TYPE_INK)
      .map((leaf) => leaf.view)
      .filter((view): view is InkView => view instanceof InkView);
  }

  /**
   * Save the open ink view's recent strokes and recogniser verdicts to a note
   * (and the clipboard, where the platform allows it) for a bug report. Made
   * for the iPad, where there is no console and a screen recording cannot show
   * what the recogniser thought.
   */
  private async copyShapeDiagnostics(): Promise<void> {
    const view = this.app.workspace.getActiveViewOfType(InkView) ?? this.openNotebooks()[0];
    const report = view?.exportDiagnostics();
    if (!report) {
      new Notice(t("notebooks.notice.drawShapesFirst"));
      return;
    }
    const path = normalizePath("FineNotes shape diagnostics.md");
    const body = `Paste this file's contents into the bug report.\n\n\`\`\`json\n${report}\n\`\`\`\n`;
    const existing = this.app.vault.getFileByPath(path);
    if (existing) await this.app.vault.modify(existing, body);
    else await this.app.vault.create(path, body);
    let copied = false;
    try {
      await writeSystemText(report);
      copied = true;
    } catch {
      // iOS refuses clipboard writes outside a direct user gesture; the note is the fallback.
    }
    new Notice(
      t(copied ? "notebooks.notice.diagnosticsCopied" : "notebooks.notice.diagnosticsSaved", {
        path,
      }),
    );
  }

  // --- Which view a note opens in ---------------------------------------------------

  /**
   * Open ink notes in the notebook view. Obsidian opens every `.md` file as
   * Markdown, so the request is changed where it is made: in
   * `WorkspaceLeaf.setViewState`, before a Markdown view exists. Swapping the
   * view after it opened would leave a Markdown entry in the leaf's history,
   * and Back would stop on it (see view-routing.ts). Other plugins with their
   * own view for `.md` files do the same. Leaves already showing an ink note
   * as Markdown when the plugin loads, or when the layout changes, are
   * switched over too.
   */
  private routeInkNotes(): void {
    // eslint-disable-next-line @typescript-eslint/unbound-method -- only ever called with a leaf as `this` (below), and put back as-is on unload
    const setViewState = WorkspaceLeaf.prototype.setViewState;
    const route = (state: ViewState): ViewState => {
      const type = this.router.typeToOpen(
        state.type,
        state.state?.file,
        (path) => this.isInkPath(path),
        isTextNoteName,
      );
      return type === state.type ? state : { ...state, type };
    };
    WorkspaceLeaf.prototype.setViewState = function (
      this: WorkspaceLeaf,
      state: ViewState,
      eState?: unknown,
    ): Promise<void> {
      return setViewState.call(this, route(state), eState);
    };
    this.register(() => {
      WorkspaceLeaf.prototype.setViewState = setViewState;
    });

    this.registerEvent(this.app.workspace.on("layout-change", () => this.moveInkNotesOver()));
    this.app.workspace.onLayoutReady(() => {
      this.moveInkNotesOver();
      // Read before showWhatsNew, which starts the record of what this vault has seen.
      const welcome = shouldShowWelcome(this.firstInstall, this.hasNotebooks());
      void this.showWhatsNew();
      if (welcome) this.showWelcome();
      // A vault with notes is not new to Obsidian, whatever the plugin's data says.
      if (this.firstInstall && this.app.vault.getMarkdownFiles().length === 0) {
        const timer = window.setTimeout(() => void this.makeHomeFile(), HOME_FILE_DELAY_MS);
        this.register(() => window.clearTimeout(timer));
      }
    });
    // Opening FineNotes' own Home note opens the library instead.
    this.registerEvent(
      this.app.workspace.on("file-open", (file) => {
        if (file) this.libraryAi.suggest.opened(file.path);
        if (file?.path !== HOME_FILE) return;
        void this.app.vault.cachedRead(file).then(async (text) => {
          if (!isOwnHomeText(text)) return;
          const home: WorkspaceLeaf[] = [];
          this.app.workspace.iterateAllLeaves((leaf) => {
            const open = (leaf.view as { file?: TFile | null }).file;
            if (leaf.view.getViewType() === "markdown" && open?.path === HOME_FILE) home.push(leaf);
          });
          // The library first: with the Home note the only tab, closing it first
          // leaves no tab group to open the library in ("No tab group found").
          await this.openLibrary();
          for (const leaf of home) leaf.detach();
        });
      }),
    );
  }

  /**
   * A note called Home at the vault's root for someone new to Obsidian: it
   * opens the library, so there is always a file to click when the welcome
   * is closed. Made once, on a new install, a moment after start: a second
   * device whose vault is still syncing in has notes by then, and makes none.
   * Deleting it changes nothing.
   */
  private async makeHomeFile(): Promise<void> {
    if (this.app.vault.getAbstractFileByPath(HOME_FILE)) return;
    // Notebooks may be the new user's own by now (the welcome makes one); notes came with a sync.
    if (this.app.vault.getMarkdownFiles().some((file) => !this.isInkFile(file))) return;
    try {
      await this.app.vault.create(HOME_FILE, HOME_FILE_TEXT);
    } catch {
      // A name taken at the same moment: no home file is no harm.
    }
  }

  /** Whether `file` is an ink note (see `isInkNote`). */
  isInkFile(file: TFile): boolean {
    return isInkNote(
      file.extension,
      file.name,
      () => this.app.metadataCache.getFileCache(file)?.frontmatter,
    );
  }

  private isInkPath(path: string): boolean {
    const file = this.app.vault.getAbstractFileByPath(path);
    return file instanceof TFile && this.isInkFile(file);
  }

  /** Markdown leaves showing an ink note switch to the notebook view. */
  private moveInkNotesOver(): void {
    for (const leaf of this.app.workspace.getLeavesOfType(MARKDOWN_VIEW_TYPE)) {
      const file = leaf.view instanceof MarkdownView ? leaf.view.file : null;
      if (file && isTextNoteName(file.name)) {
        void this.showIn(leaf, VIEW_TYPE_NOTE, file);
      } else if (file && this.router.wantsNotebook(file.path, () => this.isInkFile(file))) {
        void this.showIn(leaf, VIEW_TYPE_INK, file);
      }
    }
  }

  /** The active leaf, when it shows an ink note in either view. */
  private switchableLeaf(): WorkspaceLeaf | null {
    const workspace = this.app.workspace;
    const view =
      workspace.getActiveViewOfType(InkView) ?? workspace.getActiveViewOfType(MarkdownView);
    const file = view?.file;
    if (!view || !file) return null;
    return view instanceof InkView || this.isInkFile(file) ? view.leaf : null;
  }

  /** The toggle command: notebook to Markdown or back, remembered for the session. */
  private async switchView(leaf: WorkspaceLeaf): Promise<void> {
    const view = leaf.view;
    const file = view instanceof InkView || view instanceof MarkdownView ? view.file : null;
    if (!file) return;
    await this.showIn(leaf, this.router.toggle(file.path, view instanceof InkView), file);
  }

  private async showIn(leaf: WorkspaceLeaf, type: string, file: TFile): Promise<void> {
    await leaf.setViewState(showAs(leaf.getViewState(), type, file.path));
  }

  // --- New notebook ---------------------------------------------------------

  /**
   * Import a notebook from another app into `folder` ("" the root; undefined the default one).
   */
  openImportNotebook(folder?: string, preset?: readonly PickedFile[]): void {
    openImportNotebookModal(this.app, {
      ...(preset ? { preset } : {}),
      folder: folder === undefined ? this.newNotebookFolder() : this.outsideNotebook(folder),
      ownFolder: this.settings.notebookOwnFolder,
      placeFolder: (picked) => this.outsideNotebook(picked),
      imported: (files) => this.libraryAi.suggest.came(files.map((file) => file.path)),
      open: async (file) => {
        const tab = this.app.workspace.getLeaf(false);
        await tab.setViewState({ type: VIEW_TYPE_INK, active: true, state: { file: file.path } });
        await this.app.workspace.revealLeaf(tab);
      },
    });
  }

  /**
   * The template gallery: FineNotes' own (`DEFAULT_GALLERY_URL`), or the one
   * whose index the settings name. Fetched only now, when it is opened, and
   * listed; a chosen paper goes into My templates, a notebook template opens
   * as a new notebook.
   */
  async openTemplateGallery(): Promise<boolean> {
    // Empty means FineNotes' own gallery; another address is another gallery.
    const url = this.settings.templateGalleryUrl.trim() || DEFAULT_GALLERY_URL;
    if (!/^https:\/\//i.test(url)) {
      new Notice(t("notebooks.notice.galleryHttps"), 8000);
      return false;
    }
    let entries: GalleryEntry[];
    try {
      entries = readGalleryIndex((await requestUrl({ url })).json);
    } catch (error) {
      new Notice(t("notebooks.notice.galleryUnreadable", { reason: errorMessage(error) }), 8000);
      return false;
    }
    // Settles once the gallery is closed: true when a paper went into My templates.
    return new Promise<boolean>((resolve) => {
      let installing: Promise<boolean> | null = null;
      new TemplateGalleryModal(
        this.app,
        entries,
        (entry) => {
          installing = this.installTemplate(entry);
        },
        undefined,
        () => {
          // An install closes the gallery first, then downloads.
          window.setTimeout(() => {
            if (installing) void installing.then(resolve, () => resolve(false));
            else resolve(false);
          }, 0);
        },
        () => void this.openShareTemplate(),
      ).open();
    });
  }

  /** Add a gallery template: a paper to My templates, a notebook as a new notebook. True for a paper added. */
  private async installTemplate(entry: GalleryEntry): Promise<boolean> {
    const progress = new Notice(t("notebooks.notice.templateDownloading", { name: entry.name }), 0);
    try {
      const bytes = (await requestUrl({ url: entry.download })).arrayBuffer;
      // A paper goes into My templates, checked by its bytes there (PDF,
      // PNG, JPEG or WebP only, 40 MB at most); no previews are drawn here.
      if (entry.kind === "paper") {
        const library = new VaultPaperLibrary(
          this.app,
          () => templateFolderFor(this.settings),
          () => undefined,
        );
        const ext = entry.download.split(/[?#]/)[0].split(".").pop() ?? "pdf";
        return await library.addFile(bytes, `${entry.name}.${ext}`);
      }
      const folder = templateFolderFor(this.settings);
      if (!this.app.vault.getFolderByPath(folder)) await this.app.vault.createFolder(folder);
      const name = `${entry.name.replace(/[\\/:*?"<>|#^[\]]+/g, " ").trim() || "Template"}.${TEMPLATE_EXTENSION}`;
      const path = normalizePath(`${folder}/${name}`);
      const existing = this.app.vault.getFileByPath(path);
      if (existing) await this.app.vault.modifyBinary(existing, bytes);
      else await this.app.vault.createBinary(path, bytes);
      this.openImportNotebook(undefined, [{ name, read: () => Promise.resolve(bytes) }]);
      return false;
    } catch (error) {
      new Notice(
        t("notebooks.notice.templateDownloadFailed", { reason: errorMessage(error) }),
        8000,
      );
      return false;
    } finally {
      progress.hide();
    }
  }

  /** Whether the vault holds any notebook or page yet. */
  private hasNotebooks(): boolean {
    return this.app.vault.getMarkdownFiles().some((file) => this.isInkFile(file));
  }

  /** The welcome: the tour, the importer, or a new notebook (welcome-modal.ts). */
  showWelcome(): void {
    new WelcomeModal(this.app, {
      openTour: () => void this.openWelcomeTour(),
      importNotebooks: () => this.openImportNotebook(),
      openHome: () => void this.openLibrary(),
      simpleLook: () => this.settings.simpleLook,
      setSimpleLook: (on) => this.setSimpleLook(on),
    }).open();
  }

  /** The welcome notebook: the one already in the vault, or a new one in the default folder. */
  async openWelcomeTour(): Promise<void> {
    const name = `${WELCOME_TITLE}${NOTEBOOK_FILE_SUFFIX}`;
    const existing = this.app.vault.getMarkdownFiles().find((file) => file.name === name);
    if (existing) {
      const tab = this.app.workspace.getLeaf(false);
      await tab.setViewState({ type: VIEW_TYPE_INK, active: true, state: { file: existing.path } });
      await this.app.workspace.revealLeaf(tab);
      return;
    }
    const folder = normalizeFolder(this.newNotebookFolder());
    const stickers = await this.saveWelcomeStickers(joinVaultPath(folder, name));
    await this.createNotebook(
      WELCOME_TITLE,
      { ...DEFAULT_NOTEBOOK_CHOICES },
      folder,
      (heading, attachments) => buildWelcomeNotebook(heading, attachments, stickers),
      // The tour's only files of its own are its stickers: no folder for it.
      false,
    );
  }

  /**
   * The welcome tour's stickers and toolbar picture, saved where a picture
   * added to a note at `notePath` would go. One that cannot be saved is left
   * off its page (the toolbar page then draws the bar by hand).
   */
  private async saveWelcomeStickers(notePath: string): Promise<StickerPaths> {
    const paths: Record<string, string> = {};
    // The toolbar's picture is drawn with Obsidian's own icons, as the bar shows them.
    const icon = (id: string): string | null => getIcon(id)?.innerHTML ?? null;
    for (const { key, name, svg } of welcomeStickerFiles(icon)) {
      try {
        const bytes = new TextEncoder().encode(svg).buffer;
        const prepared = { bytes, mime: "image/svg+xml", ext: "svg", width: 0, height: 0 };
        paths[key] = (await saveImageAttachment(this.app, prepared, name, notePath)).path;
      } catch (error) {
        console.warn(`FineNotes: could not save the welcome sticker ${name}`, error);
      }
    }
    return paths;
  }

  /**
   * The "New notebook" dialog, preset with the last choices and the default
   * folder. It opens as a notebook unless asked for a board, whatever was made last.
   */
  openNewNotebookDialog(folder?: string, kind: NotebookType = "notebook"): void {
    // My templates' previews: a PDF cache of the dialog's own, let go when it closes.
    const cache = new PdfBackdropCache(this.app);
    const painter = new VaultBackdropRenderer(cache);
    painter.setDeviceScale(thumbnailRasterScale(window.devicePixelRatio || 1));
    const library = this.paperLibrary((canvas, backdrop, geometry, cssWidth) => {
      const page: Page = {
        id: "paper",
        kind: "ink",
        geometry,
        backdrop,
        strokes: [],
        images: [],
        textBoxes: [],
      };
      renderPageThumbnail(canvas, page, painter, cssWidth, window.devicePixelRatio || 1, {
        usePressure: false,
        highlighterAlpha: this.settings.highlighterAlpha,
      });
    });
    const modal = new NewNotebookModal(this.app, {
      choices: dialogChoices(this.settings.lastNotebookChoices, kind),
      template: parseNotebookTemplate(this.settings.lastNotebookTemplate),
      // A folder given (the file list's right-click, a link) is stepped out
      // of a notebook's own folder too, so the chip shows where it will go.
      folder: folder === undefined ? this.newNotebookFolder() : this.outsideNotebook(folder),
      placeFolder: (picked) => this.outsideNotebook(picked),
      papers: library,
      myCovers: this,
      onClosed: () => cache.destroy(),
      onImport: (folder) => this.openImportNotebook(folder),
      onImportPdf: ({ title, choices, folder }, source) => {
        this.settings.lastNotebookChoices = { ...choices };
        void this.saveSettings();
        const name = source.file.name.replace(/\.pdf$/i, "");
        const read = (): Promise<ArrayBuffer> =>
          source.kind === "vault"
            ? this.app.vault.readBinary(source.file)
            : source.file.arrayBuffer();
        void this.createNotebookFromPdfBytes(
          title.trim() || name,
          { ...choices, type: "notebook" },
          folder,
          read,
          source.kind === "vault" ? source.file.path : { name },
          true,
          true,
        ).then((made) => this.libraryAi.cameFromPdf(made));
      },
      onCreate: ({ title, choices, folder, template, coverPicture }) => {
        this.settings.lastNotebookChoices = { ...choices };
        // A board takes no template: the notebook's last one stays remembered.
        if (choices.type !== "endless") {
          this.settings.lastNotebookTemplate = template
            ? { path: template.path, page: template.page }
            : null;
        }
        void this.saveSettings();
        if (template)
          void this.createNotebookFromTemplate(
            title,
            choices,
            folder,
            template,
            library,
            true,
            coverPicture,
          );
        else
          void this.createNotebook(
            title,
            choices,
            folder,
            undefined,
            undefined,
            true,
            coverPicture,
          );
      },
    });
    cache.onReady = (path) => modal.paperReady(path);
    modal.open();
  }

  /**
   * The dialog's last choices without the dialog: the template it made a
   * notebook of last time while that is still in My templates, else the paper.
   * Always a notebook, even right after a board.
   */
  private async createNotebookWithLastSettings(
    title = "",
    open = true,
    /** Choices that override the remembered ones (no cover for a notebook embedded in a note). */
    override: Partial<NotebookChoices> = {},
  ): Promise<TFile | null> {
    const choices = { ...dialogChoices(this.settings.lastNotebookChoices), ...override };
    const remembered = parseNotebookTemplate(this.settings.lastNotebookTemplate);
    if (remembered) {
      const library = this.paperLibrary();
      const entries = await library.list().catch(() => []);
      const entry = entries.find((e) => e.path === remembered.path && e.page === remembered.page);
      if (entry) {
        return this.createNotebookFromTemplate(
          title,
          choices,
          this.newNotebookFolder(),
          entry,
          library,
          open,
        );
      }
    }
    return this.createNotebook(title, choices, undefined, undefined, undefined, open);
  }

  /** The way pages run, as just chosen in a notebook: new notebooks start the same way. */
  rememberScrollDirection(scroll: ScrollDirection): void {
    this.settings.lastNotebookChoices = {
      ...parseNotebookChoices(this.settings.lastNotebookChoices),
      scroll,
    };
    void this.saveSettings();
  }

  /**
   * "Insert a new notebook here" (FineNotes discussion #167): a notebook made
   * with the last settings but no cover, named after the note, embedded at the cursor as
   * `![[…]]` (Obsidian's own link format, so it follows the user's settings),
   * then opened in this tab, so Back returns to the note. The embed shows its
   * pages and repaints as the notebook is written in.
   */
  private async insertNewNotebook(editor: Editor, note: TFile): Promise<void> {
    // No cover: the notebook is read inside the note, where a cover is a page of nothing.
    const file = await this.createNotebookWithLastSettings(note.basename, false, { cover: "none" });
    if (!file) return;
    const link = this.app.fileManager.generateMarkdownLink(file, note.path);
    const from = editor.getCursor("from");
    const to = editor.getCursor("to");
    editor.replaceSelection(
      embedInsertion(
        link,
        editor.getLine(from.line).slice(0, from.ch),
        editor.getLine(to.line).slice(to.ch),
        from.line > 0 ? editor.getLine(from.line - 1) : "",
        to.line < editor.lastLine() ? editor.getLine(to.line + 1) : "",
      ),
    );
    // This tab, so Back (and the iPad's swipe back) returns to the note.
    await this.app.workspace
      .getLeaf(false)
      .setViewState({ type: VIEW_TYPE_INK, active: true, state: { file: file.path } });
  }

  /** My templates, painting previews with `paint`, and with the community gallery. */
  private paperLibrary(
    paint: ConstructorParameters<typeof VaultPaperLibrary>[2] = () => undefined,
  ): VaultPaperLibrary {
    return new VaultPaperLibrary(
      this.app,
      () => templateFolderFor(this.settings),
      paint,
      () => this.openTemplateGallery(),
      (path) => void this.openShareTemplate(path),
    );
  }

  /**
   * "Share…": one of My templates to the community gallery. The share
   * dialog asks for its details, then GitHub's submission form opens filled
   * in, and a notice says which file to attach there.
   */
  async openShareTemplate(initial?: string): Promise<void> {
    // A designed paper is not a file the gallery takes.
    const entries = (await this.paperLibrary().list()).filter((entry) => !entry.design);
    const counts = new Map<string, number>();
    for (const entry of entries) counts.set(entry.path, (counts.get(entry.path) ?? 0) + 1);
    const templates = [...counts].map(([path, pages]) => ({ path, name: paperName(path), pages }));
    const saved: unknown = this.app.loadLocalStorage(SHARE_AUTHOR_KEY);
    new ShareTemplateModal(
      this.app,
      templates,
      initial,
      (url, template, author) => {
        this.app.saveLocalStorage(SHARE_AUTHOR_KEY, author);
        window.open(url);
        new Notice(t("notebooks.notice.shareForm", { path: template.path }), 20000);
      },
      typeof saved === "string" ? saved : "",
    ).open();
  }

  /**
   * A new notebook made of a template from My templates: the cover chosen,
   * then every page of the template's PDF, which is copied beside the
   * notebook first (a notebook keeps its own files, Joost 2026-10-17), so its
   * links work and deleting the template never blanks it.
   */
  private async createNotebookFromTemplate(
    title: string,
    choices: NotebookChoices,
    folder: string,
    template: PaperEntry,
    library: VaultPaperLibrary,
    open = true,
    coverPicture?: CoverPictureChoice,
  ): Promise<TFile | null> {
    const ownFolder = this.settings.notebookOwnFolder;
    // A designed paper: the cover chosen, then a page of it; no file to copy.
    const design = template.design;
    if (design) {
      return this.createNotebook(
        title,
        choices,
        folder,
        (heading, attachments) => buildDesignedNotebook(choices, heading, attachments, design),
        ownFolder,
        open,
        coverPicture,
      );
    }
    const source = this.app.vault.getFileByPath(template.path);
    if (!source) {
      new Notice(t("notebooks.notice.templateGone"));
      return null;
    }
    const sizes = (await library.list())
      .filter((entry) => entry.path === template.path)
      .sort((a, b) => a.page - b.page)
      .map(({ width, height }) => ({ width, height }));
    const bytes = await this.app.vault.readBinary(source);
    return this.createNotebook(
      title,
      choices,
      folder,
      async (heading, attachments, home) => {
        const dir = attachments?.images ?? home;
        if (dir && !this.app.vault.getFolderByPath(dir)) {
          await this.app.vault.createFolder(dir).catch(() => undefined);
        }
        const stem = `${PAPER_COPY_PREFIX}${paperName(template.path)}`;
        let path = normalizePath(joinVaultPath(dir, `${stem}.pdf`));
        for (let n = 2; this.app.vault.getAbstractFileByPath(path); n++) {
          path = normalizePath(joinVaultPath(dir, `${stem} ${n}.pdf`));
        }
        await this.app.vault.createBinary(path, bytes);
        return buildPdfNotebook(choices, heading, attachments, path, sizes, true);
      },
      ownFolder,
      open,
      coverPicture,
    );
  }

  /**
   * A notebook kept as one file per page per device moved (#274): its page
   * folder follows, exactly (`movePagesFolder`). Its id is in its file.
   */
  private async followPagesFolder(file: TAbstractFile, oldPath: string): Promise<void> {
    if (!(file instanceof TFile) || !this.isInkFile(file)) return;
    try {
      const id = notebookIdOfText(await this.app.vault.cachedRead(file));
      if (id !== null) await movePagesFolder(this.app, oldPath, file.path, id);
    } catch (error) {
      console.error("FineNotes: could not follow a notebook's pages", error);
    }
  }

  /**
   * The library's stars, hidden items and folder looks follow a file or folder renamed or
   * moved to `to`, and go with one deleted (no `to`). Here rather than in
   * the library, so they follow while Home is closed too.
   */
  private libraryPathChanged(from: string, to?: string): void {
    const { libraryStars: stars, libraryHidden: hidden, libraryFolders: styles } = this.settings;
    const follow = (paths: string[]): string[] =>
      to === undefined ? dropPaths(paths, from) : movePaths(paths, from, to);
    const nextStars = follow(stars);
    const nextHidden = follow(hidden);
    const nextStyles = to === undefined ? dropStyles(styles, from) : moveStyles(styles, from, to);
    const names = exportNamesOf(this.settings.exportNames);
    const nextNames = movePdfNames(names, from, to);
    // A notebook's writing guides go where it goes.
    const guides = JSON.stringify(this.settings.writingGuideNotebooks ?? {});
    const nextGuides = moveGuidePaths(this.settings.writingGuideNotebooks, from, to);
    const guidesChanged = JSON.stringify(nextGuides) !== guides;
    const same = (a: string[], b: string[]): boolean =>
      a.length === b.length && a.every((p, i) => p === b[i]);
    const stylesChanged = JSON.stringify(nextStyles) !== JSON.stringify(styles);
    const namesChanged = JSON.stringify(nextNames) !== JSON.stringify(names);
    if (
      same(nextStars, stars) &&
      same(nextHidden, hidden) &&
      !stylesChanged &&
      !namesChanged &&
      !guidesChanged
    )
      return;
    this.settings.writingGuideNotebooks = nextGuides;
    this.settings.libraryStars = nextStars;
    this.settings.libraryHidden = nextHidden;
    this.settings.libraryFolders = nextStyles;
    this.settings.exportNames = { ...nextNames };
    void this.saveSettings();
  }

  /**
   * The setting's folder, or the active file's (the behaviour before the
   * setting existed); out of a notebook's own folder either way.
   */
  private newNotebookFolder(): string {
    const parent = this.app.workspace.getActiveFile()?.parent;
    const active = parent && !parent.isRoot() ? parent.path : "";
    return this.outsideNotebook(targetFolder(this.settings.newNotebookFolder, active));
  }

  /**
   * `folder`, or the folder the notebook lives in when `folder` is a
   * notebook's own folder or one of its folders for files: a new notebook
   * never goes in another's (discussion #43, where the active notebook's
   * folder was the default). Whether the explorer shows such folders as
   * notebooks does not matter: the folder is the notebook's either way.
   */
  private outsideNotebook(folder: string): string {
    return outsideNotebookFolder(normalizeFolder(folder), (path) => {
      const dir = this.app.vault.getFolderByPath(path);
      if (!dir) return false;
      const entries = dir.children.map((child) => ({
        name: child.name,
        folder: child instanceof TFolder,
      }));
      return isNotebookOwnFolder(dir.name, entries);
    });
  }

  /**
   * Write `<folder>/<title>.notebook.md` (`.page.md` for a single page) — a
   * unique, sanitised name, the folder
   * created if it does not exist — and open it. With the "own folder" setting
   * it is `<folder>/<title>/<title>.notebook.md` beside `Images/`,
   * `Recordings/`, `Transcripts/`, `AI chats/` and `Exports/`, where those
   * then go (`ownFolder`, the setting unless given). `folder` undefined
   * means the default one.
   */
  async createNotebook(
    title: string,
    choices: NotebookChoices,
    folder?: string,
    /** The notebook, given its title, its own folders and the folder it is made in. */
    build: (
      heading: string,
      attachments: AttachmentFolders | undefined,
      folder: string,
    ) => InkDocument | Promise<InkDocument> = (heading, attachments) =>
      buildNewDocument(choices, heading, attachments),
    ownFolder = this.settings.notebookOwnFolder,
    /** Open it in the current tab; false leaves the view where it is. */
    open = true,
    /** A picture for its cover, saved beside it (`cover-picture-pick.ts`). */
    coverPicture?: CoverPictureChoice,
  ): Promise<TFile | null> {
    const dir = this.outsideNotebook(folder ?? this.newNotebookFolder());
    try {
      const parent = dir ? this.app.vault.getFolderByPath(dir) : this.app.vault.getRoot();
      const taken = new Set(parent?.children.map((child) => child.name) ?? []);
      const paths = notebookPaths(dir, title, choices.type, ownFolder, taken);
      for (const path of paths.folders) {
        if (!this.app.vault.getFolderByPath(path)) await this.app.vault.createFolder(path);
      }
      const name = paths.fileName;
      const heading = cleanTitle(title) || stripInkSuffix(name);
      const doc = await build(heading, paths.attachments, paths.folder);
      if (choices.type === "notebook" && choices.scroll === "horizontal") {
        doc.scroll = "horizontal";
      }
      // Made in one file per page per device (#274) from the start.
      const body = newNoteBody(heading, new Date().toISOString());
      const notePath = normalizePath(joinVaultPath(paths.folder, name));
      const id = pagesIdFor(this.app, notePath);
      const file = await this.app.vault.create(notePath, devicePagesNotebookText(body, doc, id));
      // Saved once the notebook exists, so the vault's attachment setting can place the picture.
      const folder = paths.attachments?.images;
      const coverPath =
        coverPicture && (await applyCoverPicture(this.app, doc, coverPicture, notePath, folder));
      if (coverPath) {
        await this.app.vault.modify(file, devicePagesNotebookText(body, doc, id));
        rememberMyCover(this, coverPath);
      }
      if (choices.type === "endless") this.noteBoard(file.path, true);
      if (!open) return file;
      // Straight into the notebook view, in the current tab, focused; made
      // from Home it gets a tab of its own, so Home stays where it is.
      const fromHome =
        this.app.workspace.getMostRecentLeaf()?.view.getViewType() === VIEW_TYPE_LIBRARY;
      const tab = this.app.workspace.getLeaf(fromHome ? "tab" : false);
      if (fromHome) unstackTabsOf(tab);
      await tab.setViewState({ type: VIEW_TYPE_INK, active: true, state: { file: file.path } });
      await this.app.workspace.revealLeaf(tab);
      return file;
    } catch (error) {
      new Notice(t("notebooks.notice.createFailed", { reason: errorMessage(error) }), 8000);
      return null;
    }
  }

  /**
   * A new text note (`Untitled.note.md`, named after its title once it has
   * one) in `folder`, opened ready to type. Made from Home it gets a tab of
   * its own, as a notebook does.
   */
  async createTextNote(folder?: string): Promise<TFile | null> {
    const dir = this.outsideNotebook(folder ?? this.newNotebookFolder());
    try {
      if (dir && !this.app.vault.getFolderByPath(dir)) await this.app.vault.createFolder(dir);
      const name = freeNoteName(t("notebooks.note.untitled"), (candidate) =>
        Boolean(this.app.vault.getAbstractFileByPath(normalizePath(joinVaultPath(dir, candidate)))),
      );
      let sequence = 0;
      const file = await this.app.vault.create(
        normalizePath(joinVaultPath(dir, name)),
        newNoteFile(new Date().toISOString(), () => `b${++sequence}`),
      );
      const fromHome =
        this.app.workspace.getMostRecentLeaf()?.view.getViewType() === VIEW_TYPE_LIBRARY;
      const tab = this.app.workspace.getLeaf(fromHome ? "tab" : false);
      if (fromHome) unstackTabsOf(tab);
      await tab.setViewState({ type: VIEW_TYPE_NOTE, active: true, state: { file: file.path } });
      await this.app.workspace.revealLeaf(tab);
      return file;
    } catch (error) {
      new Notice(t("notebooks.notice.createFailed", { reason: errorMessage(error) }), 8000);
      return null;
    }
  }

  // --- Pages sent to another notebook (FineNotes#33) ---------------------------

  /**
   * Every notebook pages could be sent to: not a single page, not a practice
   * set, and not a board this device has seen (a board is a `.notebook.md`
   * too, and only its file's ink says so).
   */
  transferTargets(): TransferTarget[] {
    const boards = this.knownBoards();
    return this.app.vault
      .getMarkdownFiles()
      .filter((file) => {
        const name = file.name.toLowerCase();
        return (
          this.isInkFile(file) &&
          !name.endsWith(SINGLE_PAGE_FILE_SUFFIX) &&
          !name.endsWith(PRACTICE_FILE_SUFFIX) &&
          !boards.has(file.path)
        );
      })
      .map((file) => ({
        path: file.path,
        title: stripInkSuffix(file.name),
        mtime: file.stat.mtime,
      }));
  }

  /** {@link BOARDS_KEY}, read once. */
  private boards: Set<string> | null = null;

  /** The paths of the boards this device has opened or made (vault-scoped local storage). */
  knownBoards(): ReadonlySet<string> {
    if (!this.boards) {
      const raw: unknown = this.app.loadLocalStorage(BOARDS_KEY);
      let list: unknown = [];
      try {
        list = typeof raw === "string" ? JSON.parse(raw) : [];
      } catch {
        // Unreadable: start again; opening a board adds it back.
      }
      this.boards = new Set(
        Array.isArray(list) ? list.filter((p): p is string => typeof p === "string") : [],
      );
    }
    return this.boards;
  }

  /** Whether the notebook at `path` is a board, as a view or a new file just showed. */
  noteBoard(path: string, board: boolean): void {
    const boards = this.knownBoards() as Set<string>;
    if (!path || boards.has(path) === board) return;
    if (board) boards.add(path);
    else boards.delete(path);
    this.app.saveLocalStorage(BOARDS_KEY, JSON.stringify([...boards]));
  }

  /**
   * "Keep beside notebook…" on a PDF: pick a notebook, open it (or the tab
   * it is open in), and keep the PDF beside its notes, shown as its tab.
   */
  keepPdfBesideNotebook(pdf: TFile): void {
    new NotebookPickModal(
      this.app,
      this.transferTargets(),
      this.recentTransferTargets(),
      (target) => void this.openBeside(target.path, pdf.path),
    ).open();
  }

  private async openBeside(notebookPath: string, pdfPath: string): Promise<void> {
    const file = this.app.vault.getFileByPath(notebookPath);
    if (!file) return;
    let view = this.openNotebooks().find((open) => open.file?.path === notebookPath);
    if (!view) {
      const leaf = this.app.workspace.getLeaf(false);
      await leaf.openFile(file);
      view = leaf.view instanceof InkView ? leaf.view : undefined;
    } else {
      this.app.workspace.setActiveLeaf(view.leaf, { focus: true });
    }
    if (view) await view.keepPdfBeside(pdfPath);
  }

  /** The notebooks pages went to last, most recent first (kept on this device). */
  recentTransferTargets(): string[] {
    const raw: unknown = this.app.loadLocalStorage(RECENT_TARGETS_KEY);
    if (typeof raw !== "string") return [];
    try {
      const list: unknown = JSON.parse(raw);
      return Array.isArray(list) ? list.filter((p): p is string => typeof p === "string") : [];
    } catch {
      return [];
    }
  }

  rememberTransferTarget(path: string): void {
    const next = rememberTarget(this.recentTransferTargets(), path);
    this.app.saveLocalStorage(RECENT_TARGETS_KEY, JSON.stringify(next));
  }

  /**
   * Add copies of `pages` to the end of the notebook at `path`: through its
   * view when it is open (so the view keeps owning the file), else by
   * rewriting the file. A string comes back when it cannot be done.
   */
  async sendPages(path: string, pages: readonly Page[]): Promise<TransferReceipt | string> {
    const file = this.app.vault.getFileByPath(path);
    if (!file) return "that notebook is gone.";
    const title = stripInkSuffix(file.name);
    const view = this.openNotebooks().find((open) => open.file?.path === path);
    if (view) {
      const received = view.receivePages(pages);
      return typeof received === "string" ? received : { path, title, undo: received.undo };
    }
    const outcome: { refusal: string | null; added: string[] } = { refusal: null, added: [] };
    try {
      await this.app.vault.process(file, (data) => {
        const parsed = parseInkFile(data, this.settings.paperWidth);
        if (!parsed.doc) {
          outcome.refusal = "that notebook could not be read.";
          return data;
        }
        outcome.refusal = transferRefusal(parsed.doc);
        if (outcome.refusal) return data;
        const command = new ReceivePages(pages);
        command.apply(parsed.doc);
        outcome.added = command.added.map((page) => page.id);
        return buildInkFile(parsed.body, parsed.doc);
      });
    } catch (error) {
      return `could not write to ${title} — ${errorMessage(error)}`;
    }
    if (outcome.refusal) return outcome.refusal;
    const { added } = outcome;
    return {
      path,
      title,
      undo: async () => {
        await this.app.vault.process(file, (data) => {
          const parsed = parseInkFile(data, this.settings.paperWidth);
          if (!parsed.doc || removePagesById(parsed.doc, added) === 0) return data;
          return buildInkFile(parsed.body, parsed.doc);
        });
      },
    };
  }

  /** A new notebook that starts with copies of `pages`, left unopened. */
  async sendPagesToNewNotebook(
    title: string,
    pages: readonly Page[],
  ): Promise<TransferReceipt | string> {
    const choices: NotebookChoices = {
      ...parseNotebookChoices(this.settings.lastNotebookChoices),
      type: "notebook",
      cover: "none",
    };
    const file = await this.createNotebook(
      title || "Moved pages",
      choices,
      undefined,
      (heading, attachments) => {
        const doc = buildNewDocument(choices, heading, attachments);
        const copies = prepareTransfer(pages, { ...doc, pages: [] });
        if (copies.length > 0) {
          doc.pages = copies;
          doc.view.width = copies[0].geometry.width;
        }
        return doc;
      },
      this.settings.notebookOwnFolder,
      false,
    );
    if (!file) return "the new notebook could not be made.";
    return {
      path: file.path,
      title: stripInkSuffix(file.name),
      undo: async () => {
        await this.app.fileManager.trashFile(file);
      },
    };
  }

  /**
   * Practice set `set` as a new `.practice.md` file in FineNotes
   * assets/Handwriting sheets, opened at its cover. Sheets made elsewhere before
   * 2.6 stay where they are: learning finds them anywhere in the vault.
   * `only`: the symbol sheet's lines to write, when not all of them;
   * `drawn`: a drawn sheet's lines (`DRAWN_SET`).
   */
  async createPracticeFile(
    set: number,
    only?: readonly number[],
    drawn?: DrawnSheet,
  ): Promise<TFile | null> {
    const dir = HANDWRITING_FOLDER;
    try {
      if (dir && !this.app.vault.getFolderByPath(dir)) await this.app.vault.createFolder(dir);
      const parent = dir ? this.app.vault.getFolderByPath(dir) : this.app.vault.getRoot();
      const taken = new Set(parent?.children.map((child) => child.name) ?? []);
      const base = isSymbolSet(set)
        ? "Symbol practice"
        : drawn
          ? `Practice sheet ${drawn.sheet}`
          : `Handwriting practice ${set}`;
      const name = uniqueFileName(base, PRACTICE_FILE_SUFFIX, taken);
      const geometry = { ...DEFAULT_PAGE_GEOMETRY, width: this.settings.paperWidth };
      const content = buildInkFile(
        newNoteBody(stripInkSuffix(name), new Date().toISOString()),
        drawn
          ? buildDrawnFile(geometry, drawn.lines, drawn.draw, drawn.sheet)
          : buildPracticeFile(set, geometry, only),
      );
      const file = await this.app.vault.create(normalizePath(joinVaultPath(dir, name)), content);
      const tab = this.app.workspace.getLeaf(false);
      await tab.setViewState({ type: VIEW_TYPE_INK, active: true, state: { file: file.path } });
      await this.app.workspace.revealLeaf(tab);
      return file;
    } catch (error) {
      new Notice(t("notebooks.notice.practiceFailed", { reason: errorMessage(error) }), 8000);
      return null;
    }
  }

  /**
   * A new notebook beside `pdf` whose pages are the PDF's pages (#14), with
   * the last notebook choices for size and folder layout. The PDF is only
   * read: it stays where it is, and the notebook follows it if it moves.
   */
  async createNotebookFromPdf(pdf: TFile, open = true, ask = false): Promise<TFile | null> {
    const folder = pdf.parent && !pdf.parent.isRoot() ? pdf.parent.path : "";
    return this.createNotebookFromPdfBytes(
      pdf.basename,
      this.pdfNotebookChoices(),
      folder,
      () => this.app.vault.readBinary(pdf),
      pdf.path,
      open,
      ask,
    );
  }

  /**
   * A new notebook with a picture on its first page (Home › New › Add image),
   * made with the last notebook choices; the picture is prepared as an
   * inserted one is and saved beside the notebook's attachments.
   */
  private async createNotebookFromImage(file: File, folder: string): Promise<void> {
    const choices = this.pdfNotebookChoices();
    let prepared: Awaited<ReturnType<typeof prepareImageBytes>>;
    try {
      prepared = await prepareImageBytes(await file.arrayBuffer(), file.type);
    } catch (error) {
      new Notice(t("notebooks.home.imageUnreadable", { reason: errorMessage(error) }), 8000);
      return;
    }
    const name = file.name.replace(/\.[^.]+$/, "");
    await this.createNotebook(
      name,
      choices,
      folder,
      async (heading, attachments, home) => {
        const dir = attachments?.images ?? home;
        if (dir && !this.app.vault.getFolderByPath(dir)) {
          await this.app.vault.createFolder(dir).catch(() => undefined);
        }
        const stem = sanitizeFileName(name) || t("notebooks.home.pictureName");
        let path = normalizePath(joinVaultPath(dir, `${stem}.${prepared.ext}`));
        for (let n = 2; this.app.vault.getAbstractFileByPath(path); n++) {
          path = normalizePath(joinVaultPath(dir, `${stem} ${n}.${prepared.ext}`));
        }
        await this.app.vault.createBinary(path, prepared.bytes);
        return buildImageNotebook(choices, heading, attachments, path, {
          width: prepared.width,
          height: prepared.height,
        });
      },
      this.settings.notebookOwnFolder,
      true,
    );
  }

  /** The last notebook choices, as a notebook (a PDF's pages are never a single page). */
  private pdfNotebookChoices(): NotebookChoices {
    return { ...parseNotebookChoices(this.settings.lastNotebookChoices), type: "notebook" };
  }

  /**
   * A new notebook whose pages are a PDF's. `pdf` is the vault path of a PDF
   * already in the vault, which the notebook reads where it is; or the name of
   * one from the device, whose bytes are saved beside the notebook first (a
   * notebook keeps its own files); or a vault PDF to `move` in beside it (the
   * inbox's). `folder` undefined is the new-notebook folder. The notebook, or
   * `null` when none was made. `ask`: first the Import PDF dialog in its
   * new-notebook form (pages, room for notes); the inbox and links never ask.
   */
  private async createNotebookFromPdfBytes(
    title: string,
    choices: NotebookChoices,
    folder: string | undefined,
    read: () => Promise<ArrayBuffer>,
    pdf: string | { name: string } | { move: TFile },
    open = true,
    ask = false,
  ): Promise<TFile | null> {
    const progress = new Notice(t("notebooks.notice.readingPdf"), 0);
    let sizes: Array<{ width: number; height: number }>;
    let bytes: ArrayBuffer;
    try {
      bytes = await read();
      // pdf.js may take the buffer it is given: measure a copy, keep the original.
      // A notebook made by hand asks again for a PDF whose dialog was cancelled.
      pdfPasswords.askAgain(pdfLabel(pdf));
      sizes = await measurePdfPages(bytes.slice(0), pdfLabel(pdf));
    } catch (error) {
      new Notice(t("notebooks.notice.pdfUnreadable", { reason: errorMessage(error) }), 8000);
      return null;
    } finally {
      progress.hide();
    }
    if (sizes.length === 0) {
      new Notice(t("notebooks.notice.pdfEmpty"));
      return null;
    }
    const chosen = ask
      ? await askPdfNotebook(this.app, {
          name: title,
          bytes,
          sizes,
          choices,
        })
      : {};
    if (!chosen) return null;
    // The PDF's own outline becomes the notebook's contents (discussion #185).
    const outline = await readPdfOutline(bytes, pdfLabel(pdf));
    let outlined = 0;
    const withOutline = (doc: InkDocument, path: string): InkDocument => {
      const contents = outlineContents(doc, path, outline);
      outlined = addedEntries(contents);
      if (outlined > 0) new SetPagesContents(contents, t("view.contents.fromPdf")).apply(doc);
      return doc;
    };
    const made = await this.makePdfNotebook(
      title,
      choices,
      folder,
      pdf,
      bytes,
      sizes,
      open,
      withOutline,
      chosen,
    );
    if (made && outlined > 0) {
      const view = this.app.workspace
        .getLeavesOfType(VIEW_TYPE_INK)
        .map((leaf) => leaf.view)
        .find((view): view is InkView => view instanceof InkView && view.file?.path === made.path);
      // Undo needs the open notebook; one made without opening keeps its contents.
      view?.offerPdfContentsUndo(outlined);
    }
    return made;
  }

  /** `createNotebookFromPdfBytes`' notebook itself, `shape` adding to the built document. */
  private makePdfNotebook(
    title: string,
    choices: NotebookChoices,
    folder: string | undefined,
    pdf: string | { name: string } | { move: TFile },
    bytes: ArrayBuffer,
    sizes: Array<{ width: number; height: number }>,
    open: boolean,
    shape: (doc: InkDocument, path: string) => InkDocument,
    chosen: Partial<PdfNotebookPick> = {},
  ): Promise<TFile | null> {
    const ownFolder = this.settings.notebookOwnFolder;
    if (typeof pdf === "string") {
      return this.createNotebook(
        title,
        choices,
        folder,
        (heading, attachments) =>
          shape(buildPdfNotebook(choices, heading, attachments, pdf, sizes, false, chosen), pdf),
        ownFolder,
        open,
      );
    }
    return this.createNotebook(
      title,
      choices,
      folder,
      async (heading, attachments, home) => {
        const dir = attachments?.images ?? home;
        if (dir && !this.app.vault.getFolderByPath(dir)) {
          await this.app.vault.createFolder(dir).catch(() => undefined);
        }
        const stem = sanitizeFileName("move" in pdf ? pdf.move.basename : pdf.name) || "PDF";
        let path = normalizePath(joinVaultPath(dir, `${stem}.pdf`));
        for (let n = 2; this.app.vault.getAbstractFileByPath(path); n++) {
          path = normalizePath(joinVaultPath(dir, `${stem} ${n}.pdf`));
        }
        if ("move" in pdf) await this.app.fileManager.renameFile(pdf.move, path);
        else await this.app.vault.createBinary(path, bytes);
        return shape(
          buildPdfNotebook(choices, heading, attachments, path, sizes, false, chosen),
          path,
        );
      },
      ownFolder,
      open,
    );
  }

  // --- The FineNotes inbox (inbox.ts) -------------------------------------------

  /** Each inbox PDF's notebook, shared by the folder watcher and a link that names it. */
  private readonly inboxRuns = new InboxRuns<TFile | null>();
  /** Inbox PDFs are read one at a time: each one runs pdf.js over the whole file. */
  private inboxQueue: Promise<unknown> = Promise.resolve();

  /**
   * Make the inbox if it is missing, turn what already waits in it into
   * notebooks, and watch it: a file that arrives (created, or moved in), and
   * a return to the app, since iPadOS may only show Obsidian a file saved by
   * another app once it is in front again.
   */
  private startInbox(): void {
    const arrived = (file: TAbstractFile): void => {
      if (file instanceof TFile && isInboxPdf(file.path)) void this.inboxArrived(file);
    };
    this.registerEvent(this.app.vault.on("create", arrived));
    this.registerEvent(this.app.vault.on("rename", arrived));
    // A plugin built in a test has no document.
    if (typeof document !== "undefined") {
      this.registerDomEvent(document, "visibilitychange", () => {
        if (document.visibilityState === "visible") this.sweepInbox();
      });
    }
    void (async () => {
      if (!this.app.vault.getFolderByPath(INBOX_FOLDER)) {
        await this.app.vault.createFolder(INBOX_FOLDER).catch(() => undefined);
      }
      this.sweepInbox();
    })();
  }

  /** A PDF shared into the vault becomes a notebook in a folder the person picks (view/pdf-share-prompt.ts). */
  private startSharedPdfPrompt(): void {
    new PdfSharePrompt(this, {
      enabled: () => Platform.isMobile && this.settings.promptForSharedPdfs,
      importPdf: (pdf, folder) =>
        this.createNotebookFromPdfBytes(
          pdf.basename,
          this.pdfNotebookChoices(),
          folder,
          () => this.app.vault.readBinary(pdf),
          { move: pdf },
        ),
    }).start();
  }

  private sweepInbox(): void {
    for (const file of this.app.vault.getFolderByPath(INBOX_FOLDER)?.children ?? []) {
      if (file instanceof TFile && isInboxPdf(file.path)) void this.inboxArrived(file);
    }
  }

  /**
   * The notebook an inbox PDF becomes: made in the new-notebook folder (the
   * root when none is set), with the PDF moved in beside it, so the inbox is
   * empty again. Started once, however many times the PDF is seen.
   */
  private importInbox(pdf: TFile): Promise<TFile | null> {
    return this.inboxRuns.run(pdf.path, () => {
      const run = this.inboxQueue.then(() =>
        // Gone meanwhile (the user moved it, or another run took it): nothing to do.
        this.app.vault.getFileByPath(pdf.path) === pdf
          ? this.createNotebookFromPdfBytes(
              pdf.basename,
              this.pdfNotebookChoices(),
              // The new-notebook folder, or the root: not the folder of
              // whatever happens to be open, which an arrival knows nothing of.
              targetFolder(this.settings.newNotebookFolder, ""),
              () => this.app.vault.readBinary(pdf),
              { move: pdf },
              false,
            )
          : null,
      );
      this.inboxQueue = run.catch(() => undefined);
      return run;
    });
  }

  /**
   * A PDF that turned up in the inbox by itself. A link that named it opens
   * its notebook; otherwise a notice says it is there, without leaving the
   * page being written on.
   */
  private async inboxArrived(pdf: TFile): Promise<void> {
    const path = pdf.path;
    const notebook = await this.importInbox(pdf);
    if (!notebook) return;
    // A link usually lands with the file or just after it: give it a moment.
    await new Promise((resolve) => window.setTimeout(resolve, INBOX_LINK_GRACE_MS));
    if (this.inboxRuns.claimed(path)) return;
    const notice = new Notice(
      t("notebooks.notice.notebookReady", { name: stripInkSuffix(notebook.name) }),
      8000,
    );
    notice.messageEl.addEventListener("click", () => void this.showNotebook(notebook));
  }

  /** Open `file` as a notebook in the current tab. */
  private async showNotebook(file: TFile): Promise<void> {
    const tab = this.app.workspace.getLeaf(false);
    await tab.setViewState({ type: VIEW_TYPE_INK, active: true, state: { file: file.path } });
    await this.app.workspace.revealLeaf(tab);
  }

  /**
   * The notebook a `do=pdf` link asks for. The inbox may have taken the PDF
   * already, or take it while the link waits for the file to show up; then
   * the link opens what the inbox made. A PDF anywhere else becomes a
   * notebook beside it, as "New notebook from PDF" does.
   */
  private async notebookForPdfLink(file: string): Promise<TFile | null> {
    const known = this.inboxRuns.claim(file);
    if (known) return known;
    const pdf = await this.waitForPdf(file);
    if (!pdf) return null;
    const meanwhile = this.inboxRuns.claim(file);
    if (meanwhile) return meanwhile;
    if (isInboxPdf(pdf.path)) {
      const run = this.importInbox(pdf);
      // Ours to open: the watcher, which sees it too, stays quiet.
      return this.inboxRuns.claim(pdf.path) ?? run;
    }
    return this.createNotebookFromPdf(pdf, false);
  }

  // --- obsidian://finenotes links ------------------------------------------------

  /** An `obsidian://finenotes?…` link tapped inside FineNotes (an Ask answer's handbook link). */
  openFinenotesLink(url: string): void {
    const query = url.slice(url.indexOf("?") + 1);
    const params: Record<string, string> = {};
    for (const [key, value] of new URLSearchParams(query)) params[key] = value;
    void this.handleFinenotesLink(params);
  }

  private async handleFinenotesLink(params: Record<string, string>): Promise<void> {
    const request = parseFinenotesLink(params);
    if (request.do === "new" && !request.last) {
      this.openNewNotebookDialog(request.folder);
    } else if (request.do === "new") {
      await this.createNotebook(
        request.name,
        dialogChoices(this.settings.lastNotebookChoices),
        request.folder,
      );
    } else if (request.do === "pdf") {
      const notebook = await this.notebookForPdfLink(request.file);
      if (notebook) await this.showNotebook(notebook);
    } else if (request.do === "show") {
      const feature = featureById(request.feature);
      if (feature) this.showFeature(feature);
      else new Notice(t("notebooks.features.unknown", { what: request.feature }));
    } else {
      new Notice(t("notebooks.notice.linkUnknown", { what: request.what }));
    }
  }

  /**
   * The vault PDF a link names. A shortcut saves the file and opens the link
   * at once, so Obsidian may not have seen the file yet: look again every
   * half second for up to PDF_LINK_WAIT_MS. When it never shows up, say
   * whether it is on disk at all, which tells "not indexed" from "not there".
   */
  private async waitForPdf(file: string): Promise<TFile | null> {
    const find = (): TFile | null => {
      for (const path of pdfCandidates(file)) {
        const found = this.app.vault.getFileByPath(normalizePath(path));
        if (found) return found;
      }
      const pdfs = this.app.vault
        .getFiles()
        .filter((f) => f.extension.toLowerCase() === "pdf")
        .map((f) => ({ path: f.path, name: f.name, mtime: f.stat.mtime }));
      const byName = pdfByName(file, pdfs);
      return byName ? this.app.vault.getFileByPath(byName) : null;
    };
    let found = find();
    if (found) return found;
    const waiting = new Notice(t("notebooks.notice.waitingForPdf", { file }), 0);
    try {
      const until = Date.now() + PDF_LINK_WAIT_MS;
      while (!found && Date.now() < until) {
        await new Promise((resolve) => window.setTimeout(resolve, 500));
        found = find();
      }
    } finally {
      waiting.hide();
    }
    if (found) return found;
    const onDisk = await Promise.all(
      pdfCandidates(file).map((path) => this.app.vault.adapter.exists(normalizePath(path))),
    );
    new Notice(
      onDisk.some(Boolean)
        ? t("notebooks.notice.pdfNotIndexed", { file })
        : t("notebooks.notice.pdfMissing", { file }),
      10000,
    );
    return null;
  }
}

/** A server of the user's own: a key slot and a consent of its own. */
function isUserEndpoint(slot: KeySlot): boolean {
  return slot !== "groq" && VENDORS[slot].userEndpoint;
}
