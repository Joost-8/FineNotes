/**
 * Tips and What's new: the catalogue, and which card Home shows. PURE.
 *
 * "Start here" holds the simple tips that help most. After it come sections
 * by what you are doing, and inside each collection the easiest tips lead.
 */

import { compareVersions } from "../changelog";
import type { TextKey } from "../i18n/translate";
import { TIP_HANDLERS, type TipId } from "./tip-handlers";
import type { SceneId } from "./tip-scenes";

export interface Tip {
  id: string;
  title: TextKey;
  body: TextKey;
  scene: SceneId;
  /**
   * The code that does what the tip says, each `"<file>#<name>"`
   * (tip-handlers.ts). A test fails when one is gone.
   */
  handlers: readonly string[];
  /** A pad to try the gesture on. */
  tryIt?: "shape" | "scribble";
}

export interface TipCollection {
  id: string;
  title: TextKey;
  tips: Tip[];
}

/** A labelled group of collections on the Tips page; the first has no label. */
export interface TipSection {
  id: string;
  title: TextKey | null;
  collections: TipCollection[];
}

/** The tips of one release, picked when it is cut (RELEASE.md). */
export interface ReleaseHighlights {
  version: string;
  tips: Tip[];
}

/** A tip can only be made for an id whose code tip-handlers.ts names. */
function tip(id: TipId, scene: SceneId, tryIt?: Tip["tryIt"]): Tip {
  return {
    id,
    scene,
    handlers: TIP_HANDLERS[id],
    tryIt,
    title: `notebooks.tips.${id}.title` as TextKey,
    body: `notebooks.tips.${id}.body` as TextKey,
  };
}

