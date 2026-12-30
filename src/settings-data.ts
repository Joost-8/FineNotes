/**
 * The plugin's stored settings (`data.json`) and the pure rules around them.
 * No Obsidian and no DOM, so all of it is tested; `settings.ts` draws the tab.
 *
 * Every key below is already in users' vaults. Renaming one, changing what
 * its value means, or reordering `DEFAULT_SETTINGS` (whose order is the order
 * a fresh install writes) changes a file people sync between devices, so
 * `tests/settings/settings-data.test.ts` pins all of it.
 */

import type { SyntheticBackdrop } from "./model/document";
import type { HandwriteBlocks } from "./model/handwrite-blocks";
import type { FolderStyles } from "./model/library-style";
import type { SimplePart } from "./model/simple-mode";
import { LLM_PROVIDER_ID } from "./recognition/llm-request";
import type { AskVaultScope } from "./recognition/vault-context";
import { type ShapeToolStyle } from "./model/shape-style";
import type { LearnedModel, NewGrapeAsked } from "./recognition/hwr/learned-model";
import {
  DEFAULT_ERASER_SIZE,
  DEFAULT_HIGHLIGHTER_ALPHA,
  DEFAULT_PAPER_WIDTH,
  PALETTE,
  SIZES,
} from "./constants";
import {
  DARK_PAPER,
  LIGHT_DESK,
  LIGHT_PAPER,
  type PaperTheme,
  paperTheme,
  withDesk,
} from "./canvas/backdrop";
import { DEFAULT_LASSO_FILTER, type LassoFilter, type LassoMode } from "./canvas/lasso";
import { NEATNESS_DEFAULT } from "./recognition/writer/neatness";
import { DEFAULT_PEN_GESTURES, type PenGestures } from "./ink/pen-gestures";
import type { BarrelAction } from "./input/pen-modifiers";
import type { ExportFormat, ExportMargins } from "./export/export-choice";
import type { FingerTapAction, OneFingerTapAction } from "./input/finger-tap-action";
import type { StylusClickAction } from "./input/stylus-click";
import { type SavedPen, defaultSavedPens } from "./model/saved-pens";
import {
  type BarPreset,
  type ToolbarLayout,
  defaultLayout,
  essentialsLayout,
} from "./view/toolbar-layout";
import { ALL_INK, type EraserFilter } from "./ink/stroke-eraser";
import { DEFAULT_SHAPE_COLOR, parseHexColor } from "./model/colors";
import { DEFAULT_STICKER_FOLDER, DEFAULT_TEMPLATE_FOLDER } from "./model/vault-folders";
import type { AttachmentKind } from "./model/document";
import { DEFAULT_TEXT_STYLE, type TextStyle } from "./model/text-style";
import type { ImageAspect } from "./recognition/ai-image";
import {
  type ImageVendorChoice,
  type TranscribeVendorChoice,
  resolveTranscribeVendor,
} from "./recognition/ai-menu-model";
import type { KeySlot } from "./recognition/audio-request";
import type { SpeechService } from "./audio/online-speech";
import {
  type LlmVendor,
  VENDORS,
  chatCompletionsUrl,
  isPlainHttpUrl,
} from "./recognition/llm-request";
import { MANUAL_PROVIDER_ID } from "./recognition/manual";
import type { EraserMode } from "./view/toolbar";
import {
  type CursorPlatform,
  type PenCursorStyle,
  drawsPenHoverCursor,
  penCursorStyleOf,
} from "./view/pen-cursor";
import { type PenOptionsOnWrite, penOptionsOnWriteOf } from "./view/tool-return";

/** The tools an ink note can open with (`defaultTool`). */
export type ToolId = "pen" | "highlighter" | "eraser" | "select";

/** How pages are shown (`pageAppearance`): light paper, dark pages, or as Obsidian's theme is. */
export type PageAppearance = "light" | "dark" | "system";
/** The desk around the pages: `auto` is the page appearance's own (`PaperTheme.desk`). */
export type DeskChoice = "auto" | "light" | "dark" | "custom";
export type SnapMode = "disabled" | "hold" | "auto";

export interface GoodObsidianSettings {
  // What an ink note starts with. Tool state the toolbar remembers is further down.
  /**
   * When a pen stroke snaps to a shape (Pen gestures › Make shapes): never,
   * after a hold, or on lift too. The one field the code reads; `drawAndHold`
   * and `penAutoShape` only mirror it, for vaults that go back to an older
   * build ({@link storeSnapMode}).
   */
  snapMode: SnapMode;
  /** How curved a stroke may be and still snap, 10 (strict) to 100 (loose); 50 is the tuned default. */
  snapCurvatureThreshold: number;
  /** Mirror of `snapMode !== "disabled"`, read by builds before it. */
  drawAndHold: boolean;
  defaultTool: ToolId;
  /** Extra palette swatches, `#rgb` or `#rrggbb`. */
  customColors: string[];
  defaultColor: string;
  /** The laser pointer's default colour, `#rgb` or `#rrggbb`. */
  laserDefaultColor: string;
  /** Hold laser strokes solid for a moment before fading out together; false fades continuously. */
  laserSustain: boolean;
  defaultSize: number;
  /** The eraser's last mode, kept between sessions. */
  eraserMode: EraserMode;
  /** The eraser's last diameter, in page px. */
  eraserSize: number;
  /** "Erase highlighter only" / "Erase pen only" (0.5). Checked where it is read. */
  eraserFilter: EraserFilter;
  /** Freehand or rectangular lasso (0.5). Checked where it is read. */
  lassoMode: LassoMode;
  /** What the lasso picks up (0.5). May hold anything; checked where it is read. */
  lassoFilter: LassoFilter;
  /** Beautify's neatness slider, 0 (most like the writer's ink) to 1 (neatest); checked where it is read. */
  beautifyNeatness: number;
  /**
   * The lasso takes a stroke when any part of it is inside the loop, as
   * Notability does (the default); off, at least half of it (Goodnotes,
   * `canvas/lasso.ts`). It was `lassoAnyPart`, off by default, in the
   * unreleased PR #59 build: a new key, so a vault that saved that `false`
   * still gets the new default.
   */
  lassoTouches: boolean;
  /** 0–1. The settings tab shows it as a percentage. */
  highlighterAlpha: number;
  paperWidth: number;

  // The "New notebook" dialog (0.5).
  /** Where new notebooks and pages go; empty for the folder of the open note. */
  newNotebookFolder: string;
  /**
   * New notebooks and pages get a folder of their own, named after them,
   * holding the note and the folders its pictures, recordings, transcripts,
   * AI chats and exports go in. The file explorer shows it as the notebook.
   */
  notebookOwnFolder: boolean;
  /** Show New notebook in the file explorer context menu. */
  showNewNotebookInContextMenu: boolean;
  /** Show New notebook beside the file explorer creation buttons. */
  showNewNotebookInExplorer: boolean;
  /**
   * In the file explorer, show a notebook's own folder as the notebook: its
   * file hidden inside, the folder's name opening it, icons on its folders.
   */
  folderNotebooks: boolean;
  /**
   * Offer to make a notebook of a PDF shared into the vault (the share
   * sheet's "Import into vault"): ask which folder, then import it there.
   * Acts on phones and tablets only; the setting itself syncs everywhere.
   */
  promptForSharedPdfs: boolean;
  /**
   * The dialog's last choices (type, cover, paper, size, orientation). May
   * hold anything, so it is only read through `parseNotebookChoices`.
   */
  lastNotebookChoices: unknown;
  /**
   * The My templates entry the dialog made a notebook of last time, or null
   * when it was a paper. Read only through `parseNotebookTemplate`.
   */
  lastNotebookTemplate: unknown;

