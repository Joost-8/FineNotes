/**
 * The code behind every tip. PURE.
 *
 * A tip says what a gesture, a key or a menu row does, and twice one was
 * written from the changelog and described something the code did not have.
 * So each tip names the code that does what it claims: `"<file>#<name>"`,
 * the file from the repository's root and the name of a function, method,
 * class, constant or setting key declared in it, or a command's id. The
 * handler of the gesture, not the tip's own picture and not a file nearby.
 *
 * `tests/model/tip-handlers.test.ts` reads each file and fails when a name is
 * no longer declared there: rename or delete the code and the tip that
 * describes it has to be read again. A tip with two claims names both.
 *
 * Before adding a tip: find the handler, read it, and write the tip from what
 * it does.
 */

const SURFACE = "src/view/ink-surface.ts";
const VIEW = "src/view/ink-view.ts";
const TOOLBAR = "src/view/toolbar.ts";
const RECOGNIZER = "src/ink/shape-recognizer.ts";
const SIDEBAR = "src/view/page-sidebar.ts";
const HOME = "src/view/library-view.ts";
const EXPORT = "src/view/export-modal.ts";
const MORE = "src/view/more-panel.ts";
const GRAPH = "src/view/calculator-graph.ts";
const CALCULATOR = "src/view/calculator-popover.ts";
const CALC_NOTES = "src/view/calc-notes.ts";