export const TIP_SECTIONS: readonly TipSection[] = [
  {
    id: "start",
    title: null,
    collections: [
      {
        id: "essentials",
        title: "notebooks.tips.collection.essentials",
        tips: [
          tip("hold", "hold", "shape"),
          tip("scribble", "scribble", "scribble"),
          tip("undo", "undo"),
          tip("redoThree", "redoThree"),
          tip("circleLasso", "circleLasso"),
          tip("pullPage", "pullPage"),
          tip("fillScreen", "fillScreen"),
          tip("lockFit", "lockFit"),
          tip("searchInk", "searchInk"),
          tip("tapColour", "tapColour"),
          tip("ribbon", "ribbon"),
          tip("tryGesture", "tryGesture"),
        ],
      },
    ],
  },
  {
    id: "daily",
    title: "notebooks.tips.section.daily",
    collections: [
      {
        id: "gestures",
        title: "notebooks.tips.collection.gestures",
        tips: [
          tip("holdResize", "holdResize"),
          tip("arcsHearts", "arcsHearts"),
          tip("arrow", "arrow"),
          tip("scribbleFill", "scribbleFill"),
          tip("pathArrow", "pathArrow"),
          tip("curvedElbow", "curvedElbow"),
          tip("lineUpMoves", "lineUpMoves"),
        ],
      },
      {
        id: "hands",
        title: "notebooks.tips.collection.hands",
        tips: [
          tip("fingerPick", "fingerPick"),
          tip("fingerHoldMenu", "fingerHoldMenu"),
          tip("drawFinger", "drawFinger"),
          tip("stylusOnly", "stylusOnly"),
          tip("fingerTaps", "fingerTaps"),
        ],
      },
      {
        id: "selecting",
        title: "notebooks.tips.collection.selecting",
        tips: [
          tip("pasteHere", "pasteHere"),
          tip("copyOut", "copyOut"),
          tip("dragToPage", "dragToPage"),
          tip("turnIntoText", "turnIntoText"),
          tip("pinchSelection", "pinchSelection"),
          tip("turnKnob", "turnKnob"),
          tip("lassoFilter", "lassoFilter"),
          tip("shapeContent", "shapeContent"),
          tip("copyStyle", "copyStyle"),
          tip("oneItem", "oneItem"),
          tip("lassoTray", "lassoTray"),
          tip("correctWord", "correctWord"),
          tip("screenshotLasso", "screenshotLasso"),
          tip("saveSticker", "saveSticker"),
          tip("stickerFavorites", "stickerFavorites"),
          tip("lockPicture", "lockPicture"),
          tip("pictureFront", "pictureFront"),
          tip("playGif", "playGif"),
          tip("lassoPages", "lassoPages"),
        ],
      },
    ],
  },
  {
    id: "notes",
    title: "notebooks.tips.section.notes",
    collections: [
      {
        id: "writing",
        title: "notebooks.tips.collection.writing",
        tips: [
          tip("checklist", "checklist"),
          tip("eyedropper", "eyedropper"),
          tip("widthMm", "widthMm"),
          tip("widthPresets", "widthPresets"),
          tip("typedEquation", "typedEquation"),
          tip("textHeight", "textHeight"),
          tip("markdownText", "markdownText"),
          tip("zoomBox", "zoomBox"),
          tip("zoomFrame", "zoomFrame"),
          tip("zoomAdvance", "zoomAdvance"),
          tip("insertSpace", "insertSpace"),
          tip("stabilization", "stabilization"),
          tip("chisel", "chisel"),
          tip("hideOptions", "hideOptions"),
          tip("penCursor", "penCursor"),
          tip("backToPen", "backToPen"),
          tip("writingGuides", "writingGuides"),
          tip("beautify", "beautify"),
          tip("writeInHand", "writeInHand"),
          tip("grape3", "grape3"),
          tip("spelling", "spelling"),
          tip("rememberedWords", "rememberedWords"),
        ],
      },
      {
        id: "pages",
        title: "notebooks.tips.collection.pages",
        tips: [
          tip("reorder", "reorder"),
          tip("scan", "scan"),
          tip("dropPdf", "dropPdf"),
          tip("pdfPick", "pdfPick"),
          tip("addCover", "addCover"),
          tip("pdfTabs", "pdfTabs"),
          tip("importBooks", "importBooks"),
          tip("pageGrid", "pageGrid"),
          tip("moveToNotebook", "moveToNotebook"),
          tip("margins", "margins"),
          tip("arrangePage", "arrangePage"),
          tip("roomBelow", "roomBelow"),
          tip("pageMenu", "pageMenu"),
          tip("pdfPassword", "pdfPassword"),
          tip("darkDesk", "darkDesk"),
          tip("newBoard", "newBoard"),
          tip("boardsInFile", "boardsInFile"),
          tip("boardLayers", "boardLayers"),
          tip("joinedPages", "joinedPages"),
          tip("twoPages", "twoPages"),
          tip("plainExport", "plainExport"),
          tip("exportClean", "exportClean"),
          tip("pictureExport", "pictureExport"),
          tip("companionPdf", "companionPdf"),
          tip("pageNumbers", "pageNumbers"),
          tip("saveTemplate", "saveTemplate"),
          tip("designPaper", "designPaper"),
          tip("readOnly", "readOnly"),
        ],
      },
      {
        id: "organize",
        title: "notebooks.tips.collection.organize",
        tips: [
          tip("homePreview", "homePreview"),
          tip("homeDrag", "homeDrag"),
          tip("folderColour", "folderColour"),
          tip("foldNote", "foldNote"),
          tip("inkTask", "inkTask"),
          tip("contentsHeading", "contentsHeading"),
          tip("pageTab", "pageTab"),
          tip("recentTab", "recentTab"),
          tip("putInOrder", "putInOrder"),
        ],
      },
    ],
  },
  {
    id: "learn",
    title: "notebooks.tips.section.learn",
    collections: [
      {
        id: "study",
        title: "notebooks.tips.collection.study",
        tips: [
          tip("coverTape", "coverTape"),
          tip("tapeFill", "tapeFill"),
          tip("tapeEye", "tapeEye"),
          tip("snap", "snap"),
          tip("holdWord", "holdWord"),
          tip("hear", "hear"),
          tip("onlineTranscribe", "onlineTranscribe"),
          tip("laser", "laser"),
          tip("savedLaser", "savedLaser"),
          tip("tapeMagnet", "tapeMagnet"),
          tip("tapeExport", "tapeExport"),
          tip("copyHighlighted", "copyHighlighted"),
          tip("askSelection", "askSelection"),
          tip("translate", "translate"),
          tip("dictionary", "dictionary"),
          tip("pasteTranscript", "pasteTranscript"),
          tip("flashcards", "flashcards"),
          tip("askWord", "askWord"),
          tip("commentCard", "commentCard"),
        ],
      },
      {
        id: "find",
        title: "notebooks.tips.collection.find",
        tips: [
          tip("homeSearch", "homeSearch"),
          tip("copyPageLink", "copyPageLink"),
          tip("spotLink", "spotLink"),
          tip("linkTo", "linkTo"),
          tip("inkLink", "inkLink"),
          tip("embedPages", "embedPages"),
          tip("textNote", "textNote"),
          tip("noteLasso", "noteLasso"),
          tip("noteContents", "noteContents"),
          tip("noteFind", "noteFind"),
          tip("noteMove", "noteMove"),
          tip("handwriteHere", "handwriteHere"),
          tip("frameEmbed", "frameEmbed"),
          tip("pdfLinks", "pdfLinks"),
          tip("learnWriting", "learnWriting"),
          tip("homeAsk", "homeAsk"),
        ],
      },
      {
        id: "maths",
        title: "notebooks.tips.collection.maths",
        tips: [
          tip("calc", "calc"),
          tip("sumGlow", "sumGlow"),
          tip("columnSums", "columnSums"),
          tip("solveLetter", "solveLetter"),
          tip("basicCalc", "basicCalc"),
          tip("insertGraph", "insertGraph"),
          tip("graphFit", "graphFit"),
          tip("graphPin", "graphPin"),
          tip("graphPopOut", "graphPopOut"),
        ],
      },
    ],
  },
  {
    id: "draw",
    title: "notebooks.tips.section.draw",
    collections: [
      {
        id: "shapes",
        title: "notebooks.tips.collection.shapes",
        tips: [
          tip("typeInShape", "typeInShape"),
          tip("fillTool", "fillTool"),
          tip("linkedShapes", "linkedShapes"),
          tip("shapeSnap", "shapeSnap"),
          tip("cornerPoints", "cornerPoints"),
          tip("bendCurves", "bendCurves"),
          tip("tableTab", "tableTab"),
          tip("tableResize", "tableResize"),
          tip("tableFill", "tableFill"),
        ],
      },
      {
        id: "tools",
        title: "notebooks.tips.collection.tools",
        tips: [
          tip("eraseHighlightOnly", "eraseHighlightOnly"),
          tip("eraseLine", "eraseLine"),
          tip("rulerUse", "rulerUse"),
          tip("rulerDial", "rulerDial"),
          tip("rulerKinds", "rulerKinds"),
          tip("eraseKinds", "eraseKinds"),
          tip("clearKinds", "clearKinds"),
          tip("cornerSize", "cornerSize"),
        ],
      },
      {
        id: "yours",
        title: "notebooks.tips.collection.yours",
        tips: [
          tip("savedPens", "savedPens"),
          tip("penOnBar", "penOnBar"),
          tip("penOrder", "penOrder"),
          tip("hiddenPens", "hiddenPens"),
          tip("colourOff", "colourOff"),
          tip("colourOrder", "colourOrder"),
          tip("pillDock", "pillDock"),
          tip("customizeBar", "customizeBar"),
          tip("lockToolbar", "lockToolbar"),
          tip("keepOptions", "keepOptions"),
          tip("holdToolbar", "holdToolbar"),
          tip("moreToolsMenu", "moreToolsMenu"),
          tip("looks", "looks"),
          tip("toolbarEdge", "toolbarEdge"),
          tip("dockOptions", "dockOptions"),
          tip("dockColours", "dockColours"),
          tip("shortcutSheet", "shortcutSheet"),
          tip("spaceDrag", "spaceDrag"),
          tip("shiftErase", "shiftErase"),
          tip("altZoom", "altZoom"),
        ],
      },
    ],
  },
];