  recognitionProviderId: string;
  desynchronizedCanvas: boolean;
  /** The input overlay: raw pointer events drawn over the page. */
  debugHud: boolean;
  /**
   * Draw a short tail of the pen's predicted samples ahead of the stroke
   * (FineNotes#287, experimental, off): `ink/predicted-tail.ts`.
   */
  predictInk: boolean;
  /** The iPad Scribble notice is shown once; this says it has been. */
  scribbleNoticeShown: boolean;
  /** The last version whose changes "What's new" has shown. */
  lastSeenVersion: string;
  /** Home's what's-new card counts releases after this version; "" when there is none to show. */
  newsSince: string;
  /**
   * Sponsors joined after this version are new on the card: the version used
   * before the latest update, so a sponsor thanked once is never new again.
   * "" thanks nobody.
   */
  sponsorsSince: string;
  /** Announcements closed on Home (model/home-card.ts), by id: they never come back. */
  announcementsClosed: string[];
  /** Toolbar buttons used since that news came: their dots are gone (tips.ts, `newsControls`). */
  newsDotsUsed: string[];
  /** Read once a day whether a newer FineNotes is out, and mark the gear (update-check.ts). */
  checkForUpdates: boolean;
  /**
   * While one is out, "Update available" pops up under the gear every other
   * day; off, the dot alone says it ("Don't show again").
   */
  updateReminders: boolean;

  // AI with the user's own key.
  /** The vendor that transcribes pages and answers questions. */
  llmVendor: LlmVendor;
  /** Empty for the vendor's default model. */
  llmModel: string;
  /**
   * The model typed for each vendor the user left, so a look at another
   * service and back does not lose it ({@link switchLlmVendor}).
   */
  llmModels: Partial<Record<LlmVendor, string>>;
  /**
   * The model pages are transcribed with, of the same vendor (FineNotes#265);
   * empty for `llmModel`. Ask AI always uses `llmModel`.
   */
  llmTranscribeModel: string;
  /**
   * Tried once when the model is turned down for its rate limit or quota
   * (`model-choice.ts`), for transcription and Ask alike; empty for none.
   */
  llmFallbackModel: string;
  /**
   * Who transcribes pages: the AI service ("same"), or another service with
   * its own key (FineNotes#265). `llmTranscribeModel` is that service's model.
   */
  transcribeVendor: TranscribeVendorChoice;
  /** `llmTranscribeModel` and `llmFallbackModel` of each vendor the user left, as `llmModels`. */
  llmTranscribeModels: Partial<Record<LlmVendor, string>>;
  llmFallbackModels: Partial<Record<LlmVendor, string>>;
  /** With OpenRouter, serve the model only from providers that do not say they compress it. */
  openRouterSkipCompressed: boolean;
  /**
   * Before 0.5, the selected cloud vendor's key in plain text. Loading moves
   * it into the key store (`key-store.ts`) and empties it; a key whose vendor
   * cannot be told stays here.
   */
  llmApiKey: string;
  /** Base URL of the `custom` vendor, an OpenAI-compatible server. */
  llmBaseUrl: string;
  /** Before 0.5, the custom endpoint's key; moved like `llmApiKey`. */
  llmCustomApiKey: string;
  /**
   * Keys per vendor slot, used only where Obsidian has no keychain (before
   * 1.11.4); with one, this stays empty. The `custom` slot's key only ever
   * goes to the custom endpoint.
   */
  apiKeys: Partial<Record<KeySlot, string>>;
  /** "same" makes pictures with the text vendor; otherwise that vendor. */
  imageVendor: ImageVendorChoice;
  /** Empty for the image vendor's default model. */
  imageModel: string;
  /** The shape last picked in "Generate image". */
  imageAspect: ImageAspect;
  /** Not read since every Ask chat is saved (2026-11-22); kept so a stored value loads. On by default. */
  askSaveChats: boolean;
  /** Where Ask opens: a window over the notebook, or a sidebar beside the page. */
  askLayout: "window" | "sidebar";
  /**
   * How search shows its results, in every notebook (#112): the sidebar
   * beside the page, every match a row to step through, or the original
   * list of pages.
   */
  searchLayout: "sidebar" | "original";
  /**
   * How far Ask AI may look for context besides the open notebook
   * (`vault-context.ts`): nowhere, the notebook's folder (the default, so a
   * whole vault is not sent to a cloud service unless someone chooses it), or
   * the whole vault. Read through `askVaultScopeOf`.
   */
  askVaultScope: AskVaultScope;
  /** Ask AI shows what each answer cost, under it. Off by default (Joost, 2026-11-17). */
  askShowCost: boolean;
  /** The user agreed that cloud AI sends their pages off the device. */
  cloudConsentGiven: boolean;
  /** The same agreement, given separately for the custom endpoint. */
  customConsentGiven: boolean;
  /** Ask AI on Home may read the whole vault for a cloud service (`home-ask-consent.ts`). */
  homeCloudConsentGiven: boolean;
  /** The same agreement, given separately for the custom endpoint. */
  homeCustomConsentGiven: boolean;
  /** Transcribe a page by itself once the ink has rested. */
  autoRecognize: boolean;