export const TIP_HANDLERS = {
  // Start here.
  hold: [`${SURFACE}#snapHeldStroke`],
  scribble: [`${SURFACE}#scribbleErase`, "src/ink/scribble.ts#detectScribble"],
  undo: [`${SURFACE}#multiTap`],
  redoThree: [`${SURFACE}#multiTap`],
  circleLasso: [`${SURFACE}#noteCircleLoop`, `${SURFACE}#watchCircleHold`],
  pullPage: ["src/canvas/page-layout.ts#pullAddAllowed"],
  fillScreen: [`${SURFACE}#zoomOnDoubleTap`],
  lockFit: [`${MORE}#lockFitRow`, "src/canvas/scroll-physics.ts#heldSideways"],
  searchInk: [`${VIEW}#openSearch`],
  tapColour: [`${TOOLBAR}#penSwatch`],
  ribbon: [`${SIDEBAR}#tapThumb`],
  tryGesture: ["src/main.ts#tryFeature"],

  // Pen gestures.
  holdResize: [`${SURFACE}#snapHeldShape`],
  arcsHearts: [
    `${RECOGNIZER}#heartCandidate`,
    `${RECOGNIZER}#arcCandidate`,
    `${RECOGNIZER}#sectorCandidate`,
  ],
  arrow: [`${RECOGNIZER}#retraceArrowCandidate`],
  scribbleFill: [`${SURFACE}#scribbleFill`],
  pathArrow: [`${RECOGNIZER}#pathArrowCandidate`],
  curvedElbow: ["src/ink/connector-edit.ts#tracedArrow"],
  lineUpMoves: ["src/canvas/align-snap.ts#alignMove"],

  // Fingers.
  fingerPick: [
    `${SURFACE}#fingerPicksShape`,
    `${SURFACE}#fingerPicksTable`,
    `${SURFACE}#fingerPicksPicture`,
  ],
  fingerHoldMenu: [`${SURFACE}#fingerHeld`, `${SURFACE}#pressActions`],
  drawFinger: [`${MORE}#fingerDrawRow`, "src/input/finger-draw.ts#fingerDrawRole"],
  stylusOnly: [`${TOOLBAR}#toggleOnlyStylusMode`, "src/input/pointer-controller.ts#onlyStylus"],

  // Selecting.
  pasteHere: [`${SURFACE}#lassoHeld`],
  dragToPage: [`${SURFACE}#endGroupDrag`, `${SURFACE}#stepGroupDragScroll`],
  turnIntoText: [`${VIEW}#turnIntoText`],
  pinchSelection: [`${SURFACE}#stepGroupTurn`],
  turnKnob: [`${SURFACE}#knobGrabbed`],
  lassoFilter: [`${TOOLBAR}#renderLassoOptions`],
  shapeContent: [`${SURFACE}#withContent`, "src/canvas/shape-content.ts#withShapeContent"],
  copyStyle: [`${SURFACE}#copyStyle`, `${SURFACE}#paintAlong`],
  oneItem: [`${SURFACE}#pickStart`],
  lassoTray: [`${SURFACE}#groupActions`],
  correctWord: [`${SURFACE}#correctWordAction`],
  screenshotLasso: [`${SURFACE}#showEmptyLasso`],
  saveSticker: [`${SURFACE}#saveSelectionAsSticker`],
  lockPicture: [`${SURFACE}#lockSelectedImage`, `${SURFACE}#unlockImage`],
  playGif: ["src/view/gif-layer.ts#toggle"],
  pictureFront: [`${SURFACE}#setSelectedImageFront`, `${SURFACE}#setSelectedImageOpacity`],

  // Writing.
  checklist: [`${TOOLBAR}#renderTextLists`, `${SURFACE}#bindTextTask`],
  eyedropper: ["src/view/eyedropper.ts#Eyedropper"],
  widthMm: [`${TOOLBAR}#toggleWidthList`],
  widthPresets: [`${TOOLBAR}#editWidth`, `${TOOLBAR}#resetWidthPresets`],
  typedEquation: ["src/view/equation-editor.ts#EquationEditor"],
  markdownText: ["src/model/markdown-detect.ts#looksLikeMarkdown", `${SURFACE}#paintMarkdownView`],
  zoomBox: [`${SURFACE}#openZoomBox`],
  zoomFrame: [`${SURFACE}#onZoomTargetPointerMove`, `${SURFACE}#moveZoomPinch`],
  zoomAdvance: [`${SURFACE}#scheduleZoomAdvance`],
  insertSpace: [`${SURFACE}#dragSpace`],
  stabilization: [`${TOOLBAR}#renderStabilization`],
  chisel: [`${TOOLBAR}#renderHighlighterTip`],
  hideOptions: ["src/view/tool-return.ts#tucksOnWrite"],
  backToPen: ["src/view/tool-return.ts#toolAfterUse"],

  // Pages and export.
  reorder: ["src/view/page-drag.ts#PageDrag"],
  scan: [`${VIEW}#scanDocument`],
  dropPdf: [`${VIEW}#handleFileDrop`],
  importBooks: [`${HOME}#openNewMenu`, "src/view/import-notebook-modal.ts#openImportNotebookModal"],
  pageGrid: [`${SIDEBAR}#setOverview`, `${SIDEBAR}#setSelecting`],
  moveToNotebook: [`${SIDEBAR}#showMoveMenu`],
  margins: [`${VIEW}#openMarginPopover`],
  darkDesk: [`${MORE}#viewRows`, `${MORE}#deskRow`],
  newBoard: [`${HOME}#openNewMenu`, "src/model/board.ts#boardGrowth"],
  boardsInFile: [`${SIDEBAR}#setBoard`, "src/model/board.ts#newBoardPage"],
  boardLayers: ["src/view/board-layers-host.ts#toggle", "src/view/layers-panel.ts#render"],
  joinedPages: ["src/model/joined-pages.ts#SetJoinedPages"],
  twoPages: ["src/model/two-pages.ts#SetTwoUp", "src/canvas/page-pairs.ts#layoutPairs"],
  plainExport: [`${EXPORT}#templateSwitch`],
  pictureExport: [`${EXPORT}#formatControl`],
  pageNumbers: ["src/model/furniture.ts#SetFurniture"],
  saveTemplate: [`${VIEW}#savePageAsTemplate`],
  designPaper: ["src/view/template-picker.ts#openDesigner"],
  readOnly: ["src/model/read-only.ts#SetReadOnly"],

  // Organize.
  homePreview: [`${HOME}#showPreview`],
  homeDrag: [`${HOME}#makeDropTarget`],
  folderColour: [`${HOME}#openFolderMenu`, "src/view/folder-style-popover.ts#FolderStylePopover"],
  foldNote: [`${SURFACE}#foldSelectedNote`, `${SURFACE}#fingerOpensFoldedNote`],
  inkTask: [`${VIEW}#makeInkTask`],
  contentsHeading: [`${VIEW}#addSection`],
  pageTab: ["src/model/page-tabs.ts#SetPageTab"],

  // Cover, listen, highlight.
  coverTape: [`${SURFACE}#toggleTapeAt`],
  tapeFill: ["src/view/tape-tool.ts#read", "src/model/tape-shape.ts#filledTape"],
  tapeEye: [`${SURFACE}#showTapes`],
  snap: ["src/model/text-highlight.ts#textHighlightStrokes"],
  holdWord: [`${SURFACE}#pressSelectsText`],
  hear: ["src/view/note-audio.ts#onStrokeTap"],
  onlineTranscribe: ["src/settings-data.ts#speechService"],
  laser: [
    `${TOOLBAR}#renderPenMenu`,
    "src/canvas/laser-trail.ts#LaserTrail",
    `${TOOLBAR}#syncLaserSustain`,
  ],
  tapeMagnet: [`${SURFACE}#tapeTextAt`],
  tapeExport: [`${EXPORT}#tapesSwitch`],
  copyHighlighted: ["src/main.ts#copy-highlighted-text", `${VIEW}#copyHighlightedText`],
  askSelection: [`${VIEW}#askAboutSelection`],
  pasteTranscript: ["src/view/note-audio.ts#pasteTranscript"],

  // Find and link.
  homeSearch: [`${HOME}#fillPageHits`],
  copyPageLink: [`${VIEW}#copyPageLink`],
  spotLink: [`${SURFACE}#linkable`, "src/view/spot-links.ts#copySpotLink"],
  noteLasso: ["src/view/note-ink-pick.ts#InkPick"],
  noteContents: ["src/view/note-contents-panel.ts#NoteContents"],
  noteFind: ["src/view/note-find.ts#NoteFind", "src/search/note-find.ts#replaceHits"],
  noteMove: ["src/view/note-editor.ts#gripAt", "src/model/note-move.ts#moveGroup"],
  addCover: [`${VIEW}#addCover`, "src/model/add-cover.ts#canAddCover"],
  pdfPick: ["src/view/pdf-page-choice.ts#PdfPageChoice"],
  fingerTaps: [
    "src/input/finger-tap-action.ts#tapActionOf",
    "src/settings-data.ts#oneFingerDoubleTap",
  ],
  colourOrder: ["src/view/swatch-drag.ts#bindSwatchDrag", `${TOOLBAR}#movePenColors`],
  linkTo: [`${VIEW}#linkInk`],
  inkLink: [`${VIEW}#offerHandwrittenLinks`, `${SURFACE}#openLinkAt`],
  embedPages: ["src/view/page-embed.ts#PageEmbeds"],
  frameEmbed: [`${VIEW}#addRegion`, "src/view/page-actions.ts#copyRegionLink"],
  pdfLinks: [`${SURFACE}#followPdfLink`],
  learnWriting: ["src/main.ts#learn-handwriting", "src/view/learn-window.ts#LearnWindow"],

  // Maths.
  calc: [`${CALC_NOTES}#suggest`],
  sumGlow: ["src/view/calc-glow.ts#CalcGlow", "src/view/calc-card.ts#CalcCard"],
  solveLetter: [`${CALC_NOTES}#equationContent`],
  basicCalc: [`${CALCULATOR}#applyMode`],
  insertGraph: [`${CALCULATOR}#finishGraph`],
  graphFit: [`${GRAPH}#tap`],
  graphPin: [`${GRAPH}#pin`],
  graphPopOut: ["src/view/graph-window.ts#GraphWindow"],

  // Shapes and tables.
  typeInShape: [`${SURFACE}#editShapeLabel`],
  fillTool: [`${SURFACE}#fillAt`],
  linkedShapes: [`${SURFACE}#grabLinkDot`],
  shapeSnap: ["src/ink/shape-snap.ts#snapTargets"],
  cornerPoints: [`${SURFACE}#grabShapePoint`],
  bendCurves: ["src/ink/shape-points.ts#curveHandles"],
  tableTab: [`${SURFACE}#stepCellEdit`],
  tableResize: ["src/view/table-cell-editor.ts#placeGrips"],
  tableFill: ["src/view/table-fill-panel.ts#render"],

  // Rulers and erasers.
  eraseHighlightOnly: [`${TOOLBAR}#toggleEraserFilterList`],
  eraseLine: ["src/canvas/ruled-ink.ts#RuledEraser"],
  rulerUse: ["src/view/ruler-overlay.ts#RulerOverlay"],
  rulerKinds: [`${TOOLBAR}#renderRulerOptions`],

  // Make it yours.
  savedPens: [`${TOOLBAR}#toggleSavedPens`, `${TOOLBAR}#pressPenKey`],
  penOnBar: [`${TOOLBAR}#togglePenSlot`, `${TOOLBAR}#savedPenPin`],
  penOrder: ["src/view/pen-type-drag.ts#bindPenTypeDrag"],
  colourOff: ["src/view/swatch-drag.ts#bindSwatchDrag"],
  pillDock: ["src/view/pill-drag.ts#bindPillDrag"],
  customizeBar: ["src/view/toolbar-edit.ts#ToolbarEditor"],
  looks: ["src/model/look.ts#lookClasses"],
  toolbarEdge: ["src/view/toolbar-edit.ts#barDocks"],
  dockOptions: [`${TOOLBAR}#setPillRow`],
  dockColours: [`${TOOLBAR}#buildPenOptions`],
  shortcutSheet: [`${VIEW}#toggleShortcuts`],
  spaceDrag: [`${SURFACE}#setHand`],
  shiftErase: ["src/input/pen-modifiers.ts#pressOverride"],
  altZoom: ["src/input/pen-modifiers.ts#dragZoom"],

  // Shown in What's new only.
  textTurns: [`${SURFACE}#startTextTurn`],
  lineSpacing: ["src/canvas/paper-style.ts#typedSpacing"],

  // 3.0.0.
  textNote: ["src/main.ts#createTextNote"],
  handwriteHere: [
    "src/view/handwrite-here.ts#insertInlineHandwriting",
    "src/view/handwrite-here.ts#registerHandwriteHere",
  ],
  beautify: [`${SURFACE}#beautifySelection`, `${SURFACE}#beautifyWordAction`],
  writeInHand: ["src/view/write-in-hand.ts#turnTextBox"],
  pdfTabs: ["src/model/beside-pdfs.ts#attachPdf", "src/view/pdf-tab-strip.ts#PdfTabStrip"],
  translate: [`${SURFACE}#translateAction`],
  writingGuides: [`${TOOLBAR}#addGuidesButton`],
  holdToolbar: [
    "src/view/bar-direct-gestures.ts#bindDirectBarGestures",
    "src/view/toolbar-lock.ts#setToolbarLocked",
  ],
  eraseKinds: [
    "src/ink/stroke-eraser.ts#ERASER_FILTER_KEYS",
    "src/view/eraser-filter-ui.ts#renderEraserFilter",
  ],
  clearKinds: [
    "src/view/clear-kinds-ui.ts#renderClearKinds",
    "src/model/clear-kinds.ts#clearKindsCommand",
  ],
  stickerFavorites: [
    "src/view/sticker-modal.ts#StickerModal",
    "src/model/sticker-shelf.ts#RECENT_STICKERS_MAX",
  ],
  grape3: [
    "src/recognition/hwr/math-route.ts#isMathsLine",
    "src/view/handwriting-learning.ts#offerNewGrape",
  ],
  spelling: [`${SURFACE}#setWordFlags`, "src/view/word-check.ts#spellingOf"],
  companionPdf: ["src/view/companion-session.ts#keepUpdated"],

  // After 3.0.0.
  copyOut: [
    "src/view/system-clipboard.ts#writeSelectionText",
    "src/view/picture-clipboard.ts#copySelectionPngToSystemClipboard",
  ],
  penCursor: [`${TOOLBAR}#renderPenSettings`, "src/view/pen-cursor.ts#drawsPenHoverCursor"],
  savedLaser: ["src/model/saved-laser.ts#laserDraft", `${TOOLBAR}#savedPenPin`],
  lockToolbar: ["src/view/toolbar-lock.ts#setToolbarLocked"],
  keepOptions: [`${TOOLBAR}#sharedOptions`, "src/settings-data.ts#keepOptionsAcrossTools"],
  columnSums: ["src/model/column-sum.ts#columnTotal", "src/model/column-sum.ts#isPlusSign"],
  rememberedWords: ["src/recognition/hwr/personal-words.ts#personalWords"],
  // 3.1.0.
  arrangePage: [
    "src/view/arrange-modal.ts#ArrangeModal",
    "src/model/arrange-snap.ts#snapSheetEdge",
    "src/model/arrange-snap.ts#snapFrameResize",
  ],
  roomBelow: [
    "src/view/pdf-import-modal.ts#chooseRoom",
    "src/view/margin-popover.ts#MarginPopover",
  ],
  pageMenu: [
    "src/model/page-turn.ts#TurnPage",
    "src/model/page-clipboard.ts#pageForClipboard",
    `${SIDEBAR}#showMenu`,
  ],
  textHeight: ["src/canvas/text-box-handles.ts#dragEdge"],
  exportClean: ["src/model/clean-page.ts#withoutAnnotations", `${EXPORT}#annotationsSwitch`],
  pdfPassword: [
    "src/view/pdf-password.ts#PdfPasswords",
    "src/view/pdf-password.ts#PDF_PASSWORDS_SECRET_ID",
  ],
  dictionary: ["src/translate/dictionary.ts#meanings", "src/view/translate-window.ts#showMeanings"],
  hiddenPens: ["src/model/pen-put-away.ts#putAway", "src/view/put-away-drag.ts#bindPutAwayDrag"],
  moreToolsMenu: [
    "src/view/more-tools-rows.ts#addRowCaret",
    "src/view/more-tools-drop.ts#carryTarget",
  ],
  rulerDial: ["src/canvas/ruler-badge.ts#badgeAngle", "src/canvas/ruler-turn.ts#turnAboutMiddle"],
  flashcards: [
    "src/view/flashcards-modal.ts#FlashcardsModal",
    "src/model/flashcards/schedule.ts#nextMemory",
  ],
  lassoPages: [
    "src/canvas/spread-selection.ts#gatherSelection",
    "src/canvas/spread-selection.ts#moveSpread",
  ],
  commentCard: ["src/view/comment-layer.ts#CommentLayer"],
  cornerSize: ["src/view/corner-grip.ts#CornerGrip"],
  askWord: ["src/recognition/ask-point.ts#markStroke"],
  homeAsk: ["src/view/home-ask.ts#HomeAsk"],
  recentTab: [
    "src/view/empty-tab-home-button.ts#EmptyTabHomeButton",
    "src/view/home-leaf.ts#newHomeLeaf",
  ],
  putInOrder: ["src/view/library-ai.ts#LibraryAi"],
} as const satisfies Readonly<Record<string, readonly [string, ...string[]]>>;

/** A tip's id: only one with its code named here can be made (`tip` in tips.ts). */
export type TipId = keyof typeof TIP_HANDLERS;