/** Every collection, in reading order: the pager runs on from one to the next. */
export const TIP_COLLECTIONS: readonly TipCollection[] = TIP_SECTIONS.flatMap((s) => s.collections);

/** Newest first. Every release with something to show adds an entry. */
export const RELEASE_HIGHLIGHTS: readonly ReleaseHighlights[] = [
  {
    version: "3.3.1",
    tips: [
      tip("shapeContent", "shapeContent"),
      tip("flashcards", "flashcards"),
      tip("askWord", "askWord"),
      tip("homeAsk", "homeAsk"),
      tip("putInOrder", "putInOrder"),
      tip("lassoPages", "lassoPages"),
      tip("commentCard", "commentCard"),
      tip("cornerSize", "cornerSize"),
      tip("recentTab", "recentTab"),
      tip("twoPages", "twoPages"),
      tip("playGif", "playGif"),
      tip("tableFill", "tableFill"),
    ],
  },
  {
    version: "3.3.0",
    tips: [
      tip("flashcards", "flashcards"),
      tip("askWord", "askWord"),
      tip("homeAsk", "homeAsk"),
      tip("putInOrder", "putInOrder"),
      tip("lassoPages", "lassoPages"),
      tip("commentCard", "commentCard"),
      tip("cornerSize", "cornerSize"),
      tip("recentTab", "recentTab"),
      tip("twoPages", "twoPages"),
      tip("playGif", "playGif"),
      tip("tableFill", "tableFill"),
      tip("tapeFill", "tapeFill"),
    ],
  },
  {
    version: "3.2.0",
    tips: [
      tip("noteLasso", "noteLasso"),
      tip("noteContents", "noteContents"),
      tip("noteFind", "noteFind"),
      tip("noteMove", "noteMove"),
      tip("spotLink", "spotLink"),
      tip("addCover", "addCover"),
      tip("pdfPick", "pdfPick"),
      tip("fingerTaps", "fingerTaps"),
      tip("colourOrder", "colourOrder"),
    ],
  },
  {
    version: "3.1.0",
    tips: [
      tip("grape3", "grape3"),
      tip("boardLayers", "boardLayers"),
      tip("arrangePage", "arrangePage"),
      tip("roomBelow", "roomBelow"),
      tip("pageMenu", "pageMenu"),
      tip("textHeight", "textHeight"),
      tip("exportClean", "exportClean"),
      tip("pdfPassword", "pdfPassword"),
      tip("dictionary", "dictionary"),
      tip("hiddenPens", "hiddenPens"),
      tip("typedEquation", "typedEquation"),
      tip("looks", "looks"),
    ],
  },
  {
    version: "3.0.0",
    tips: [
      tip("textNote", "textNote"),
      tip("handwriteHere", "handwriteHere"),
      tip("beautify", "beautify"),
      tip("pdfTabs", "pdfTabs"),
      tip("translate", "translate"),
      tip("writeInHand", "writeInHand"),
      tip("writingGuides", "writingGuides"),
      tip("holdToolbar", "holdToolbar"),
      tip("eraseKinds", "eraseKinds"),
      tip("spelling", "spelling"),
      tip("stickerFavorites", "stickerFavorites"),
      tip("companionPdf", "companionPdf"),
    ],
  },
  {
    version: "2.10.0",
    tips: [
      tip("boardsInFile", "boardsInFile"),
      tip("frameEmbed", "frameEmbed"),
      tip("markdownText", "markdownText"),
      tip("penOnBar", "penOnBar"),
      tip("curvedElbow", "curvedElbow"),
      tip("onlineTranscribe", "onlineTranscribe"),
      tip("tryGesture", "tryGesture"),
      tip("dockColours", "dockColours"),
      tip("widthPresets", "widthPresets"),
    ],
  },
  {
    // 2.9.0's card missed most of that release and could ignore taps: 2.9.1
    // shows all of 2.9 again, to those who closed the first card too.
    version: "2.9.1",
    tips: [
      tip("looks", "looks"),
      tip("sumGlow", "sumGlow"),
      tip("insertGraph", "insertGraph"),
      tip("solveLetter", "solveLetter"),
      tip("lassoTray", "lassoTray"),
      tip("curvedElbow", "curvedElbow"),
      tip("lineUpMoves", "lineUpMoves"),
      tip("lockFit", "lockFit"),
    ],
  },
  {
    version: "2.9.0",
    tips: [
      tip("curvedElbow", "curvedElbow"),
      tip("lineUpMoves", "lineUpMoves"),
      tip("lockFit", "lockFit"),
    ],
  },
  {
    version: "2.8.3",
    tips: [
      tip("typedEquation", "typedEquation"),
      tip("textTurns", "textTurns"),
      tip("lineSpacing", "lineSpacing"),
      tip("snap", "snap"),
      tip("homeSearch", "homeSearch"),
      tip("holdWord", "holdWord"),
      tip("tapeMagnet", "tapeMagnet"),
      tip("embedPages", "embedPages"),
    ],
  },
  {
    version: "2.8.2",
    tips: [
      tip("typeInShape", "typeInShape"),
      tip("linkedShapes", "linkedShapes"),
      tip("bendCurves", "bendCurves"),
      tip("margins", "margins"),
    ],
  },
];