  // The Text tool (0.5): tool state the pill edits, with no row in the tab.
  /** What a new text box looks like. Checked where it is read. */
  textStyle: TextStyle;
  /** "Pin Text tool": Text stays chosen after a box is done. */
  textToolPinned: boolean;
  /** "Drag to size": dragging with Text sizes the new box; off, boxes fit their text. */
  textDragSize: boolean;
  /** How often the Text tool's hint has been shown. */
  textHintShown: number;
  /** The hint was closed with its ×, and stays away. */
  textHintDismissed: boolean;
  /** Where Make shapes lives was said, at the first pen stroke that snapped. */
  shapeHintShown: boolean;
  /** One line names a faster way after the slow one was used a few times (model/nudges.ts). */
  gestureHints: boolean;
  /** Features taken out of search results with their ×; their tips stay in Tips (feature-index.ts). */
  searchHidden: string[];
  /** Mirror of `snapMode === "auto"`, read by builds before it. */
  penAutoShape: boolean;
  /** Scribble to erase and Circle to lasso (the pen type menu). Checked where it is read. */
  penGestures: PenGestures;
  /** The Shape tool's colour, `#rrggbb`. */
  shapeColor: string;
  /** Cover tape's colour, `#rrggbb` (`model/cover-tape`). Absent: masking tape. */
  tapeColor?: string;
  /** Cover tape's height, page px. Absent: the medium height. */
  tapeHeight?: number;
  /** The tape pill's three heights, each as the slider left it (`tapeHeightsOf`). Checked where read. */
  tapeHeights?: unknown;
  /** How a new cover tape is laid, "straight" or "freehand". Absent: straight. */
  tapeMode?: string;
  /**
   * A cover tape dragged along a PDF's text covers its lines
   * (`model/tape-text.ts`). Absent: off, a tape is laid where it is dragged.
   */
  tapeSnapText?: boolean;
  /**
   * The folder stickers and templates live in (`Stickers`, `Templates`).
   * Absent or blank: `FineNotes assets`. Read through `stickerFolderFor` and
   * `templateFolderFor` (model/vault-folders.ts).
   */
  assetsFolder?: string;
  /**
   * Vault folder of the user's sticker collections: one subfolder per
   * collection. Since 2026-11-11 only a folder the user typed counts; a
   * default follows {@link GoodObsidianSettings.assetsFolder}.
   */
  stickerFolder: string;
  /** The sticker picker's Favourites, as refs (`model/sticker-shelf.ts`), first shown first. */
  stickerFavourites: string[];
  /** The stickers placed last, newest first, as refs. */
  stickerRecent: string[];
  /**
   * Where notebooks without a folder of their own save new files, by kind;
   * "" keeps each kind's own default (Obsidian's attachment setting, next to
   * the recording, an AI chats folder, next to the note). A notebook with its
   * own folder, or one that set a folder itself, keeps its own.
   */
  imagesFolder: string;
  recordingsFolder: string;
  transcriptsFolder: string;
  chatsFolder: string;
  exportsFolder: string;
  /**
   * The one folder for the page folders of notebooks without a folder of
   * their own (`view/pages-place`, discussion #524); "" keeps them in a
   * Pages folder beside each notebook. Read when a notebook is made, which
   * then keeps its place in its own file.
   */
  pagesFolder: string;
  /** New tables get a header row. */
  tableHeader?: boolean;
  /** Vault folder "Save as template" writes `.finetemplate` files to. */
  templateFolder: string;
  /** URL of a template gallery's JSON index; empty: no gallery. */
  templateGalleryUrl: string;
  /** The Shape tool's fill, line, corners and arrowheads (`model/shape-style`). */
  shapeStyle?: ShapeToolStyle;
  /** How far the Fill tool reaches past gaps (`model/fill-region`). Checked where it is read. */
  fillGap?: string;
  /** The Fill tool's own colour, `#rrggbb`; not the pen's. Checked where it is read. */
  fillColor?: string;
  /** Colours picked lately, newest first. Checked where it is read. */
  recentColors: string[];
  /** The pen row's colours, as `model/pen-row.ts` stores them. Checked where it is read. */
  penColors?: string[];
  /** The pen types' order in the pen's row (`model/pen-type-order.ts`). Checked where it is read. */
  penTypeOrder?: string[];
  /** Pen types left out of the pen's row (dragged off the row; `model/pen-put-away.ts`). Checked where it is read. */
  penTypesHidden?: string[];
  /**
   * Each pen type's own colour and row (`model/pen-inks.ts`), so switching
   * pens brings each one's colours back. Checked where it is read.
   */
  penInks?: Record<string, unknown>;
  /**
   * Each pen type's three width presets (`model/width-presets.ts`,
   * FineNotes#210); a type left out has the defaults. Checked where it is read.
   */
  widthPresets?: Record<string, unknown>;
  /** The eraser's three preset sizes (`eraserPresetsOf`). Checked where it is read. */
  eraserPresets?: unknown;
  /**
   * Each pen type's stroke stabilization, whole percent
   * (`model/pen-stabilization.ts`); a pen left out is off. Checked where it
   * is read.
   */
  penStabilization?: Record<string, unknown>;
  /** The ruler's kind and angle snapping (`rulerSettingsOf`). Checked where it is read. */
  ruler?: unknown;
  /**
   * Advanced: the pressure pens (Fountain, Brush) widen with pen pressure.
   * Off, every pen draws one width. It replaced `pressureEnabled`
   * (2026-09-30), which was on by default and is dropped on load.
   */
  pressureWidth: boolean;
  /**
   * Advanced: the Brush pen paints wider where the Pencil is held flat, for
   * shading (`ink/tilt`). Off, nothing of the tilt is kept. Strokes that
   * kept it are drawn with it either way.
   */
  /** Zoomed in on pages across, the view may leave the page being read and go past the notebook's ends. */
  freePageEdges: boolean;
  /** After a double tap fits pages down to the width, a finger never moves the page sideways (discussion #43). Off, it stretches and springs back, as Goodnotes does. */
  holdFitWidth: boolean;
  pencilTilt: boolean;
  /** Selecting an active secondary tool again returns to the pen or highlighter used before. */
  returnToPenOnReselect: boolean;
  /** Finish one secondary-tool use, then return to the pen or highlighter used before. */
  returnToPenAfterUse: boolean;
  /** A tool switch keeps the options pill open or closed as it was, for every tool, the pen included (#338). Off: each tool remembers its own, and the pen's start tucked. */
  keepOptionsAcrossTools: boolean;
  /** What a tap with two fingers does (discussion #522). */
  twoFingerTap: FingerTapAction;
  /** What a double tap with two fingers does; three fingers redo. */
  twoFingerDoubleTap: FingerTapAction;
  /** What a double tap with one finger does, where nothing on the page takes the taps. */
  oneFingerDoubleTap: OneFingerTapAction;
  /** Read handwriting on this device: search, titles and links from ink. */
  handwritingOnDevice: boolean;
  /**
   * While a recording plays, ink not written yet at that moment shows pale
   * (2.5); switched on the player bar.
   */
  replayInk: boolean;
  /**
   * Underline words read on this device that may be misread; a tap corrects
   * them, and learning uses the answers (view/word-check.ts).
   */
  checkHandwrittenWords: boolean;
  /**
   * Calculation notes: a line that ends in "=" is read on this device and its
   * answer offered beside it, written only on a tap (view/calc-notes.ts).
   * On by default (Joost, 2026-10-25: every Grape now reads maths).
   */
  calcNotes: boolean;
  /**
   * Column sums (discussion #228): a line drawn under a column of amounts
   * adds them up, read on this device (view/column-notes.ts). On in the test
   * build so it can be tried without looking for it.
   */
  columnSums: boolean;
  /**
   * The vault path of a handwriting model file to read with instead of the
   * downloaded Grape (a model tuned to one writer). Blank for Grape.
   */
  hwrModelPath?: string;
  /** The model learned from the user's practice page, when there is one. */
  handwritingModel?: LearnedModel;
  /** The model learned from Grape 2.0. */
  grape2Model?: LearnedModel;
  /** The model before the last learning (`personal-prev.bin`), kept to go back to. */
  grape2ModelPrevious?: LearnedModel;
  /** The model learned from Grape 3.0, and the one before it. */
  grape3Model?: LearnedModel;
  grape3ModelPrevious?: LearnedModel;
  /** The Grape for which learning again was offered once, after a new Grape replaced the one learned from. */
  newGrapeAsked?: NewGrapeAsked;
  handwritingModelPrevious?: LearnedModel;
  /**
   * Read with the learned model when its file is here (on unless switched
   * off); off reads with Grape alone and keeps the file.
   */
  useLearnedHandwriting?: boolean;
  /**
   * How many words were corrected at the last reminder to learn again, or
   * when learning last started (learned-model.ts `relearnDue`).
   */
  relearnRemindedAt?: number;
  /** Where the practice notebook was written. */
  practiceNotebookPath?: string;