/** Counts every release: Home's card shown again on request. */
export const EARLIEST_NEWS = "0.0.0";

/** Most highlights Home's sideways row and its pager will carry. */
export const MAX_HIGHLIGHTS = 12;

/** The newest release the highlights cover, or null. */
export function latestHighlighted(
  since: string,
  current: string,
  releases: readonly ReleaseHighlights[] = RELEASE_HIGHLIGHTS,
): string | null {
  return inRange(since, current, releases)[0]?.version ?? null;
}

function inRange(
  since: string,
  current: string,
  releases: readonly ReleaseHighlights[],
): readonly ReleaseHighlights[] {
  if (since === "") return [];
  return releases.filter(
    (release) =>
      compareVersions(release.version, since) > 0 && compareVersions(release.version, current) <= 0,
  );
}

/** What is new after `since`, up to `current`: newest first, each tip once. */
export function highlightsSince(
  since: string,
  current: string,
  releases: readonly ReleaseHighlights[] = RELEASE_HIGHLIGHTS,
): Tip[] {
  const seen = new Set<string>();
  const tips: Tip[] = [];
  for (const release of inRange(since, current, releases)) {
    for (const item of release.tips) {
      if (seen.has(item.id)) continue;
      seen.add(item.id);
      tips.push(item);
    }
  }
  return tips.slice(0, MAX_HIGHLIGHTS);
}

/** The version news should count from after an update, "" when there is none to wait for. */
export function nextNewsSince(input: {
  firstInstall: boolean;
  lastSeen: string;
  pending: string;
  current: string;
}): string {
  const { firstInstall, lastSeen, pending, current } = input;
  if (firstInstall) return "";
  // News still unread from an earlier update keeps its older starting point.
  if (pending !== "") return pending;
  return lastSeen !== current ? lastSeen : "";
}

/** The Simple look offer: once, to someone who has neither got it nor answered it. */
export function simpleOfferDue(settings: {
  simpleLook: boolean;
  simpleLookHinted: boolean;
}): boolean {
  return !settings.simpleLook && !settings.simpleLookHinted;
}

export type HomeCardKind = "news" | "announcement" | "simple";

/** One card at a time. An update's news comes first, then an announcement, then the offer. */
export function homeCardKind(
  hasNews: boolean,
  announced: boolean,
  offerDue: boolean,
): HomeCardKind | null {
  if (hasNews) return "news";
  if (announced) return "announcement";
  return offerDue ? "simple" : null;
}

/**
 * Whether Home shows its card, never over search results. An update's news
 * shows in whichever folder Home has open: Home with the rail reopens in the
 * last folder used, so news kept to the top level was never seen (3.0.0, on
 * the iPad). An announcement does the same; the Simple look offer stays at the top level.
 */
export function homeCardShown(query: string, folder: string, kind: HomeCardKind | null): boolean {
  if (kind === null || query.trim() !== "") return false;
  return kind !== "simple" || folder === "";
}

/**
 * The toolbar button a highlighted tip's feature sits behind (a bar item's
 * id, toolbar-layout.ts). After an update that button carries a dot until
 * it is used, so the news is where the change is, not only on Home.
 */
export const TIP_CONTROLS: Readonly<Record<string, string>> = {
  looks: "settings",
  frameEmbed: "select",
  markdownText: "text",
  penOnBar: "pen",
  curvedElbow: "shape",
  onlineTranscribe: "record",
  widthPresets: "pen",
  insertGraph: "calculator",
  lockFit: "more",
  margins: "more",
  tapeMagnet: "tape",
  tapeFill: "tape",
  writingGuides: "accessories",
  eraseKinds: "eraser",
  clearKinds: "eraser",
  stickerFavorites: "accessories",
  translate: "accessories",
};

/** The buttons to dot for these highlights, each once, leaving out the ones used since. */
export function newsControls(tips: readonly Tip[], used: readonly string[]): string[] {
  const controls: string[] = [];
  for (const item of tips) {
    const control = TIP_CONTROLS[item.id];
    if (control && !used.includes(control) && !controls.includes(control)) controls.push(control);
  }
  return controls;
}