  // Transcribing recordings on this device (audio/speech-models.ts).
  /** The speech model: "whisper-tiny", "whisper-base" or (not on mobile) "whisper-small". */
  speechModel?: string;
  /** The spoken language as an ISO 639-1 code, or "auto" to detect it. */
  speechLanguage?: string;
  /**
   * Where recordings are transcribed: "device", or an online service with
   * the user's own key (`audio/online-speech.ts`). The language above is
   * sent to it as a hint.
   */
  speechService?: SpeechService;
  /** The online service's model; empty for its default (`DEFAULT_AUDIO_MODELS`). */
  speechServiceModel?: string;
  /** A transcription server of the user's own; empty uses the AI service's endpoint. */
  speechBaseUrl?: string;
  /** The interface language: a code from `INTERFACE_LANGUAGES`, or "auto" to follow Obsidian. */
  interfaceLanguage?: string;
  // Translating selected text on this device (translate/languages.ts).
  /** The language last translated into; empty until one is chosen. */
  translateTo?: string;
  /** The language last translated from, used when a short text's language is unclear. */
  translateFrom?: string;
  /** Translate with the AI service instead of on this device (shown only with one set up). */
  translateWithAi?: boolean;

  // Dark pages (#25): a view setting. What is stored never changes.
  /** Light pages, dark pages, or following Obsidian's theme. Checked where it is read. */
  pageAppearance: PageAppearance;
  /** With dark pages, PDF pages are inverted too; off, they are shown as they are. */
  invertPdfPages: boolean;
  /**
   * Scanned PDF pages (no text of their own, or hardly any) and the text
   * inside the pictures of other PDF pages are read on this device (OCR) for
   * search, the text-snapping highlighter and Copy text, once the user has
   * agreed to download the model. The AI menu's switch. On unless false.
   */
  ocrScannedPdfs: boolean;
  /**
   * Which OCR model reads: "fast" (the default), "accurate" or, on desktop
   * only, "most-accurate" (recognition/ocr/ocr-model.ts). Checked where it is
   * read: anything else, or a choice this device does not offer, is Fast.
   */
  ocrModel: string;
  /** Export as PDF leaves the cover tapes out, so what is under them shows. */
  exportWithoutTapes: boolean;
  /** The desk around the pages: as the page appearance has it, light, dark, or `deskColor`. */
  desk: DeskChoice;
  /** The desk's colour when `desk` is `"custom"`, `#rrggbb`. Checked where it is read. */
  deskColor: string;
  /** Export as PDF leaves out the paper's lines, grid, dots and texture. */
  exportPlainPaper: boolean;
  /** The export dialog's format, as last picked: PDF, PNG or JPG. Checked where it is read. */
  exportFormat: ExportFormat;
  /** Which page margins an export keeps, as last picked. Checked where it is read. */
  exportMargins: ExportMargins;
  /** PDF names typed in the export dialog, by notebook path (FineNotes#318). Checked where it is read. */
  exportNames: Record<string, { name: string; file?: string }>;

  // Pens and shortcuts (FineNotes#24, #25).
  /** Up to eight saved pens, for the toolbar's favourites and the keys 1 to 8. Checked where read. */
  savedPens: SavedPen[];
  /**
   * Where every button of the tool bar is, in its three zones, More tools or
   * hidden ("Customize toolbar", `toolbar-layout.ts`). Replaced
   * `toolbarItems`, `toolbarOff` and `toolbarHome`, read once on load.
   */
  toolbarLayout: ToolbarLayout;
  /**
   * Which layout the bar shows: the person's own (`toolbarLayout`) or the
   * Essentials preset (`toolbarEssentials`), whose tools are replaced, never
   * added, and whose end lives in ⋯ (Joost, 2026-11-13).
   */
  toolbarPreset: BarPreset;
  /** The Essentials preset's layout, as Customize toolbar left it. */
  toolbarEssentials: ToolbarLayout;
  /** The Home button has been put on a bar customized before it existed (once). */
  toolbarHomeAdded: boolean;
  /** The simple look: Obsidian's own chrome hidden (`model/simple-mode.ts`). On for a new install, and for a vault that updates (with an Undo in the note shown once). */
  simpleLook: boolean;
  /** The note saying how to get normal Obsidian back has been shown (once). */
  simpleLookHinted: boolean;
  /** Parts of Obsidian the simple look shows again (`model/simple-mode.ts`); none by default. Cleaned where read. */
  simpleLookShow: SimplePart[];
  /** Prototype: the chrome's style (`look.ts`), `default` for today's. */
  lookStyle: string;
  /** The iPad's clock and battery are hidden while Obsidian is open (`system-status-bar.ts`). On by default. */
  hideStatusBar: boolean;
  /** Prototype: the chrome's colour palette (`look.ts`), `obsidian` to match the theme. */
  lookPalette: string;
  /** Notebooks and folders starred in the library, by vault path. Cleaned where read. */
  libraryStars: string[];
  /** Notebooks, files and folders hidden from Home, by vault path (`model/library-hidden.ts`). Cleaned where read. */
  libraryHidden: string[];
  /** The colour and icon chosen for library folders, by vault path. Cleaned where read. */
  libraryFolders: FolderStyles;
  /** Pictures used as a notebook cover, newest first, by vault path (`model/my-covers.ts`). Cleaned where read. */
  myCovers: string[];
  /** The pen last written with, which every notebook opens with. Checked where it is read. */
  lastPen?: SavedPen;
  /** What a tablet pen's barrel button does: erase, lasso, pan, or nothing. Checked where read. */
  barrelButton: BarrelAction;
  /**
   * What a click of that button does with the pen in the air, not writing:
   * open the pen menu (and close it again), or nothing. Checked where read.
   */
  stylusButtonClick: StylusClickAction;
  /**
   * Android: Page Up and Page Down are the pen's side buttons, as a Xiaomi
   * pen sends them, not a keyboard's (`input/pen-keys.ts`, discussion #612).
   */
  penPageKeys: boolean;
  /**
   * The cursor over the page for the pens, on a computer: the ink dot, a
   * small crosshair or the arrow. A boolean before FineNotes#27 (on is the
   * ink dot now); checked where read.
   */
  penCursor: PenCursorStyle;
  /** The ink dot wears a rim and a faint ring (`pen-cursor.ts`); off, it is the ink alone. */
  penCursorOutline: boolean;
  /**
   * Highlighter strokes are drawn as straight runs that bend only where the
   * pen turned, as GoodNotes draws them (`ink/straighten.ts`).
   */
  straightHighlighter: boolean;
  /** Animated GIFs play on the page (`view/gif-layer.ts`). On by default. */
  playGifs: boolean;
  /**
   * The highlighter landing on a PDF page's text marks that text a line at a
   * time (`model/text-highlight.ts`). Off, it always draws freehand, which
   * marks equations and figures better (FineNotes#159).
   */
  highlighterSnapText: boolean;
  /**
   * The highlighter's tip: round, or a flat chisel that draws a level
   * highlight as a band with square ends (`ink/chisel.ts`). Each stroke
   * keeps the tip it was written with (`Stroke.tip`). Absent: round.
   */
  highlighterTip?: HighlighterTip;
  /**
   * Stylus-only mode: every pointer but the pen is ignored on the page, so
   * a hand resting on the glass moves neither the ink nor the page.
   */
  onlyStylusMode: boolean;
  /**
   * "Hide pen options while writing": the pen's options pill tucks away as
   * soon as the pen or highlighter writes, as a second tap on its button
   * does, until the pen is tapped or until it lifts (`tool-return.ts`). A
   * switch before (true is until tapped); checked where read.
   */
  tuckPenOptionsOnWrite: PenOptionsOnWrite;
  /** Page px added after a Zoom box line; negative lets taller boxes overlap. */
  zoomBoxLineStep: number;
  /** Move the Zoom box right (then wrap) after a stroke reaches its threshold. */
  zoomBoxAutoAdvance: boolean;
  /** Percentage of the box's right edge that triggers auto-advance. */
  zoomBoxAutoAdvanceThreshold: number;
  /**
   * The Magnifier's mode, remembered: true makes its button open a Zoom box
   * in one tap, the tool in hand kept (`magnifierTap`); false zooms the page.
   */
  magnifierZoomBox: boolean;
  /**
   * "Grey out while erasing", the eraser's mode list: Whole stroke and By
   * line draw what they take grey until the pen lifts, as Notability does,
   * instead of hiding it (discussion #51). Off by default; read through
   * {@link greyWhileErasingOf}.
   */
  greyWhileErasing: boolean;

  /**
   * The settings tab's section shown, as a one-id list, read through
   * {@link shownSectionOf}. Before the list of sections (2026-11-11) it held
   * every section left open; those ids are still understood.
   */
  settingsOpen: string[];
  /** The iPad's "switch off Scribble" tip was dismissed with its ✕. */
  scribbleTipDismissed: boolean;
  /** "Writing it in your style" no longer shows while a corrected word is rewritten. */
  writingNoticeOff: boolean;

  /**
   * The calculator's switches and its history per notebook path. Checked
   * where read (`parseCalculatorData`, model/calculator-store.ts).
   */
  calculator?: unknown;
  /** Last backdrop chosen for an inline handwriting block (unset = transparent). */
  inlineLastBackdrop?: SyntheticBackdrop;
  /** The template a block took last, over that backdrop; read with `parseBlockTemplate`. */
  inlineLastTemplate?: unknown;
  /** Where Handwrite here keeps a new block (model/handwrite-blocks.ts). */
  handwriteBlocks: HandwriteBlocks;
  /** A Handwrite here block gets taller near its foot and is trimmed on Done (#527). Off: its height is the one dragged. */
  handwriteGrows: boolean;
  /** The first-use question about it has been answered. */
  handwriteBlocksChosen: boolean;
  /** The notebook of "One notebook for everything"; "" for none. */
  handwriteNotebook: string;
  /** Writing guides: the look chosen last, a notebook's first look (`model/writing-guides.ts`). */
  writingGuides?: Record<string, unknown>;
  /** Each notebook's writing guides by its path: `{ on, ...look }`. */
  writingGuideNotebooks?: Record<string, unknown>;
}

// The records are copies, so a host that edits its settings in place cannot
// change the shared defaults.
export const DEFAULT_SETTINGS: GoodObsidianSettings = {
  drawAndHold: true,
  snapMode: "hold",
  snapCurvatureThreshold: 50,
  defaultTool: "pen",
  customColors: [],
  defaultColor: PALETTE[0],
  laserDefaultColor: "#ff3b30",
  laserSustain: true,
  defaultSize: SIZES[1],
  eraserMode: "standard",
  eraserSize: DEFAULT_ERASER_SIZE,
  eraserFilter: { ...ALL_INK },
  lassoMode: "freehand",
  lassoFilter: { ...DEFAULT_LASSO_FILTER },
  beautifyNeatness: NEATNESS_DEFAULT,
  lassoTouches: true,
  highlighterAlpha: DEFAULT_HIGHLIGHTER_ALPHA,
  paperWidth: DEFAULT_PAPER_WIDTH,
  newNotebookFolder: "",
  lastNotebookChoices: null,
  lastNotebookTemplate: null,
  recognitionProviderId: MANUAL_PROVIDER_ID,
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
  textStyle: { ...DEFAULT_TEXT_STYLE },
  textToolPinned: false,
  textDragSize: false,
  textHintShown: 0,
  textHintDismissed: false,
  shapeHintShown: false,
  gestureHints: true,
  searchHidden: [],
  penAutoShape: false,
  penGestures: { ...DEFAULT_PEN_GESTURES },
  shapeColor: DEFAULT_SHAPE_COLOR,
  stickerFolder: DEFAULT_STICKER_FOLDER,
  stickerFavourites: [],
  stickerRecent: [],
  imagesFolder: "",
  recordingsFolder: "",
  transcriptsFolder: "",
  chatsFolder: "",
  exportsFolder: "",
  pagesFolder: "",
  templateFolder: DEFAULT_TEMPLATE_FOLDER,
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
  deskColor: LIGHT_PAPER.desk,
  exportPlainPaper: false,
  exportFormat: "pdf",
  exportMargins: "all",
  exportNames: {},

  savedPens: defaultSavedPens(),
  toolbarLayout: defaultLayout(),
  toolbarPreset: "own",
  toolbarEssentials: essentialsLayout(),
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

/** A stored laser colour, or the built-in red when a vault contains bad data. */
export function laserDefaultColorOf(raw: unknown): string {
  return typeof raw === "string" && /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(raw)
    ? raw
    : DEFAULT_SETTINGS.laserDefaultColor;
}

/** A stored laser sustain flag, defaulting to `true` when missing or invalid. */
export function laserSustainOf(raw: unknown): boolean {
  return typeof raw === "boolean" ? raw : DEFAULT_SETTINGS.laserSustain;
}

// --- Settings sections -----------------------------------------------------------

/**
 * The settings tab's sections, in the order of its list, by the id
 * `settingsOpen` keeps. Ids, not headings, so a renamed heading keeps its
 * state.
 */
export const SETTINGS_SECTIONS = [
  "general",
  "writing",
  "pages",
  "notes",
  "shortcuts",
  "reading",
  "ai",
  "files",
  "troubleshooting",
] as const;

export type SettingsSection = (typeof SETTINGS_SECTIONS)[number];

/**
 * Sections that folded before the list of sections, and where their rows
 * went (2026-11-11). A stored "advanced" opens Files and folders, which holds
 * most of its rows.
 */
const OLD_SECTIONS: Readonly<Record<string, SettingsSection>> = {
  "on-device": "reading",
  advanced: "files",
};

function isSection(value: unknown): value is SettingsSection {
  return (SETTINGS_SECTIONS as readonly unknown[]).includes(value);
}

/**
 * The section shown, from `settingsOpen`: the first one it names that this
 * build knows, an id from before the list included. Anything but a list (a
 * missing key, a hand-edited file) shows General.
 */
export function shownSectionOf(raw: unknown): SettingsSection {
  if (Array.isArray(raw)) {
    for (const id of raw as unknown[]) {
      const current = typeof id === "string" ? (OLD_SECTIONS[id] ?? id) : id;
      if (isSection(current)) return current;
    }
  }
  return "general";
}

/** What `settingsOpen` keeps when `id` is the section shown. */
export function withShownSection(id: SettingsSection): SettingsSection[] {
  return [id];
}

// --- Handwriting recognition ----------------------------------------------------

/** "Handwriting recognition"'s choice for Cloud AI that runs by itself. */
export const AUTO_RECOGNITION = `${LLM_PROVIDER_ID}:auto`;

/**
 * The choice "Handwriting recognition" shows: the recognition provider, or
 * {@link AUTO_RECOGNITION} for Cloud AI with automatic recognition on. Two
 * stored keys, as before 2026-11-11, when automatic was a switch of its own.
 */
export function recognitionChoiceOf(
  settings: Pick<GoodObsidianSettings, "recognitionProviderId" | "autoRecognize">,
): string {
  const provider = settings.recognitionProviderId;
  return provider === LLM_PROVIDER_ID && settings.autoRecognize === true
    ? AUTO_RECOGNITION
    : provider;
}

/** Store a "Handwriting recognition" choice as its two keys. */
export function storeRecognitionChoice(
  settings: Pick<GoodObsidianSettings, "recognitionProviderId" | "autoRecognize">,
  choice: string,
): void {
  const auto = choice === AUTO_RECOGNITION;
  settings.recognitionProviderId = auto ? LLM_PROVIDER_ID : choice;
  settings.autoRecognize = auto;
}

/** The longest line a settings row may show under its name, in characters. */
export const SETTINGS_LINE_MAX = 70;

// --- The eraser ------------------------------------------------------------------

/**
 * Whether the Whole stroke and By line erasers grey what they take. Only a stored
 * `true` turns it on: a missing key (every vault before it) or a hand-edited
 * value of any other kind leaves the eraser hiding strokes, as it always did.
 */
export function greyWhileErasingOf(raw: unknown): boolean {
  return raw === true;
}

// --- Choices that set two switches -------------------------------------------------

/** "Back to the pen": the two return-to-pen switches as one choice. */
export type ReturnToPen = "never" | "reselect" | "after-use" | "both";

export function returnToPenOf(
  settings: Pick<GoodObsidianSettings, "returnToPenOnReselect" | "returnToPenAfterUse">,
): ReturnToPen {
  const reselect = settings.returnToPenOnReselect === true;
  const afterUse = settings.returnToPenAfterUse === true;
  if (reselect && afterUse) return "both";
  if (reselect) return "reselect";
  return afterUse ? "after-use" : "never";
}

export function storeReturnToPen(settings: GoodObsidianSettings, choice: unknown): void {
  settings.returnToPenOnReselect = choice === "reselect" || choice === "both";
  settings.returnToPenAfterUse = choice === "after-use" || choice === "both";
}

/**
 * The settings the pen's menu holds beside the pen in hand's own: "Make
 * shapes" and its curve bar (Pen gestures, and the Auto shape button), and
 * "Hide pen options while writing" and "Back to the pen" (Pen settings).
 * They are the same for every pen.
 */
export interface PenPreferences {
  snapMode: SnapMode;
  /** {@link GoodObsidianSettings.highlighterTip}. */
  highlighterTip: HighlighterTip;
  /** {@link GoodObsidianSettings.snapCurvatureThreshold}. */
  snapCurve: number;
  tuckOnWrite: PenOptionsOnWrite;
  returnToPen: ReturnToPen;
  /** {@link GoodObsidianSettings.highlighterAlpha}, 0.1–1. */
  highlighterAlpha: number;
  /** {@link GoodObsidianSettings.straightHighlighter}. */
  straightHighlighter: boolean;
  /** {@link GoodObsidianSettings.highlighterSnapText}. */
  highlighterSnapText: boolean;
  /**
   * {@link GoodObsidianSettings.penCursor}; null where no cursor shows over
   * the page (a phone or tablet whose pen hover the page does not draw).
   */
  cursor: PenCursorStyle | null;
  /** {@link GoodObsidianSettings.penCursorOutline}. */
  cursorOutline: boolean;
}

/**
 * What reads handwriting on this device, as one choice: nothing, Grape, or
 * the model learned from the user's own handwriting. It stands for two
 * stored switches, `handwritingOnDevice` and `useLearnedHandwriting`, which
 * read as one question in two places until 2.7.
 */
export type HandwritingReader = "off" | "grape" | "mine";

/** The choice the two switches add up to; "mine" only while a learned model is here. */
export function handwritingReaderOf(
  settings: Pick<GoodObsidianSettings, "handwritingOnDevice" | "useLearnedHandwriting">,
  ownModel: boolean,
): HandwritingReader {
  if (settings.handwritingOnDevice === false) return "off";
  return ownModel && settings.useLearnedHandwriting !== false ? "mine" : "grape";
}

/** Store a reader choice. Off keeps the learned model's switch as it was, for coming back. */
export function storeHandwritingReader(
  settings: Pick<GoodObsidianSettings, "handwritingOnDevice" | "useLearnedHandwriting">,
  choice: unknown,
): void {
  if (choice === "off") {
    settings.handwritingOnDevice = false;
    return;
  }
  settings.handwritingOnDevice = true;
  settings.useLearnedHandwriting = choice === "mine";
}

/** A stored highlighter opacity, 10–100% in steps of 5; anything else reads as the default. */
export function highlighterAlphaOf(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return DEFAULT_HIGHLIGHTER_ALPHA;
  return Math.min(1, Math.max(0.1, Math.round(value * 20) / 20));
}

/** The highlighter's tips, as the pen menu offers them. */
export type HighlighterTip = "round" | "chisel";

/** A stored tip; anything but the chisel is round. */
export function highlighterTipOf(value: unknown): HighlighterTip {
  return value === "chisel" ? "chisel" : "round";
}

const SNAP_MODES: readonly SnapMode[] = ["disabled", "hold", "auto"];

export function isSnapMode(value: unknown): value is SnapMode {
  return typeof value === "string" && SNAP_MODES.includes(value as SnapMode);
}

/**
 * Read the snapping mode, from the two switches it replaced when a vault
 * has none yet: `penAutoShape` (on lift) and `drawAndHold` (on hold).
 */
export function snapModeOf(settings: {
  snapMode?: unknown;
  drawAndHold?: unknown;
  penAutoShape?: unknown;
}): SnapMode {
  if (isSnapMode(settings.snapMode)) return settings.snapMode;
  if (settings.penAutoShape === true) return "auto";
  return settings.drawAndHold === false ? "disabled" : "hold";
}

/** The curve bar's value, 10–100 in steps of 5; anything else reads as the default 50. */
export function snapCurveOf(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return 50;
  return Math.min(100, Math.max(10, Math.round(value / 5) * 5));
}

/** Set the snapping mode, and the two old switches that mirror it. */
export function storeSnapMode(
  settings: Pick<GoodObsidianSettings, "snapMode" | "drawAndHold" | "penAutoShape">,
  mode: SnapMode,
): void {
  settings.snapMode = mode;
  settings.drawAndHold = mode !== "disabled";
  settings.penAutoShape = mode === "auto";
}

/**
 * After loading: a vault from before "Make shapes" takes its mode from the
 * two switches it replaced (`saved` is the file as read); from then on
 * those only mirror it.
 */
export function loadSnapSettings(
  settings: GoodObsidianSettings,
  saved: Partial<Record<keyof GoodObsidianSettings, unknown>>,
): void {
  storeSnapMode(settings, snapModeOf(saved));
  settings.snapCurvatureThreshold = snapCurveOf(saved.snapCurvatureThreshold);
}

export function penPreferencesOf(
  settings: Pick<
    GoodObsidianSettings,
    | "snapMode"
    | "snapCurvatureThreshold"
    | "drawAndHold"
    | "penAutoShape"
    | "tuckPenOptionsOnWrite"
    | "returnToPenOnReselect"
    | "returnToPenAfterUse"
    | "highlighterTip"
    | "highlighterAlpha"
    | "straightHighlighter"
    | "highlighterSnapText"
    | "penCursor"
    | "penCursorOutline"
  >,
  platform?: CursorPlatform,
): PenPreferences {
  return {
    snapMode: snapModeOf(settings),
    highlighterTip: highlighterTipOf(settings.highlighterTip),
    snapCurve: snapCurveOf(settings.snapCurvatureThreshold),
    tuckOnWrite: penOptionsOnWriteOf(settings.tuckPenOptionsOnWrite),
    returnToPen: returnToPenOf(settings),
    highlighterAlpha: highlighterAlphaOf(settings.highlighterAlpha),
    straightHighlighter: settings.straightHighlighter !== false,
    highlighterSnapText: settings.highlighterSnapText !== false,
    cursor:
      platform?.isMobile && !drawsPenHoverCursor(platform)
        ? null
        : penCursorStyleOf(settings.penCursor),
    cursorOutline: settings.penCursorOutline === true,
  };
}

/** Store what the pen's menu changed; what `patch` leaves out stays as it is. */
export function storePenPreferences(
  settings: GoodObsidianSettings,
  patch: Partial<PenPreferences>,
): void {
  if ("snapMode" in patch) storeSnapMode(settings, snapModeOf({ snapMode: patch.snapMode }));
  if ("snapCurve" in patch) settings.snapCurvatureThreshold = snapCurveOf(patch.snapCurve);
  if ("tuckOnWrite" in patch) {
    settings.tuckPenOptionsOnWrite = penOptionsOnWriteOf(patch.tuckOnWrite);
  }
  if ("returnToPen" in patch) storeReturnToPen(settings, patch.returnToPen);
  if ("highlighterTip" in patch) settings.highlighterTip = highlighterTipOf(patch.highlighterTip);
  if ("highlighterAlpha" in patch) {
    settings.highlighterAlpha = highlighterAlphaOf(patch.highlighterAlpha);
  }
  if ("straightHighlighter" in patch) {
    settings.straightHighlighter = patch.straightHighlighter !== false;
  }
  if ("highlighterSnapText" in patch) {
    settings.highlighterSnapText = patch.highlighterSnapText !== false;
  }
  if (patch.cursor) settings.penCursor = penCursorStyleOf(patch.cursor);
  if ("cursorOutline" in patch) settings.penCursorOutline = patch.cursorOutline === true;
}

/** Keep `typed`, the model for `from`, in `memory`, and bring back `next`'s. */
function swapModel(
  typed: string | undefined,
  memory: Partial<Record<LlmVendor, string>> | undefined,
  from: LlmVendor,
  next: LlmVendor,
): [string, Partial<Record<LlmVendor, string>>] {
  const models = { ...(memory ?? {}) };
  const kept = (typed ?? "").trim();
  if (kept) models[from] = kept;
  else delete models[from];
  const back = models[next] ?? "";
  delete models[next];
  return [back, models];
}

type VendorModels = Pick<
  GoodObsidianSettings,
  | "llmVendor"
  | "llmModel"
  | "llmModels"
  | "llmTranscribeModel"
  | "llmTranscribeModels"
  | "llmFallbackModel"
  | "llmFallbackModels"
  | "transcribeVendor"
>;

/**
 * Change the AI service, keeping what was set up for the one left: its
 * models are remembered and the next one's come back, so trying another
 * service and returning costs nothing. The transcription model goes with
 * them only while transcription follows the AI service. The keys are kept
 * per service by the key store already; the one key that is not
 * (`llmApiKey`, from before 0.5, meaning "the service chosen") is the
 * caller's to pin to `from` first.
 */
export function switchLlmVendor(settings: VendorModels, next: LlmVendor): void {
  const from = settings.llmVendor;
  if (from === next) return;
  [settings.llmModel, settings.llmModels] = swapModel(
    settings.llmModel,
    settings.llmModels,
    from,
    next,
  );
  [settings.llmFallbackModel, settings.llmFallbackModels] = swapModel(
    settings.llmFallbackModel,
    settings.llmFallbackModels,
    from,
    next,
  );
  const transcribeFrom = resolveTranscribeVendor(settings.transcribeVendor, from);
  const transcribeNext = resolveTranscribeVendor(settings.transcribeVendor, next);
  if (transcribeFrom !== transcribeNext) {
    [settings.llmTranscribeModel, settings.llmTranscribeModels] = swapModel(
      settings.llmTranscribeModel,
      settings.llmTranscribeModels,
      transcribeFrom,
      transcribeNext,
    );
  }
  settings.llmVendor = next;
}

/**
 * Change who transcribes pages (FineNotes#265): the transcription model
 * typed for the service left is remembered, and the next one's comes back.
 */
export function switchTranscribeVendor(settings: VendorModels, next: TranscribeVendorChoice): void {
  const from = resolveTranscribeVendor(settings.transcribeVendor, settings.llmVendor);
  const to = resolveTranscribeVendor(next, settings.llmVendor);
  if (from !== to) {
    [settings.llmTranscribeModel, settings.llmTranscribeModels] = swapModel(
      settings.llmTranscribeModel,
      settings.llmTranscribeModels,
      from,
      to,
    );
  }
  settings.transcribeVendor = next;
}

/** A stored model id, trimmed; anything that is not text is no model (""). */
export function modelIdOf(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

/**
 * A stored per-vendor model memory (`llmModels` and its kin): only vendors
 * FineNotes knows, each with a model id; anything else in a hand-edited
 * file is dropped, not carried.
 */
export function modelMemoryOf(value: unknown): Partial<Record<LlmVendor, string>> {
  const memory: Partial<Record<LlmVendor, string>> = {};
  if (typeof value !== "object" || value === null || Array.isArray(value)) return memory;
  for (const [vendor, model] of Object.entries(value as Record<string, unknown>)) {
    const id = modelIdOf(model);
    if (id && Object.prototype.hasOwnProperty.call(VENDORS, vendor)) {
      memory[vendor as LlmVendor] = id;
    }
  }
  return memory;
}

/** The vault-wide folders for each kind of file, as `resolveAttachmentFolder` takes them. */
export function attachmentDefaults(
  settings: Pick<
    GoodObsidianSettings,
    "imagesFolder" | "recordingsFolder" | "transcriptsFolder" | "chatsFolder" | "exportsFolder"
  >,
): Record<AttachmentKind, string> {
  return {
    images: settings.imagesFolder,
    audio: settings.recordingsFolder,
    transcripts: settings.transcriptsFolder,
    chats: settings.chatsFolder,
    exports: settings.exportsFolder,
  };
}

// --- Dark pages ----------------------------------------------------------------

/**
 * Whether pages are shown dark, from the `pageAppearance` setting (anything
 * it does not know is light) and whether Obsidian's theme is dark.
 */
export function pagesAreDark(appearance: unknown, obsidianDark: boolean): boolean {
  if (appearance === "dark") return true;
  return appearance === "system" && obsidianDark;
}

/** The desk choice `desk` holds, or "auto" for anything it does not know. */
export function deskChoiceOf(desk: unknown): DeskChoice {
  return desk === "light" || desk === "dark" || desk === "custom" ? desk : "auto";
}

/**
 * The desk colour `desk` and `deskColor` ask for, or `null` for the page
 * appearance's own desk. A custom colour that is not a colour is `null` too.
 */
export function deskColorOf(
  settings: Partial<Pick<GoodObsidianSettings, "desk" | "deskColor">>,
): string | null {
  switch (settings.desk) {
    case "light":
      return LIGHT_DESK;
    case "dark":
      return DARK_PAPER.desk;
    case "custom":
      return typeof settings.deskColor === "string" ? parseHexColor(settings.deskColor) : null;
    default:
      return null;
  }
}

/**
 * The paper theme notebooks and page embeds are shown in, by the dark pages
 * settings, the desk setting and Obsidian's theme. A view setting only:
 * export, printing and AI reading always paint `paperTheme(false)`.
 *
 * Page appearance and Dark PDF pages are two settings, and neither changes
 * the other (FineNotes#67): while they were one dropdown, picking Match
 * Obsidian after "Dark, PDFs as they are" turned PDFs dark again.
 */
export function shownPaperTheme(
  settings: Pick<GoodObsidianSettings, "pageAppearance" | "invertPdfPages"> &
    Partial<Pick<GoodObsidianSettings, "desk" | "deskColor">>,
  obsidianDark: boolean,
): PaperTheme {
  const dark = pagesAreDark(settings.pageAppearance, obsidianDark);
  // In light Obsidian, light pages on "With the pages" sit on the soft light
  // desk so white paper and dark covers alike avoid a pitch-black frame. Dark
  // pages, dark Obsidian and explicit Desk choices keep theirs.
  const desk =
    deskColorOf(settings) ?? (dark ? LIGHT_PAPER.desk : obsidianDark ? null : LIGHT_DESK);
  return withDesk(paperTheme(dark, settings.invertPdfPages === false), desk);
}

// --- Paper width -------------------------------------------------------------

/** The paper widths the tab accepts, in pixels. */
export const PAPER_WIDTH_RANGE = { min: 320, max: 4096 } as const;

/**
 * The width typed into the Paper width field, or `null` while it is not one.
 * Leading digits count, as `parseInt` reads them: "1400px" is 1400.
 */
export function paperWidthFrom(text: string): number | null {
  const width = Number.parseInt(text, 10);
  if (!Number.isFinite(width)) return null;
  return width >= PAPER_WIDTH_RANGE.min && width <= PAPER_WIDTH_RANGE.max ? width : null;
}

// --- Custom endpoint ---------------------------------------------------------

/**
 * What is wrong with a custom endpoint's URL, if anything: `incomplete` when
 * no chat URL can be made from it, `plain-http` when it would work on a
 * desktop but mobile devices tend to refuse it. An empty field is not yet a
 * problem.
 */
export function endpointWarning(url: string): "incomplete" | "plain-http" | null {
  if (!url) return null;
  try {
    chatCompletionsUrl(url);
  } catch {
    return "incomplete";
  }
  return isPlainHttpUrl(url) ? "plain-http" : null;
}

// --- What controls show, and what is stored --------------------------------

/** The hex colours in a comma-separated list; anything else is dropped. */
export function parseColorList(text: string): string[] {
  const hex = /^#(?:[0-9a-f]{3}){1,2}$/i;
  return text
    .split(",")
    .map((part) => part.trim())
    .filter((part) => hex.test(part));
}

/**
 * The keys a settings control does not show as stored: the slider works in
 * percent, the dropdown in strings, the colour list as one line of text, and
 * a model id is stored without the spaces a paste brings along. "Read with
 * my learned model" is on until switched off, so a file without the key
 * reads with it.
 */
const CONVERSIONS: Record<
  string,
  { show(stored: unknown): unknown; store(shown: unknown): unknown }
> = {
  highlighterAlpha: {
    show: (alpha) => Math.round((alpha as number) * 100),
    store: (percent) => (percent as number) / 100,
  },
  defaultSize: { show: (size) => String(size), store: (text) => Number(text) },
  customColors: {
    show: (colors) => (colors as string[]).join(", "),
    store: (text) => parseColorList(text as string),
  },
  llmModel: { show: (id) => id, store: (id) => (id as string).trim() },
  llmTranscribeModel: { show: (id) => id, store: (id) => (id as string).trim() },
  llmFallbackModel: { show: (id) => id, store: (id) => (id as string).trim() },
  imageModel: { show: (id) => id, store: (id) => (id as string).trim() },
  useLearnedHandwriting: { show: (on) => on !== false, store: (on) => on === true },
  tuckPenOptionsOnWrite: { show: penOptionsOnWriteOf, store: penOptionsOnWriteOf },
  // Anything it does not know is light, as `pagesAreDark` reads it.
  pageAppearance: { show: pageAppearanceOf, store: pageAppearanceOf },
  invertPdfPages: { show: (on) => on !== false, store: (on) => on !== false },
  ocrScannedPdfs: { show: (on) => on !== false, store: (on) => on !== false },
};

/** A stored page appearance, with anything unknown read as light. */
export function pageAppearanceOf(value: unknown): PageAppearance {
  return value === "dark" || value === "system" ? value : "light";
}

function conversion(key: string) {
  return Object.prototype.hasOwnProperty.call(CONVERSIONS, key) ? CONVERSIONS[key] : undefined;
}

/** A stored value as its settings control shows it. */
export function shownValue(settings: GoodObsidianSettings, key: string): unknown {
  const stored = (settings as unknown as Record<string, unknown>)[key];
  const convert = conversion(key);
  return convert ? convert.show(stored) : stored;
}

/** Store what a settings control was set to, in `data.json`'s own units. */
export function storeShownValue(settings: GoodObsidianSettings, key: string, shown: unknown): void {
  const convert = conversion(key);
  (settings as unknown as Record<string, unknown>)[key] = convert ? convert.store(shown) : shown;
}

/**
 * Keys that change which rows the tab has (the recognition provider brings
 * automatic recognition, the vendors bring their key, endpoint and model
 * rows), so the tab is rebuilt after they change.
 */
export function changesTabLayout(key: string): boolean {
  return (
    key === "recognitionProviderId" ||
    key === "llmVendor" ||
    key === "imageVendor" ||
    // Brings its key row, and the model's placeholder.
    key === "transcribeVendor" ||
    key === "pressureWidth" ||
    key === "speechModel" ||
    // The online service brings its model, key and endpoint rows.
    key === "speechService" ||
    // The row "Scanned pages · <choice>" is named by it.
    key === "ocrModel" ||
    key === "useLearnedHandwriting"
  );
}
