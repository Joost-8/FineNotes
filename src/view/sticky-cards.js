/* global window, document, navigator, performance, Event, MutationObserver, NodeFilter, HTMLElement, Window, getComputedStyle, AbortController, createImageBitmap */
// Sticky Cards 1.4.3, adapted to the FineNotes plugin lifecycle.
import { t } from "../i18n/translate";
import { Setting, Platform } from "obsidian";

const FOLD_STORAGE_KEY = "finenotes-sticky-cards:folded-v1";
const WIDTH_STORAGE_KEY = "finenotes-sticky-cards:widths-v1";
const HEIGHT_STORAGE_KEY = "finenotes-sticky-cards:heights-v1";
const FOLDED_HEIGHT_STORAGE_KEY = "finenotes-sticky-cards:folded-heights-v1";
const STYLE_ELEMENT_ID = "fnsc-injected-style-v8";
const MAX_STORAGE_ENTRIES = 2000;
const CARD_MARKER = "\u2063";
const CARD_MARKER_RE = /^\u2063/;
const PIN_LINE_RE = /^(?:\u2063\s*)?(?:\u{1F4CC}\uFE0F?\s*)/u;
const HEADING_RE = /^#{1,6}\s+/;
const ARABIC_RUN_RE = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF]/;
const DEFAULT_PAGE_WIDTH = 1086;
const MIN_RENDER_FONT_PX = 16;
const MIN_ARROW_TARGET_PX = 28;

const DEFAULT_SETTINGS = {
  enabled: true,
  convertTextToolPin: false,
  defaultFolded: false,
  cardFontSize: 9.5,
  cardWidth: 260,
  headerBg: "#faf8f4",
  accentColor: "#1e5a52",
  highlightBg: "#fff1a8",
};

function blankStickyTextBoxes(boxes) {
  return (boxes || []).map((tb) => (isStickyText(tb?.text) ? { ...tb, text: "" } : tb));
}

function fitCardToPage(x, width, pageWidth) {
  if (x + width <= pageWidth - 6) return { x, width };
  if (width <= pageWidth - 12) return { x: Math.max(6, pageWidth - width - 6), width };
  return { x: 6, width: Math.max(0, pageWidth - 12) };
}

const INJECTED_CSS = `/* FineNotes Sticky Cards v1.4.3 — unified stylesheet (kept 100% in sync with INJECTED_CSS) */

/* Keep .goodobsidian-textboxes z-index auto so ink overlay (5), editing cards (15),
   held Lasso cards (20), and FineNotes selection UI / context menus (50-60) layer cleanly */
.goodobsidian-textboxes {
  z-index: auto !important;
}
.goodobsidian-paper > .fnsc-ink-overlay {
  position: absolute !important;
  top: 0 !important;
  left: 0 !important;
  z-index: 5 !important;
  pointer-events: none !important;
  touch-action: none !important;
  mix-blend-mode: multiply !important;
  transform-origin: 0 0 !important;
  will-change: transform !important;
}
.goodobsidian-selection-ui {
  z-index: 50 !important;
}
.goodobsidian-selection-bar,
.goodobsidian-selection-menu,
.goodobsidian-empty-lasso-pill {
  z-index: 60 !important;
}

.goodobsidian-page-textbox.fnsc-active {
  width: var(--fnsc-box-w, auto) !important;
  height: var(--fnsc-box-h, auto) !important;
  min-width: 0 !important;
  max-width: none !important;
  min-height: 0 !important;
  max-height: none !important;
  right: auto !important;
  bottom: auto !important;
  margin: 0 !important;
  padding: 0 !important;
  border: none !important;
  outline: none !important;
  box-shadow: none !important;
  background: transparent !important;
  overflow: visible !important;
  box-sizing: border-box !important;
  direction: ltr !important;
  pointer-events: auto !important;
  z-index: 1 !important;
}

.goodobsidian-page-textbox.fnsc-active.fnsc-folded { z-index: 2 !important; }
.goodobsidian-page-textbox.fnsc-active:not(.fnsc-folded) { z-index: 3 !important; }

.goodobsidian-page-textbox.fnsc-active.fnsc-editing {
  z-index: 15 !important;
}

.goodobsidian-page-textbox.fnsc-active.is-held {
  z-index: 20 !important;
}

/* Completely suppress FineNotes native textarea, markdown canvas, view, and unselected handles */
.goodobsidian-page-textbox.fnsc-active > .goodobsidian-page-textbox-input {
  position: absolute !important;
  top: 0 !important;
  left: 0 !important;
  width: 1px !important;
  height: 1px !important;
  min-width: 0 !important;
  min-height: 0 !important;
  max-width: 1px !important;
  max-height: 1px !important;
  padding: 0 !important;
  margin: 0 !important;
  border: none !important;
  outline: none !important;
  opacity: 0 !important;
  pointer-events: none !important;
  overflow: hidden !important;
  resize: none !important;
  transform: none !important;
  z-index: -1 !important;
}

.goodobsidian-page-textbox.fnsc-active > .goodobsidian-page-textbox-md,
.goodobsidian-page-textbox.fnsc-active > .goodobsidian-page-textbox-view,
.goodobsidian-page-textbox.fnsc-active:not(.is-held) > .goodobsidian-page-textbox-handle,
.goodobsidian-page-textbox.fnsc-active.fnsc-editing > .goodobsidian-page-textbox-handle {
  display: none !important;
  pointer-events: none !important;
}

/* Show FineNotes native horizontal/vertical/corner/rotate handles when selected with Lasso */
.goodobsidian-page-textbox.fnsc-active.is-held:not(.fnsc-editing) > .goodobsidian-page-textbox-handle.is-side,
.goodobsidian-page-textbox.fnsc-active.is-held:not(.fnsc-editing) > .goodobsidian-page-textbox-handle.is-corner,
.goodobsidian-page-textbox.fnsc-active.is-held:not(.fnsc-editing) > .goodobsidian-page-textbox-handle.is-knob {
  display: block !important;
  pointer-events: auto !important;
  touch-action: none !important;
  z-index: 25 !important;
}
.goodobsidian-page-textbox.fnsc-active.is-held:not(.fnsc-editing) > .goodobsidian-page-textbox-handle.is-corner {
  z-index: 27 !important;
}
.goodobsidian-page-textbox.fnsc-active.is-held.fnsc-folded:not(.fnsc-editing) > .goodobsidian-page-textbox-handle.is-side:is(.is-w, .is-e) {
  top: 0 !important;
  bottom: 0 !important;
  min-height: 24px !important;
}
.goodobsidian-page-textbox.fnsc-active.is-held:not(.fnsc-editing) > .fnsc-card {
  outline: 1.5px solid var(--interactive-accent, #1e5a52) !important;
  outline-offset: 0px !important;
}
.goodobsidian-page-textbox.fnsc-active.is-held .fnsc-resize-handle {
  display: none !important;
}

.goodobsidian-page-textbox.fnsc-active:focus,
.goodobsidian-page-textbox.fnsc-active:focus-within {
  border: none !important;
  outline: none !important;
  box-shadow: none !important;
}

.goodobsidian-page-textbox.fnsc-active:focus-within > .fnsc-card {
  display: block !important;
}

/* Sticky Card Shell — 100% solid opaque white, laid out at >=16px and scaled via transform */
.goodobsidian-page-textbox.fnsc-active > .fnsc-card {
  position: absolute !important;
  top: 0 !important;
  left: 0 !important;
  width: var(--fnsc-card-w, 260px) !important;
  min-width: 0 !important;
  max-width: none !important;
  margin: 0 !important;
  box-sizing: border-box !important;
  font-size: var(--fnsc-fs, 16px) !important;
  line-height: 1.48 !important;
  font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif !important;
  color: #1f2328 !important;
  background: #ffffff !important;
  background-color: #ffffff !important;
  opacity: 1 !important;
  mix-blend-mode: normal !important;
  border: 1px solid rgba(30, 90, 82, 0.22) !important;
  border-radius: 0.62em !important;
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.06) !important;
  overflow: visible !important;
  direction: ltr !important;
  text-align: left !important;
  pointer-events: auto !important;
  user-select: none !important;
  -webkit-user-select: none !important;
  -webkit-text-size-adjust: none !important;
  text-size-adjust: none !important;
  -webkit-font-smoothing: antialiased !important;
}

/* Collapsed card: wide horizontal bar, opaque cream background */
.goodobsidian-page-textbox.fnsc-active > .fnsc-card.is-folded {
  width: var(--fnsc-card-w, 260px) !important;
  min-width: 0 !important;
  max-width: none !important;
  background: var(--fnsc-head-bg, #faf8f4) !important;
  background-color: var(--fnsc-head-bg, #faf8f4) !important;
  opacity: 1 !important;
}

.goodobsidian-page-textbox.fnsc-active > .fnsc-card.fnsc-custom-h {
  height: var(--fnsc-card-h) !important;
  display: flex !important;
  flex-direction: column !important;
}
.goodobsidian-page-textbox.fnsc-active > .fnsc-card.fnsc-custom-h > .fnsc-body {
  flex: 1 1 auto !important;
  min-height: 0 !important;
  overflow-y: auto !important;
}
.goodobsidian-page-textbox.fnsc-active > .fnsc-card.is-folded.fnsc-custom-h > .fnsc-head {
  flex: 1 1 auto !important;
  height: 100% !important;
}

.goodobsidian-page-textbox.fnsc-active > .fnsc-card.fnsc-editing {
  width: var(--fnsc-card-w, 260px) !important;
  background: #ffffff !important;
  background-color: #ffffff !important;
  opacity: 1 !important;
  border: 1.5px solid var(--fnsc-accent, #1e5a52) !important;
  box-shadow: 0 4px 16px rgba(30, 90, 82, 0.16) !important;
  pointer-events: auto !important;
  user-select: text !important;
  -webkit-user-select: text !important;
}

/* Header */
.goodobsidian-page-textbox.fnsc-active .fnsc-head {
  display: flex !important;
  align-items: center !important;
  justify-content: space-between !important;
  gap: 0.45em !important;
  padding: 0.36em 0.58em !important;
  background: var(--fnsc-head-bg, #faf8f4) !important;
  background-color: var(--fnsc-head-bg, #faf8f4) !important;
  border-bottom: 1px solid rgba(30, 90, 82, 0.11) !important;
  border-radius: 0.62em 0.62em 0 0 !important;
  cursor: pointer !important;
  pointer-events: auto !important;
  min-width: 0 !important;
  box-sizing: border-box !important;
  touch-action: pan-x pan-y pinch-zoom;
}

.goodobsidian-page-textbox.fnsc-active .fnsc-card.is-folded .fnsc-head {
  border-bottom: none !important;
  padding: 0.32em 0.58em !important;
}

.goodobsidian-page-textbox.fnsc-active .fnsc-card.fnsc-editing .fnsc-head {
  cursor: default !important;
}

.goodobsidian-page-textbox.fnsc-active .fnsc-head-left {
  display: flex !important;
  align-items: center !important;
  flex-wrap: wrap !important;
  gap: 0.28em !important;
  min-width: 0 !important;
  flex: 1 1 auto !important;
}

/* Collapsed default horizontal bar: single-line title & gloss without tall square wrapping */
.goodobsidian-page-textbox.fnsc-active .fnsc-card.is-folded:not(.fnsc-folded-tall) .fnsc-head-left {
  flex-wrap: nowrap !important;
  overflow: hidden !important;
}
.goodobsidian-page-textbox.fnsc-active .fnsc-card.is-folded:not(.fnsc-folded-tall) .fnsc-title {
  white-space: nowrap !important;
  overflow: hidden !important;
  text-overflow: ellipsis !important;
  flex: 0 1 auto !important;
  word-break: normal !important;
}
.goodobsidian-page-textbox.fnsc-active .fnsc-card.is-folded:not(.fnsc-folded-tall) .fnsc-gloss {
  white-space: nowrap !important;
  overflow: hidden !important;
  text-overflow: ellipsis !important;
  flex: 0 1 auto !important;
  max-width: 45% !important;
  word-break: normal !important;
}

.goodobsidian-page-textbox.fnsc-active .fnsc-drag-handle {
  display: inline-flex !important;
  align-items: center !important;
  justify-content: center !important;
  color: rgba(30, 90, 82, 0.42) !important;
  font-size: 0.92em !important;
  line-height: 1 !important;
  padding: 0.1em 0.14em 0.1em 0 !important;
  cursor: grab !important;
  touch-action: none !important;
  flex: 0 0 auto !important;
}

.goodobsidian-page-textbox.fnsc-active .fnsc-drag-handle:active {
  cursor: grabbing !important;
  color: var(--fnsc-accent, #1e5a52) !important;
}

.goodobsidian-page-textbox.fnsc-active .fnsc-drag-handle.is-hidden {
  display: none !important;
}

.goodobsidian-page-textbox.fnsc-active .fnsc-title {
  font-weight: 700 !important;
  color: #181b1f !important;
  word-break: break-word !important;
  min-width: 0 !important;
  pointer-events: auto !important;
}

.goodobsidian-page-textbox.fnsc-active .fnsc-gloss {
  font-weight: 400 !important;
  color: #6b655c !important;
  word-break: break-word !important;
  min-width: 0 !important;
  pointer-events: auto !important;
}

.goodobsidian-page-textbox.fnsc-active .fnsc-head-right {
  display: flex !important;
  align-items: center !important;
  gap: 0.32em !important;
  flex: 0 0 auto !important;
  margin-left: 0.25em !important;
}

.goodobsidian-page-textbox.fnsc-active .fnsc-arrow {
  display: inline-flex !important;
  align-items: center !important;
  justify-content: center !important;
  font-size: 0.95em !important;
  line-height: 1 !important;
  color: var(--fnsc-accent, #1e5a52) !important;
  position: relative !important;
  z-index: 5 !important;
  width: 1.55em !important;
  height: 1.55em !important;
  flex: 0 0 1.55em !important;
  border-radius: 0 !important;
  touch-action: manipulation !important;
  cursor: pointer !important;
  pointer-events: auto !important;
}

.goodobsidian-page-textbox.fnsc-active .fnsc-arrow::before {
  content: "" !important;
  position: absolute !important;
  top: 50% !important;
  left: 50% !important;
  transform: translate(-50%, -50%) !important;
  width: var(--fnsc-arrow-target, 28px) !important;
  height: var(--fnsc-arrow-target, 28px) !important;
  pointer-events: auto !important;
}

.goodobsidian-page-textbox.fnsc-active .fnsc-arrow > span {
  transition: transform 0.16s ease !important;
  pointer-events: none !important;
}

.goodobsidian-page-textbox.fnsc-active .fnsc-card.is-folded .fnsc-arrow > span {
  transform: rotate(180deg) !important;
}

/* Inline WYSIWYG Header Fields (only while editing) */
.goodobsidian-page-textbox.fnsc-active .fnsc-title[contenteditable="true"],
.goodobsidian-page-textbox.fnsc-active .fnsc-gloss[contenteditable="true"] {
  outline: none !important;
  background: #ffffff !important;
  border: 1px dashed rgba(30, 90, 82, 0.35) !important;
  border-radius: 0.25em !important;
  padding: 0.08em 0.32em !important;
  min-width: 4.5em !important;
  flex: 1 1 auto !important;
  cursor: text !important;
  display: inline-block !important;
  pointer-events: auto !important;
  user-select: text !important;
  -webkit-user-select: text !important;
}

.goodobsidian-page-textbox.fnsc-active .fnsc-title[contenteditable="true"]:empty::before,
.goodobsidian-page-textbox.fnsc-active .fnsc-gloss[contenteditable="true"]:empty::before {
  content: attr(data-placeholder);
  color: rgba(107, 101, 92, 0.55);
  font-weight: 400;
  pointer-events: none;
}

/* WYSIWYG Formatting Toolbar */
.goodobsidian-page-textbox.fnsc-active .fnsc-toolbar {
  display: none !important;
  align-items: center !important;
  flex-wrap: wrap !important;
  gap: 0.22em !important;
  padding: 0.28em 0.5em !important;
  background: #f4f1ea !important;
  border-bottom: 1px solid rgba(30, 90, 82, 0.12) !important;
  pointer-events: auto !important;
}

.goodobsidian-page-textbox.fnsc-active .fnsc-card.fnsc-editing .fnsc-toolbar {
  display: flex !important;
}

.goodobsidian-page-textbox.fnsc-active .fnsc-tb-btn {
  appearance: none !important;
  -webkit-appearance: none !important;
  background: #ffffff !important;
  border: 1px solid rgba(30, 90, 82, 0.2) !important;
  border-radius: 0.28em !important;
  color: #1f2328 !important;
  font-size: 0.84em !important;
  line-height: 1.1 !important;
  padding: 0.22em 0.42em !important;
  margin: 0 !important;
  min-width: 1.75em !important;
  min-height: 0 !important;
  height: auto !important;
  cursor: pointer !important;
  pointer-events: auto !important;
  box-shadow: none !important;
  display: inline-flex !important;
  align-items: center !important;
  justify-content: center !important;
  touch-action: manipulation !important;
}

.goodobsidian-page-textbox.fnsc-active .fnsc-tb-btn:active {
  background: rgba(30, 90, 82, 0.14) !important;
}

.goodobsidian-page-textbox.fnsc-active .fnsc-tb-btn.fnsc-tb-hl {
  background: var(--fnsc-mark-bg, #fff1a8) !important;
  font-weight: 700 !important;
}

.goodobsidian-page-textbox.fnsc-active .fnsc-tb-btn.fnsc-tb-del {
  color: #b42318 !important;
  border-color: rgba(180, 35, 24, 0.24) !important;
}

.goodobsidian-page-textbox.fnsc-active .fnsc-tb-spacer {
  flex: 1 1 auto !important;
}

.goodobsidian-page-textbox.fnsc-active .fnsc-tb-btn.fnsc-tb-done {
  background: var(--fnsc-accent, #1e5a52) !important;
  color: #ffffff !important;
  border-color: var(--fnsc-accent, #1e5a52) !important;
  font-weight: 600 !important;
  padding: 0.22em 0.56em !important;
}

/* Body — 100% opaque white */
.goodobsidian-page-textbox.fnsc-active .fnsc-body {
  padding: 0.48em 0.68em !important;
  background: #ffffff !important;
  background-color: #ffffff !important;
  color: #222222 !important;
  word-wrap: break-word !important;
  overflow-wrap: break-word !important;
  cursor: default !important;
  pointer-events: auto !important;
  position: relative !important;
}

.goodobsidian-page-textbox.fnsc-active .fnsc-card.is-folded .fnsc-body {
  display: none !important;
}

.goodobsidian-page-textbox.fnsc-active .fnsc-body[contenteditable="true"] {
  outline: none !important;
  cursor: text !important;
  min-height: 2.6em !important;
  background: #ffffff !important;
  background-color: #ffffff !important;
  pointer-events: auto !important;
  user-select: text !important;
  -webkit-user-select: text !important;
}

.goodobsidian-page-textbox.fnsc-active .fnsc-body[contenteditable="true"][data-empty="true"]::before {
  content: attr(data-placeholder);
  color: rgba(107, 101, 92, 0.5);
  pointer-events: none;
  position: absolute;
  top: 0.48em;
  left: 0.68em;
}

.goodobsidian-page-textbox.fnsc-active .fnsc-body p {
  margin: 0 0 0.38em 0 !important;
}

.goodobsidian-page-textbox.fnsc-active .fnsc-body p:last-child,
.goodobsidian-page-textbox.fnsc-active .fnsc-body ul:last-child,
.goodobsidian-page-textbox.fnsc-active .fnsc-body ol:last-child {
  margin-bottom: 0 !important;
}

.goodobsidian-page-textbox.fnsc-active .fnsc-body ul,
.goodobsidian-page-textbox.fnsc-active .fnsc-body ol {
  margin: 0 0 0.38em 0 !important;
  padding-left: 1.35em !important;
}

.goodobsidian-page-textbox.fnsc-active .fnsc-body li {
  margin: 0.14em 0 !important;
}

.goodobsidian-page-textbox.fnsc-active .fnsc-body li::marker {
  color: var(--fnsc-accent, #1e5a52) !important;
}

.goodobsidian-page-textbox.fnsc-active .fnsc-mark,
.goodobsidian-page-textbox.fnsc-active .fnsc-body mark {
  background: var(--fnsc-mark-bg, #fff1a8) !important;
  color: inherit !important;
  padding: 0.04em 0.24em !important;
  border-radius: 0.24em !important;
  box-decoration-break: clone !important;
  -webkit-box-decoration-break: clone !important;
}

.goodobsidian-page-textbox.fnsc-active .fnsc-code,
.goodobsidian-page-textbox.fnsc-active .fnsc-body code {
  background: rgba(30, 90, 82, 0.08) !important;
  color: #163d38 !important;
  padding: 0.04em 0.28em !important;
  border-radius: 0.24em !important;
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace !important;
  font-size: 0.92em !important;
}

.goodobsidian-page-textbox.fnsc-active .fnsc-ar {
  unicode-bidi: isolate !important;
}

/* Subtle right-edge width resize handle (expanded & non-held only) */
.goodobsidian-page-textbox.fnsc-active .fnsc-resize-handle {
  position: absolute !important;
  top: 0 !important;
  right: 0 !important;
  width: 10px !important;
  height: 100% !important;
  cursor: ew-resize !important;
  touch-action: none !important;
  background: transparent !important;
  pointer-events: auto !important;
  z-index: 4 !important;
}

.goodobsidian-page-textbox.fnsc-active .fnsc-resize-handle::after {
  content: "" !important;
  position: absolute !important;
  top: 50% !important;
  right: 2px !important;
  width: 2px !important;
  height: 18px !important;
  transform: translateY(-50%) !important;
  border-radius: 2px !important;
  background: rgba(30, 90, 82, 0.2) !important;
  opacity: 0 !important;
  transition: opacity 0.15s ease !important;
}

.goodobsidian-page-textbox.fnsc-active .fnsc-card:hover .fnsc-resize-handle::after,
.goodobsidian-page-textbox.fnsc-active .fnsc-card.fnsc-resizing .fnsc-resize-handle::after {
  opacity: 1 !important;
}

.goodobsidian-page-textbox.fnsc-active .fnsc-card.is-folded .fnsc-resize-handle {
  display: none !important;
}

/* Lasso & Held pointer pass-through (placed last so it wins over .fnsc-head/.fnsc-body rules):
   allows FineNotes 1st-tap selection, 2nd-tap edit, held-card drag, and native resize handles
   while keeping the Fold (▲) arrow clickable. */
.goodobsidian-surface.is-lasso .goodobsidian-page-textbox.fnsc-active:not(.fnsc-editing) > .fnsc-card,
.goodobsidian-surface.is-lasso .goodobsidian-page-textbox.fnsc-active:not(.fnsc-editing) > .fnsc-card *,
.goodobsidian-page-textbox.fnsc-active.is-held:not(.fnsc-editing) > .fnsc-card,
.goodobsidian-page-textbox.fnsc-active.is-held:not(.fnsc-editing) > .fnsc-card * {
  pointer-events: none !important;
}
.goodobsidian-surface.is-lasso .goodobsidian-page-textbox.fnsc-active:not(.fnsc-editing) .fnsc-arrow,
.goodobsidian-page-textbox.fnsc-active.is-held:not(.fnsc-editing) .fnsc-arrow {
  pointer-events: auto !important;
}
`;

function clampCardFontSize(val) {
  const n = Number(val);
  if (!Number.isFinite(n)) return DEFAULT_SETTINGS.cardFontSize;
  return Math.max(7, Math.min(18, Math.round(n * 2) / 2));
}

function clampCardWidth(val) {
  const n = Number(val);
  if (!Number.isFinite(n)) return DEFAULT_SETTINGS.cardWidth;
  return Math.max(130, Math.min(650, Math.round(n)));
}

function findSnapColumnForNewCard(existingBoxes, tapX, defaultW, pageWidth, tolerance = 45) {
  const match = existingBoxes
    .filter(
      (box) =>
        Number.isFinite(box.x) && Number.isFinite(box.w) && Math.abs(box.x - tapX) <= tolerance,
    )
    .sort((a, b) => Math.abs(a.x - tapX) - Math.abs(b.x - tapX))[0];
  const w = match ? match.w : defaultW;
  const x = Math.max(6, Math.min(match ? match.x : tapX, Math.max(6, pageWidth - w - 6)));
  return { x, w };
}

function computeColumnAlignment(entries, tolerance = 60) {
  const groups = [];
  for (const entry of [...entries].sort((a, b) => a.y - b.y)) {
    let group = groups.find(
      (g) => g.pageId === entry.pageId && Math.abs(g.x - entry.x) <= tolerance,
    );
    if (!group) {
      group = { pageId: entry.pageId, x: entry.x, entries: [] };
      groups.push(group);
    }
    group.entries.push(entry);
  }
  return groups
    .filter((g) => g.entries.length >= 2)
    .flatMap((g) =>
      g.entries.map((entry) => ({
        entry,
        x: Math.max(6, Math.min(g.x, Math.max(6, entry.pageWidth - entry.w - 6))),
      })),
    );
}

function clampStoredCardWidth(val) {
  const n = Number(val);
  if (!Number.isFinite(n)) return DEFAULT_SETTINGS.cardWidth;
  return Math.max(80, Math.min(900, Math.round(n)));
}

function clampStoredCardHeight(val) {
  const n = Number(val);
  if (!Number.isFinite(n)) return null;
  return Math.max(20, Math.min(2000, Math.round(n)));
}

function hasCardMarker(raw) {
  return typeof raw === "string" && CARD_MARKER_RE.test(raw);
}

function isStickyText(raw) {
  if (typeof raw !== "string") return false;
  if (CARD_MARKER_RE.test(raw)) return true;
  const trimmed = raw.replace(/^\s+/, "");
  return PIN_LINE_RE.test(trimmed);
}

function stripOuterBold(str) {
  const s = str.trim();
  const m = s.match(/^\*\*(.+?)\*\*$/);
  return m ? m[1].trim() : s;
}

function parseHeaderLine(rawHeader) {
  let cleaned = (rawHeader || "")
    .replace(CARD_MARKER_RE, "")
    .replace(PIN_LINE_RE, "")
    .replace(HEADING_RE, "")
    .trim();
  if (!cleaned) return { title: "", gloss: "" };

  const glossMatch = cleaned.match(/^(.*?)\s*\(([^()]+)\)\s*$/);
  if (glossMatch && glossMatch[1].trim()) {
    return {
      title: stripOuterBold(glossMatch[1]),
      gloss: glossMatch[2].trim(),
    };
  }
  return {
    title: stripOuterBold(cleaned),
    gloss: "",
  };
}

function findSplitColonIndex(line) {
  let depth = 0;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === "(") depth++;
    else if (ch === ")" && depth > 0) depth--;
    else if (ch === ":" && depth === 0) return i;
  }
  return -1;
}

function parseBodyBlocks(lines) {
  const blocks = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      i++;
      continue;
    }
    if (/^\s*[-*•]\s+/.test(line)) {
      const items = [];
      while (i < lines.length && /^\s*[-*•]\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*[-*•]\s+/, "").trim());
        i++;
      }
      blocks.push({ type: "ul", items });
      continue;
    }
    if (/^\s*\d+[.)]\s+/.test(line)) {
      const items = [];
      while (i < lines.length && /^\s*\d+[.)]\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*\d+[.)]\s+/, "").trim());
        i++;
      }
      blocks.push({ type: "ol", items });
      continue;
    }
    const paraLines = [];
    while (
      i < lines.length &&
      lines[i].trim() &&
      !/^\s*[-*•]\s+/.test(lines[i]) &&
      !/^\s*\d+[.)]\s+/.test(lines[i])
    ) {
      paraLines.push(lines[i].replace(HEADING_RE, "").trim());
      i++;
    }
    blocks.push({ type: "p", text: paraLines.join("\n") });
  }
  return blocks;
}

/**
 * Parses arbitrary Markdown (with OR without 📌, #, **, etc.) into { title, gloss, blocks }.
 * Used by the Paste button and smart Markdown paste inside sticky cards.
 */
function parseAnyMarkdownToCard(raw) {
  if (typeof raw !== "string") return null;
  const normalized = raw.replace(CARD_MARKER_RE, "").replace(/\r\n?/g, "\n");
  const allLines = normalized.split("\n");

  let firstIdx = 0;
  while (firstIdx < allLines.length && !allLines[firstIdx].trim()) firstIdx++;
  if (firstIdx >= allLines.length) {
    return { title: "", gloss: "", blocks: [] };
  }

  const firstLine = allLines[firstIdx].trim();
  const restLines = allLines.slice(firstIdx + 1);
  while (restLines.length > 0 && !restLines[0].trim()) restLines.shift();
  while (restLines.length > 0 && !restLines[restLines.length - 1].trim()) restLines.pop();

  if (restLines.length === 0) {
    const cleaned = firstLine.replace(PIN_LINE_RE, "").replace(HEADING_RE, "").trim();
    // A saved title can contain a colon. Only split free-form pasted text.
    const savedHeading = hasCardMarker(raw) && /^\*\*.+\*\*(?:\s+\([^()]+\))?$/.test(cleaned);
    const colonIdx = savedHeading ? -1 : findSplitColonIndex(cleaned);
    if (colonIdx > 0 && cleaned.slice(colonIdx + 1).trim().length > 0) {
      const header = parseHeaderLine(cleaned.slice(0, colonIdx));
      return {
        title: header.title,
        gloss: header.gloss,
        blocks: parseBodyBlocks([cleaned]),
      };
    }
    const header = parseHeaderLine(cleaned);
    return {
      title: header.title,
      gloss: header.gloss,
      blocks: [],
    };
  }

  // If first line is a bullet item (no heading), treat entire text as body blocks
  if (/^\s*[-*•]\s+/.test(firstLine) || /^\s*\d+[.)]\s+/.test(firstLine)) {
    return {
      title: "",
      gloss: "",
      blocks: parseBodyBlocks(allLines.slice(firstIdx)),
    };
  }

  const header = parseHeaderLine(firstLine);
  return {
    title: header.title,
    gloss: header.gloss,
    blocks: parseBodyBlocks(restLines),
  };
}

function parseStickyCard(raw) {
  if (!isStickyText(raw)) return null;
  return parseAnyMarkdownToCard(raw);
}

function looksLikeRichMarkdown(text) {
  if (typeof text !== "string") return false;
  const trimmed = text.trim();
  if (!trimmed) return false;
  if (PIN_LINE_RE.test(trimmed) || HEADING_RE.test(trimmed) || /^#{1,6}\s+/m.test(trimmed))
    return true;
  if (/==[^=\n]+==|\*\*[^*\n]+\*\*|\*[^*\n]+\*|`[^`\n]+`/.test(trimmed)) return true;
  if (/^\s*\d+\.\s+/m.test(trimmed)) return true;
  if (trimmed.includes("\n") && /^\s*[-*•]\s+/m.test(trimmed)) return true;
  return false;
}

function computeVerticalReflowShifts(card, others, deltaH, newH, pageHeight, folded) {
  if (Math.abs(deltaH) <= 2) return [];
  return others
    .filter(
      (other) =>
        other.pageId === card.pageId &&
        other.y >= card.y + 4 &&
        other.x < card.x + card.w &&
        other.x + other.w > card.x,
    )
    .map((other) => {
      const y = folded
        ? Math.max(card.y + newH + 6, other.y + deltaH)
        : Math.max(
            card.y + newH + 6,
            Math.min(Math.max(0, pageHeight - other.h), other.y + deltaH),
          );
      return { other, y };
    })
    .filter(({ other, y }) => y !== other.y);
}

function shouldApplyCardPaste(text, title, gloss, body, inTitle) {
  const trimmed = text.trim();
  if (!trimmed) return false;
  return (
    (!title.trim() && !gloss.trim() && !body.trim()) ||
    PIN_LINE_RE.test(trimmed) ||
    HEADING_RE.test(trimmed) ||
    (inTitle && !title.trim() && trimmed.includes("\n") && looksLikeRichMarkdown(trimmed))
  );
}

function foldedScreenshotHeight(height, cropY, padY, otherBottom, cards) {
  let bottom = otherBottom ?? -Infinity;
  for (const { tb, rect } of cards) {
    bottom = Math.max(bottom, tb.y + (rect.height * tb.w) / rect.width);
  }
  return Math.min(height, Math.max(1, bottom - cropY + padY));
}

function drawStickyCardOnCanvas(ctx, tb, folded, fontSize = 12) {
  const parsed = parseStickyCard(tb.text);
  if (!parsed || !(tb.w > 0)) return false;
  const x = tb.x;
  const y = tb.y;
  const w = tb.w;
  const header = Math.max(24, fontSize * 2.2);
  const h = folded ? header : Math.max(header + 20, tb.h || 100);
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, Math.min(fontSize * 0.62, h / 2));
  ctx.shadowColor = "rgba(0,0,0,0.06)";
  ctx.shadowBlur = 8;
  ctx.shadowOffsetY = 2;
  ctx.fillStyle = "#ffffff";
  ctx.fill();
  ctx.shadowColor = "transparent";
  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 0;
  ctx.strokeStyle = "rgba(30,90,82,0.22)";
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.clip();
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = "#faf8f4";
  ctx.fillRect(x, y, w, header);
  ctx.fillStyle = "#1e5a52";
  ctx.font = `${fontSize}px sans-serif`;
  ctx.fillText("⋮⋮", x + 5, y + header * 0.68);
  ctx.fillText(folded ? "▾" : "▴", x + w - fontSize * 1.5, y + header * 0.68);
  ctx.fillStyle = "#262626";
  ctx.font = `bold ${fontSize}px sans-serif`;
  const titleX = x + 24;
  const baseline = y + header * 0.68;
  ctx.fillText(parsed.title, titleX, baseline, Math.max(1, w - 25));
  const titleW = ctx.measureText(parsed.title).width;
  if (parsed.gloss && titleW < w - 45) {
    ctx.fillStyle = "#777777";
    ctx.font = `${fontSize}px sans-serif`;
    ctx.fillText(`(${parsed.gloss})`, titleX + titleW + 5, baseline, Math.max(1, w - titleW - 30));
  }
  if (!folded) {
    let px = x + 8;
    let py = y + header + fontSize * 1.4;
    const right = x + w - 8;
    const lineHeight = fontSize * 1.4;
    const drawTokens = (tokens, style = "") => {
      for (const token of tokens) {
        const nextStyle =
          token.type === "strong"
            ? `${style} bold`
            : token.type === "em"
              ? `${style} italic`
              : style;
        if (token.children) {
          drawTokens(token.children, nextStyle + (token.type === "mark" ? " mark" : ""));
          continue;
        }
        for (const word of (token.text || "").split(/(\s+)/)) {
          if (!word) continue;
          if (word.includes("\n")) {
            py += lineHeight;
            px = x + 8;
            continue;
          }
          ctx.font = `${nextStyle.includes("italic") ? "italic " : ""}${nextStyle.includes("bold") ? "bold " : ""}${fontSize}px sans-serif`;
          if (token.type === "code") ctx.font = `${fontSize}px monospace`;
          const width = ctx.measureText(word).width;
          if (px + width > right && px > x + 8) {
            py += lineHeight;
            px = x + 8;
          }
          if (token.type === "code") {
            ctx.fillStyle = "rgba(30,90,82,0.10)";
            ctx.fillRect(px, py - fontSize, width, lineHeight);
          }
          if (nextStyle.includes("mark")) {
            ctx.fillStyle = "#fff09a";
            ctx.fillRect(px, py - fontSize, width, lineHeight);
          }
          ctx.fillStyle = "#262626";
          ctx.fillText(word, px, py);
          px += width;
        }
      }
    };
    for (const block of parsed.blocks) {
      const lines = block.items || [block.text];
      lines.forEach((line, i) => {
        px = x + 8;
        drawTokens(
          tokenizeInline(
            (block.type === "ul" ? "• " : block.type === "ol" ? `${i + 1}. ` : "") + line,
          ),
        );
        py += lineHeight;
      });
    }
  }
  ctx.restore();
  return true;
}

// Paint the mounted card in viewport coordinates, then map it to page units.
// Ranges preserve the browser's line breaks and keep Arabic shaping within each run.
function drawLiveStickyCardOnCanvas(ctx, tb, card) {
  const rect = card?.getBoundingClientRect?.();
  if (!rect || !(rect.width > 0 && rect.height > 0 && tb.w > 0)) return false;
  const doc = card.ownerDocument;
  const win = doc.defaultView;
  const scale = tb.w / rect.width;
  const visualScale = card.offsetWidth ? rect.width / card.offsetWidth : 1;
  const style = (el) => win.getComputedStyle(el);
  const local = (r) => ({ x: r.left - rect.left, y: r.top - rect.top, w: r.width, h: r.height });
  const px = (value) => (parseFloat(value) || 0) * visualScale;
  const rounded = (r, radius) => {
    ctx.beginPath();
    ctx.roundRect(r.x, r.y, r.w, r.h, Math.max(0, Math.min(radius, r.w / 2, r.h / 2)));
  };
  const cardStyle = style(card);
  const box = { x: 0, y: 0, w: rect.width, h: rect.height };
  ctx.save();
  try {
    ctx.translate(tb.x, tb.y);
    ctx.scale(scale, scale);
    rounded(box, px(cardStyle.borderTopLeftRadius));
    ctx.fillStyle = cardStyle.backgroundColor;
    ctx.shadowColor = "rgba(0,0,0,0.06)";
    ctx.shadowBlur = 8 * visualScale;
    ctx.shadowOffsetY = 2 * visualScale;
    ctx.fill();
    ctx.shadowColor = "transparent";
    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;
    ctx.save();
    rounded(box, px(cardStyle.borderTopLeftRadius));
    ctx.clip();
    const head = card.querySelector(".fnsc-head");
    if (head) {
      const hr = local(head.getBoundingClientRect());
      const hs = style(head);
      ctx.fillStyle = hs.backgroundColor;
      ctx.fillRect(hr.x, hr.y, hr.w, hr.h);
      const bw = px(hs.borderBottomWidth);
      if (bw > 0 && hs.borderBottomStyle !== "none") {
        ctx.fillStyle = hs.borderBottomColor;
        ctx.fillRect(hr.x, hr.y + hr.h - bw, hr.w, bw);
      }
    }
    const visible = (el) => {
      for (let p = el; p && p !== card; p = p.parentElement) {
        const s = style(p);
        if (s.display === "none" || s.visibility === "hidden" || Number(s.opacity) === 0)
          return false;
      }
      return true;
    };
    const font = (s) => `${s.fontStyle} ${s.fontWeight} ${px(s.fontSize)}px ${s.fontFamily}`;
    const body = card.querySelector(".fnsc-body");
    const clipElement = (el) => {
      if (!el) return false;
      const r = local(el.getBoundingClientRect());
      ctx.save();
      ctx.beginPath();
      ctx.rect(r.x, r.y, r.w, r.h);
      ctx.clip();
      return true;
    };
    // Background fragments use element client rects, including wrapped inline pills.
    for (const el of card.querySelectorAll("mark, code, .fnsc-mark, .fnsc-code")) {
      if (!visible(el)) continue;
      const clipped = body && body.contains(el) && clipElement(body);
      const s = style(el);
      ctx.fillStyle = s.backgroundColor;
      for (const fragment of el.getClientRects()) {
        const r = local(fragment);
        rounded(r, px(s.borderRadius));
        ctx.fill();
      }
      if (clipped) ctx.restore();
    }
    const walker = doc.createTreeWalker(card, 4);
    let node;
    while ((node = walker.nextNode())) {
      const parent = node.parentElement;
      if (
        !parent ||
        !node.data ||
        parent.closest(".fnsc-arrow, .fnsc-toolbar, .fnsc-resize-handle") ||
        !visible(parent)
      ) {
        continue;
      }
      const s = style(parent);
      const range = doc.createRange();
      const bodyClipped = body && body.contains(parent) && clipElement(body);
      const ellipsisEl = parent.closest(".fnsc-title, .fnsc-gloss");
      const es = ellipsisEl && style(ellipsisEl);
      const ellipsis =
        es &&
        es.textOverflow === "ellipsis" &&
        es.overflow === "hidden" &&
        es.whiteSpace === "nowrap";
      const titleClipped = ellipsis && clipElement(ellipsisEl);
      ctx.font = font(s);
      ctx.fillStyle = s.color;
      ctx.textBaseline = "middle";
      ctx.direction = s.direction;
      // Group adjacent characters on each visual line so complex scripts shape correctly.
      let start = 0;
      let previous = null;
      const paint = (end) => {
        if (end <= start) return;
        range.setStart(node, start);
        range.setEnd(node, end);
        const r = local(range.getBoundingClientRect());
        if (r.w > 0 && r.h > 0) {
          ctx.textAlign = s.direction === "rtl" ? "right" : "left";
          let text = node.data.slice(start, end);
          let textX = s.direction === "rtl" ? r.x + r.w : r.x;
          if (ellipsis) {
            const er = local(ellipsisEl.getBoundingClientRect());
            const available = Math.max(
              0,
              s.direction === "rtl" ? textX - er.x : er.x + er.w - textX,
            );
            if (ctx.measureText(text).width > available) {
              const chars = Array.from(text);
              while (chars.length && ctx.measureText(chars.join("") + "\u2026").width > available) {
                chars.pop();
              }
              text = ctx.measureText("\u2026").width <= available ? chars.join("") + "\u2026" : "";
            }
          }
          ctx.fillText(text, textX, r.y + r.h / 2);
        }
      };
      for (let i = 0; i < node.data.length; i++) {
        range.setStart(node, i);
        range.setEnd(node, i + 1);
        const r = range.getBoundingClientRect();
        if (previous && r.height && previous.height && Math.abs(r.top - previous.top) > 1) {
          paint(i);
          start = i;
        }
        if (r.height) previous = r;
      }
      paint(node.data.length);
      range.detach?.();
      if (titleClipped) ctx.restore();
      if (bodyClipped) ctx.restore();
    }
    for (const li of card.querySelectorAll("li")) {
      if (!visible(li)) continue;
      const clipped = body && body.contains(li) && clipElement(body);
      const s = style(li);
      const r = local(li.getBoundingClientRect());
      const list = li.parentElement;
      const index = Array.from(list.children)
        .filter((el) => el.tagName === "LI")
        .indexOf(li);
      const marker =
        list.tagName === "OL" ? `${(Number(list.getAttribute("start")) || 1) + index}.` : "•";
      ctx.font = font(s);
      ctx.fillStyle = style(card).getPropertyValue("--fnsc-accent").trim() || "#1e5a52";
      ctx.textBaseline = "top";
      ctx.textAlign = "right";
      ctx.fillText(marker, r.x - 4 * visualScale, r.y);
      if (clipped) ctx.restore();
    }
    const arrow = card.querySelector(".fnsc-arrow");
    if (arrow && visible(arrow)) {
      const glyph = arrow.querySelector?.("span") || arrow;
      const r = local(glyph.getBoundingClientRect());
      const s = style(glyph);
      ctx.font = font(s);
      ctx.fillStyle = s.color;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.save();
      ctx.translate(r.x + r.w / 2, r.y + r.h / 2);
      if (card.classList.contains("is-folded")) ctx.rotate(Math.PI);
      ctx.fillText("\u25b2", 0, 0);
      ctx.restore();
    }
    ctx.restore();
    const border = px(cardStyle.borderTopWidth);
    if (border > 0 && cardStyle.borderTopStyle !== "none") {
      rounded(box, px(cardStyle.borderTopLeftRadius));
      ctx.strokeStyle = cardStyle.borderTopColor;
      ctx.lineWidth = border;
      ctx.stroke();
    }
    return true;
  } finally {
    ctx.restore();
  }
}

function tokenizeInline(str) {
  if (!str) return [];
  const tokens = [];
  const pattern = /(==([^=\n]+?)==|\*\*([^\n]+?)\*\*|\*([^*\n]+?)\*|`([^`\n]+?)`)/g;
  let lastIndex = 0;
  let match;
  while ((match = pattern.exec(str)) !== null) {
    if (match.index > lastIndex) {
      tokens.push({ type: "text", text: str.slice(lastIndex, match.index) });
    }
    if (match[2] !== undefined) {
      tokens.push({ type: "mark", children: tokenizeInline(match[2]) });
    } else if (match[3] !== undefined) {
      tokens.push({ type: "strong", children: tokenizeInline(match[3]) });
    } else if (match[4] !== undefined) {
      tokens.push({ type: "em", children: tokenizeInline(match[4]) });
    } else if (match[5] !== undefined) {
      tokens.push({ type: "code", text: match[5] });
    }
    lastIndex = pattern.lastIndex;
  }
  if (lastIndex < str.length) {
    tokens.push({ type: "text", text: str.slice(lastIndex) });
  }
  return tokens;
}

function splitBidiSegments(text) {
  if (!text || !ARABIC_RUN_RE.test(text)) {
    return [{ dir: null, text }];
  }
  const segs = [];
  const re =
    /([\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF][\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\u0640\u060C\u061F\u061B\s]*[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\u061F]|[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF])/g;
  let last = 0;
  let m;
  while ((m = re.exec(text)) !== null) {
    if (m.index > last) {
      segs.push({ dir: null, text: text.slice(last, m.index) });
    }
    segs.push({ dir: "rtl", text: m[0] });
    last = re.lastIndex;
  }
  if (last < text.length) {
    segs.push({ dir: null, text: text.slice(last) });
  }
  return segs;
}

function appendTextWithBidi(doc, parent, text) {
  const lines = text.split("\n");
  lines.forEach((line, idx) => {
    if (idx > 0) parent.appendChild(doc.createElement("br"));
    for (const seg of splitBidiSegments(line)) {
      if (seg.dir === "rtl") {
        const bdi = doc.createElement("bdi");
        bdi.className = "fnsc-ar";
        bdi.dir = "rtl";
        bdi.textContent = seg.text;
        parent.appendChild(bdi);
      } else {
        parent.appendChild(doc.createTextNode(seg.text));
      }
    }
  });
}

function renderTokensToDom(doc, parent, tokens, includeBidi = true) {
  for (const tok of tokens) {
    if (tok.type === "text") {
      if (includeBidi) {
        appendTextWithBidi(doc, parent, tok.text);
      } else {
        const lines = tok.text.split("\n");
        lines.forEach((line, idx) => {
          if (idx > 0) parent.appendChild(doc.createElement("br"));
          parent.appendChild(doc.createTextNode(line));
        });
      }
    } else if (tok.type === "code") {
      const el = doc.createElement("code");
      el.className = "fnsc-code";
      el.textContent = tok.text;
      parent.appendChild(el);
    } else if (tok.type === "mark") {
      const el = doc.createElement("mark");
      el.className = "fnsc-mark";
      renderTokensToDom(doc, el, tok.children, includeBidi);
      parent.appendChild(el);
    } else if (tok.type === "strong") {
      const el = doc.createElement("strong");
      renderTokensToDom(doc, el, tok.children, includeBidi);
      parent.appendChild(el);
    } else if (tok.type === "em") {
      const el = doc.createElement("em");
      renderTokensToDom(doc, el, tok.children, includeBidi);
      parent.appendChild(el);
    }
  }
}

function renderBlocksIntoBody(doc, bodyEl, blocks, includeBidi = true) {
  bodyEl.textContent = "";
  for (const block of blocks) {
    if (block.type === "p") {
      const p = doc.createElement("p");
      renderTokensToDom(doc, p, tokenizeInline(block.text), includeBidi);
      bodyEl.appendChild(p);
    } else if (block.type === "ul" || block.type === "ol") {
      const list = doc.createElement(block.type);
      for (const item of block.items) {
        const li = doc.createElement("li");
        renderTokensToDom(doc, li, tokenizeInline(item), includeBidi);
        list.appendChild(li);
      }
      bodyEl.appendChild(list);
    }
  }
}

/* ---------- WYSIWYG (Rich Text -> Markdown) helpers ---------- */

function unwrapBdiElements(container) {
  if (!container) return;
  const bdis = Array.from(container.querySelectorAll("bdi"));
  for (const bdi of bdis) {
    const parent = bdi.parentNode;
    if (!parent) continue;
    while (bdi.firstChild) {
      parent.insertBefore(bdi.firstChild, bdi);
    }
    parent.removeChild(bdi);
  }
  container.normalize();
}

function wrapWithMarker(inner, open, close) {
  if (!inner || !inner.trim()) return inner || "";
  const lead = inner.match(/^\s*/)[0];
  const trail = inner.match(/\s*$/)[0];
  const core = inner.slice(lead.length, inner.length - trail.length);
  if (!core) return inner;
  return `${lead}${open}${core}${close}${trail}`;
}

function serializeInlineNode(node) {
  if (!node) return "";
  if (node.nodeType === 3) {
    return (node.nodeValue || "").replace(/\u00A0/g, " ");
  }
  if (node.nodeType !== 1) return "";

  const tag = node.tagName.toUpperCase();
  if (tag === "BR") return "\n";

  let inner = "";
  for (const child of node.childNodes) {
    inner += serializeInlineNode(child);
  }

  if (tag === "CODE") {
    return wrapWithMarker(inner.replace(/`/g, "'"), "`", "`");
  }
  if (tag === "MARK") {
    return wrapWithMarker(inner, "==", "==");
  }
  if (tag === "STRONG" || tag === "B") {
    return wrapWithMarker(inner, "**", "**");
  }
  if (tag === "EM" || tag === "I") {
    return wrapWithMarker(inner, "*", "*");
  }
  if (tag === "SPAN") {
    let out = inner;
    const st = node.style || {};
    const bg = (st.backgroundColor || "").trim().toLowerCase();
    if (
      bg &&
      bg !== "transparent" &&
      bg !== "rgba(0, 0, 0, 0)" &&
      bg !== "inherit" &&
      bg !== "initial"
    ) {
      out = wrapWithMarker(out, "==", "==");
    }
    const fw = (st.fontWeight || "").trim().toLowerCase();
    if (fw === "bold" || fw === "bolder" || Number(fw) >= 600) {
      out = wrapWithMarker(out, "**", "**");
    }
    if ((st.fontStyle || "").trim().toLowerCase() === "italic") {
      out = wrapWithMarker(out, "*", "*");
    }
    return out;
  }
  return inner;
}

function cleanLineBreaks(str) {
  return str
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((l) => l.replace(/[ \t]+$/g, ""))
    .join("\n")
    .replace(/^\n+|\n+$/g, "");
}

function serializeBodyToMarkdown(bodyEl) {
  if (!bodyEl) return "";
  const blockStrings = [];
  let inlineBuf = "";

  const flushInline = () => {
    const cleaned = cleanLineBreaks(inlineBuf);
    if (cleaned.trim()) blockStrings.push(cleaned);
    inlineBuf = "";
  };

  for (const child of bodyEl.childNodes) {
    if (child.nodeType === 3) {
      inlineBuf += (child.nodeValue || "").replace(/\u00A0/g, " ");
      continue;
    }
    if (child.nodeType !== 1) continue;

    const tag = child.tagName.toUpperCase();
    if (tag === "UL" || tag === "OL") {
      flushInline();
      const items = [];
      let idx = 1;
      for (const li of child.children) {
        if (li.tagName.toUpperCase() !== "LI") continue;
        const text = cleanLineBreaks(serializeInlineNode(li)).replace(/\n+/g, " ").trim();
        if (!text) continue;
        items.push(tag === "OL" ? `${idx}. ${text}` : `- ${text}`);
        idx++;
      }
      if (items.length > 0) blockStrings.push(items.join("\n"));
    } else if (tag === "P" || tag === "DIV" || tag === "BLOCKQUOTE" || /^H[1-6]$/.test(tag)) {
      flushInline();
      const text = cleanLineBreaks(serializeInlineNode(child));
      if (text.trim()) blockStrings.push(text);
    } else {
      inlineBuf += serializeInlineNode(child);
    }
  }
  flushInline();

  return blockStrings.join("\n\n").trim();
}

function buildStickyMarkdown(titleRaw, glossRaw, bodyMd) {
  const title = (titleRaw || "").replace(/\s+/g, " ").trim() || "Note";
  const gloss = (glossRaw || "")
    .replace(/^[(\s]+|[)\s]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();
  const headerLine = gloss ? `${CARD_MARKER}**${title}** (${gloss})` : `${CARD_MARKER}**${title}**`;
  if (!bodyMd || !bodyMd.trim()) return headerLine;
  return `${headerLine}\n${bodyMd.trim()}`;
}

function unwrapElement(el) {
  const parent = el.parentNode;
  if (!parent) return;
  while (el.firstChild) {
    parent.insertBefore(el.firstChild, el);
  }
  parent.removeChild(el);
}

function toggleHighlightInEditor(bodyEl) {
  const doc = bodyEl.ownerDocument || document;
  const win = doc.defaultView || window;
  const sel = win.getSelection();
  if (!sel || sel.rangeCount === 0) return;

  const range = sel.getRangeAt(0);
  if (!bodyEl.contains(range.commonAncestorContainer)) return;

  const findAncestorMark = (node) => {
    let cur = node && node.nodeType === 1 ? node : node?.parentElement;
    while (cur && cur !== bodyEl) {
      if (cur.tagName && cur.tagName.toUpperCase() === "MARK") return cur;
      cur = cur.parentElement;
    }
    return null;
  };

  if (range.collapsed) {
    const mark = findAncestorMark(range.startContainer);
    if (mark) unwrapElement(mark);
    return;
  }

  const startMark = findAncestorMark(range.startContainer);
  const endMark = findAncestorMark(range.endContainer);

  if (startMark && startMark === endMark) {
    unwrapElement(startMark);
    bodyEl.normalize();
    return;
  }

  const walker = doc.createTreeWalker(
    range.commonAncestorContainer.nodeType === 3
      ? range.commonAncestorContainer.parentNode
      : range.commonAncestorContainer,
    NodeFilter.SHOW_TEXT,
    null,
  );

  const textNodes = [];
  let n;
  while ((n = walker.nextNode())) {
    if (!bodyEl.contains(n)) continue;
    if (!n.nodeValue || n.nodeValue.length === 0) continue;
    try {
      if (range.intersectsNode(n)) textNodes.push(n);
    } catch {
      /* Best effort when the view is detached. */
    }
  }

  if (textNodes.length === 0) return;

  const allHighlighted = textNodes.every((tn) => !!findAncestorMark(tn));
  if (allHighlighted) {
    const marks = new Set();
    for (const tn of textNodes) {
      const m = findAncestorMark(tn);
      if (m) marks.add(m);
    }
    for (const m of marks) unwrapElement(m);
    bodyEl.normalize();
    return;
  }

  const createdMarks = [];
  for (const tn of textNodes) {
    if (findAncestorMark(tn)) continue;
    let startOffset = 0;
    let endOffset = tn.nodeValue.length;
    if (tn === range.startContainer) startOffset = range.startOffset;
    if (tn === range.endContainer) endOffset = range.endOffset;
    if (endOffset <= startOffset) continue;

    let target = tn;
    if (endOffset < target.nodeValue.length) {
      target.splitText(endOffset);
    }
    if (startOffset > 0) {
      target = target.splitText(startOffset);
    }
    if (!target.nodeValue) continue;

    const mark = doc.createElement("mark");
    mark.className = "fnsc-mark";
    target.parentNode.insertBefore(mark, target);
    mark.appendChild(target);
    createdMarks.push(mark);
  }

  if (createdMarks.length > 0) {
    const newRange = doc.createRange();
    newRange.setStartBefore(createdMarks[0]);
    newRange.setEndAfter(createdMarks[createdMarks.length - 1]);
    sel.removeAllRanges();
    sel.addRange(newRange);
  }
}

function setNativeTextareaValue(textarea, value) {
  const proto = window.HTMLTextAreaElement && window.HTMLTextAreaElement.prototype;
  const desc = proto ? Object.getOwnPropertyDescriptor(proto, "value") : null;
  if (desc && typeof desc.set === "function") {
    desc.set.call(textarea, value);
  } else {
    textarea.value = value;
  }
  textarea.dispatchEvent(new Event("input", { bubbles: true }));
  textarea.dispatchEvent(new Event("change", { bubbles: true }));
  textarea.dispatchEvent(new Event("blur", { bubbles: false }));
}

function syncBodyEmptyAttr(bodyEl) {
  if (!bodyEl) return;
  const text = (bodyEl.textContent || "").replace(/\u200B/g, "").trim();
  if (!text) {
    bodyEl.setAttribute("data-empty", "true");
  } else {
    bodyEl.removeAttribute("data-empty");
  }
}

function clearFineNotesPointers(surface) {
  if (!surface) return;
  try {
    const pi = surface.pointerInput;
    if (pi && pi.fingers) {
      if (pi.fingers.fingers && typeof pi.fingers.fingers.clear === "function") {
        pi.fingers.fingers.clear();
      }
      pi.fingers.spread = null;
      if (typeof pi.fingers.cancel === "function") {
        pi.fingers.cancel();
      }
    }
  } catch {
    /* Best effort when the view is detached. */
  }
  try {
    if ("pinch" in surface) surface.pinch = null;
    if ("touchCount" in surface) surface.touchCount = 0;
    if ("touchPanning" in surface) surface.touchPanning = false;
  } catch {
    /* Best effort when the view is detached. */
  }
}

/* ---------- Sizing & FineNotes Model Helpers ---------- */

function extractEffectiveFontPx(textarea) {
  if (!textarea || !textarea.style) return 12;
  const rawSize = parseFloat(textarea.style.fontSize);
  const baseSize = Number.isFinite(rawSize) && rawSize > 0 ? rawSize : 12;
  const transform = textarea.style.transform || "";
  const scaleMatch = transform.match(/scale\(\s*([0-9.]+)\s*\)/);
  const scale = scaleMatch ? parseFloat(scaleMatch[1]) : 1;
  const eff = baseSize * (Number.isFinite(scale) && scale > 0 ? scale : 1);
  return Math.max(1, Math.min(200, eff));
}

function computeCardFontPx({ cardFontSize, pageScale, textarea }) {
  const locked = clampCardFontSize(cardFontSize);
  if (typeof pageScale === "number" && Number.isFinite(pageScale) && pageScale > 0.05) {
    return locked * pageScale;
  }
  const eff = extractEffectiveFontPx(textarea);
  return (locked / 12) * eff;
}

function loadJsonMap(key) {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function saveJsonMap(key, map) {
  try {
    const keys = Object.keys(map);
    if (keys.length > MAX_STORAGE_ENTRIES) {
      const trimmed = {};
      for (const k of keys.slice(keys.length - MAX_STORAGE_ENTRIES)) {
        trimmed[k] = map[k];
      }
      window.localStorage.setItem(key, JSON.stringify(trimmed));
      return;
    }
    window.localStorage.setItem(key, JSON.stringify(map));
  } catch {
    /* Best effort when the view is detached. */
  }
}

function parseTextboxKey(boxKey) {
  if (!boxKey || !boxKey.includes(":")) return { pageId: "", id: boxKey || "" };
  const idx = boxKey.indexOf(":");
  return { pageId: boxKey.slice(0, idx), id: boxKey.slice(idx + 1) };
}

function isNativeGroupDragBox(surface, pageId, box) {
  const drag = surface?.groupDrag;
  return !!(
    box &&
    drag?.lifted &&
    drag.selection?.pageId === pageId &&
    drag.selection.textBoxes?.includes(box)
  );
}

function findFineNotesTextbox(surface, root, pageScale) {
  if (!surface || !root) return null;
  const boxKey = root.getAttribute("data-textbox-key") || "";
  if (!boxKey) return null;
  const { pageId, id: shortKey } = parseTextboxKey(boxKey);
  if (pageId && shortKey && typeof surface.liveTextBox === "function") {
    try {
      const direct = surface.liveTextBox(pageId, shortKey);
      if (direct && typeof direct === "object") return direct;
    } catch {
      /* Best effort when the view is detached. */
    }
  }
  const rootLeft = parseFloat(root.style.left);
  const rootTop = parseFloat(root.style.top);
  const scale = Number.isFinite(pageScale) && pageScale > 0.05 ? pageScale : 1;

  const isMatch = (obj) => {
    if (!obj || typeof obj !== "object") return false;
    const idVal = obj.id ?? obj.key ?? obj.textboxKey ?? obj.uid;
    const keyMatches =
      idVal !== undefined && (String(idVal) === boxKey || (shortKey && String(idVal) === shortKey));
    if (!keyMatches) return false;
    if (typeof obj.x !== "number" || typeof obj.y !== "number") return false;
    if (Number.isFinite(rootLeft) && Number.isFinite(rootTop)) {
      const dx = Math.abs(obj.x * scale - rootLeft);
      const dy = Math.abs(obj.y * scale - rootTop);
      if (dx > 24 || dy > 24) return false;
    }
    return true;
  };

  const visited = new Set();
  const queue = [{ obj: surface, depth: 0 }];
  let steps = 0;

  while (queue.length > 0 && steps < 450) {
    steps++;
    const { obj, depth } = queue.shift();
    if (!obj || typeof obj !== "object" || visited.has(obj)) continue;
    visited.add(obj);

    if (isMatch(obj)) return obj;
    if (depth >= 4) continue;

    try {
      if (obj instanceof Map) {
        if (obj.has(boxKey) && isMatch(obj.get(boxKey))) return obj.get(boxKey);
        if (shortKey && obj.has(shortKey) && isMatch(obj.get(shortKey))) return obj.get(shortKey);
        for (const v of obj.values()) {
          if (v && typeof v === "object") queue.push({ obj: v, depth: depth + 1 });
        }
      } else if (Array.isArray(obj)) {
        for (let i = 0; i < obj.length && i < 250; i++) {
          const item = obj[i];
          if (item && typeof item === "object") queue.push({ obj: item, depth: depth + 1 });
        }
      } else {
        const keys = Object.keys(obj);
        for (const k of keys) {
          if (
            k === "app" ||
            k === "containerEl" ||
            k === "parent" ||
            k === "leaf" ||
            k === "dom" ||
            k === "el"
          ) {
            continue;
          }
          const v = obj[k];
          if (!v || typeof v !== "object" || v instanceof HTMLElement || v instanceof Window)
            continue;
          if (k === boxKey || k === shortKey) {
            if (isMatch(v)) return v;
          }
          if (
            depth < 2 ||
            /page|text|box|item|element|node|doc|model|data|state|layer|note/i.test(k)
          ) {
            queue.push({ obj: v, depth: depth + 1 });
          }
        }
      }
    } catch {
      /* Best effort when the view is detached. */
    }
  }
  return null;
}

function triggerFineNotesPersist(leaf, surface, pageId) {
  if (surface && typeof surface.changed === "function") {
    try {
      surface.changed(pageId ? [pageId] : undefined);
    } catch {
      /* Best effort when the view is detached. */
    }
  }
  const targets = [surface, leaf?.view];
  const methods = [
    "scheduleSave",
    "requestSave",
    "markDirty",
    "persist",
    "save",
    "commit",
    "syncTextboxes",
  ];
  for (const t of targets) {
    if (!t || typeof t !== "object") continue;
    for (const m of methods) {
      if (typeof t[m] === "function") {
        try {
          t[m]();
          return;
        } catch {
          /* Best effort when the view is detached. */
        }
      }
    }
  }
}

function resolveTappedEditTarget({ doc, card, titleEl, glossEl, bodyEl, clientX, clientY }) {
  if (
    !card ||
    typeof clientX !== "number" ||
    typeof clientY !== "number" ||
    !Number.isFinite(clientX) ||
    !Number.isFinite(clientY)
  ) {
    return null;
  }
  const hasVisibleGloss = !!(glossEl && glossEl.style.display !== "none");
  try {
    if (doc && typeof doc.elementFromPoint === "function") {
      const hit = doc.elementFromPoint(clientX, clientY);
      if (hit && card.contains(hit)) {
        if (hasVisibleGloss && (hit === glossEl || glossEl.contains(hit))) return "gloss";
        if (titleEl && (hit === titleEl || titleEl.contains(hit))) return "title";
        if (hit.closest && hit.closest(".fnsc-head")) {
          if (hasVisibleGloss) {
            const gr = glossEl.getBoundingClientRect();
            if (
              gr.width > 0 &&
              clientX >= gr.left - 4 &&
              clientX <= gr.right + 4 &&
              clientY >= gr.top - 4 &&
              clientY <= gr.bottom + 4
            ) {
              return "gloss";
            }
          }
          return "title";
        }
        if (bodyEl && (hit === bodyEl || bodyEl.contains(hit))) return "body";
      }
    }
  } catch {
    /* Best effort when the view is detached. */
  }

  const headEl = card.querySelector(".fnsc-head");
  if (card.classList.contains("is-folded") || !bodyEl) {
    if (hasVisibleGloss) {
      const gr = glossEl.getBoundingClientRect();
      if (gr.width > 0 && clientX >= gr.left - 4) return "gloss";
    }
    return "title";
  }
  if (headEl) {
    const hr = headEl.getBoundingClientRect();
    if (hr.height > 0 && clientY <= hr.bottom + 2) {
      if (hasVisibleGloss) {
        const gr = glossEl.getBoundingClientRect();
        if (
          gr.width > 0 &&
          clientX >= gr.left - 4 &&
          clientY >= gr.top - 4 &&
          clientY <= gr.bottom + 4
        ) {
          return "gloss";
        }
      }
      return "title";
    }
  }
  return "body";
}

function placeCaretAtPoint(doc, win, targetEl, clientX, clientY) {
  if (!doc || !win || !targetEl) return false;
  if (
    typeof clientX !== "number" ||
    typeof clientY !== "number" ||
    !Number.isFinite(clientX) ||
    !Number.isFinite(clientY)
  ) {
    return false;
  }
  const rect = targetEl.getBoundingClientRect();
  if (!rect || rect.width <= 0 || rect.height <= 0) return false;

  const padX = Math.min(4, rect.width / 4);
  const padY = Math.min(4, rect.height / 4);
  const x = Math.max(rect.left + padX, Math.min(rect.right - padX, clientX));
  const y = Math.max(rect.top + padY, Math.min(rect.bottom - padY, clientY));

  let range = null;
  try {
    if (typeof doc.caretRangeFromPoint === "function") {
      range = doc.caretRangeFromPoint(x, y);
    } else if (typeof doc.caretPositionFromPoint === "function") {
      const pos = doc.caretPositionFromPoint(x, y);
      if (pos && pos.offsetNode) {
        range = doc.createRange();
        range.setStart(pos.offsetNode, pos.offset || 0);
        range.collapse(true);
      }
    }
  } catch {
    range = null;
  }

  if (!range || !range.startContainer || !targetEl.contains(range.startContainer)) {
    return false;
  }

  try {
    if (range.startContainer === targetEl) {
      range.selectNodeContents(targetEl);
      range.collapse(false);
    } else {
      range.collapse(true);
    }
    const sel = win.getSelection();
    if (!sel) return false;
    sel.removeAllRanges();
    sel.addRange(range);
    return true;
  } catch {
    return false;
  }
}

function traceRoundedRect(ctx, x, y, w, h, r) {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

/* ---------- Settings Tab ---------- */

function displaySettings(containerEl, cards) {
  new Setting(containerEl)
    .setName(t("toolbar.cards.enable"))
    .setDesc(t("toolbar.cards.enableDesc"))
    .addToggle((toggle) =>
      toggle.setValue(cards.settings.enabled).onChange(async (val) => {
        cards.settings.enabled = val;
        await cards.saveSettings();
        cards.refreshAll();
      }),
    );

  new Setting(containerEl)
    .setName(t("toolbar.cards.convert"))
    .setDesc(t("toolbar.cards.convertDesc"))
    .addToggle((toggle) =>
      toggle.setValue(cards.settings.convertTextToolPin === true).onChange(async (val) => {
        cards.settings.convertTextToolPin = val;
        await cards.saveSettings();
        cards.refreshAll();
      }),
    );

  new Setting(containerEl)
    .setName(t("toolbar.cards.size"))
    .setDesc(t("toolbar.cards.sizeDesc"))
    .addSlider((slider) =>
      slider
        .setLimits(7, 15, 0.5)
        .setValue(clampCardFontSize(cards.settings.cardFontSize))
        .setDynamicTooltip()
        .onChange(async (val) => {
          cards.settings.cardFontSize = clampCardFontSize(val);
          await cards.saveSettings();
          cards.refreshAll();
        }),
    );

  new Setting(containerEl)
    .setName(t("toolbar.cards.width"))
    .setDesc(t("toolbar.cards.widthDesc"))
    .addSlider((slider) =>
      slider
        .setLimits(140, 560, 10)
        .setValue(clampCardWidth(cards.settings.cardWidth))
        .setDynamicTooltip()
        .onChange(async (val) => {
          cards.settings.cardWidth = clampCardWidth(val);
          await cards.saveSettings();
          cards.refreshAll();
        }),
    );

  new Setting(containerEl)
    .setName(t("toolbar.cards.folded"))
    .setDesc(t("toolbar.cards.foldedDesc"))
    .addToggle((toggle) =>
      toggle.setValue(cards.settings.defaultFolded).onChange(async (val) => {
        cards.settings.defaultFolded = val;
        await cards.saveSettings();
        cards.refreshAll();
      }),
    );

  new Setting(containerEl)
    .setName(t("toolbar.cards.header"))
    .setDesc(t("toolbar.cards.headerDesc"))
    .addText((text) =>
      text
        .setPlaceholder("#faf8f4")
        .setValue(cards.settings.headerBg)
        .onChange(async (val) => {
          cards.settings.headerBg = val.trim() || DEFAULT_SETTINGS.headerBg;
          await cards.saveSettings();
          cards.applyThemeVars();
        }),
    );

  new Setting(containerEl)
    .setName(t("toolbar.cards.accent"))
    .setDesc(t("toolbar.cards.accentDesc"))
    .addText((text) =>
      text
        .setPlaceholder("#1e5a52")
        .setValue(cards.settings.accentColor)
        .onChange(async (val) => {
          cards.settings.accentColor = val.trim() || DEFAULT_SETTINGS.accentColor;
          await cards.saveSettings();
          cards.applyThemeVars();
        }),
    );

  new Setting(containerEl)
    .setName(t("toolbar.cards.highlight"))
    .setDesc(t("toolbar.cards.highlightDesc"))
    .addText((text) =>
      text
        .setPlaceholder("#fff1a8")
        .setValue(cards.settings.highlightBg)
        .onChange(async (val) => {
          cards.settings.highlightBg = val.trim() || DEFAULT_SETTINGS.highlightBg;
          await cards.saveSettings();
          cards.applyThemeVars();
        }),
    );
}
export class StickyCards {
  constructor(host) {
    this.host = host;
    this.app = host.app;
    this.settings = { ...DEFAULT_SETTINGS, ...host.settings.stickyCards };
  }

  start() {
    if (typeof document === "undefined" || document.getElementById(STYLE_ELEMENT_ID)) {
      // A standalone Sticky Cards instance already owns this window.
      this.settings.enabled = false;
      return;
    }
    this.settings.cardFontSize = clampCardFontSize(this.settings.cardFontSize);
    this.settings.cardWidth = clampCardWidth(this.settings.cardWidth);

    this.foldMap = loadJsonMap(FOLD_STORAGE_KEY);
    this.widthMap = loadJsonMap(WIDTH_STORAGE_KEY);
    this.heightMap = loadJsonMap(HEIGHT_STORAGE_KEY);
    this.foldedHeightMap = loadJsonMap(FOLDED_HEIGHT_STORAGE_KEY);
    this.listeners = new AbortController();
    this.boundTextareas = new WeakSet();
    this.userTextToolBoxes = new WeakSet();
    this.styleObservers = new Map();
    this.updatingBoxes = new WeakSet();
    this.patchedPictures = new Map();
    this.patchedSurfaces = new Map();
    this.patchedRenderers = new Map();
    this.activeEditSession = null;
    this.rafId = 0;
    this._focusHoldRaf = 0;
    this._keyboardWatchTimer = 0;

    this.injectStyles();
    this.applyThemeVars();

    this.host.api.addSettings(
      { name: t("toolbar.cards.section"), display: (el) => displaySettings(el, this) },
      this.host,
    );
    this.host.register(() => this.onunload());
    {
      this.host.addCommand({
        id: "fold-all-sticky-cards",
        name: t("toolbar.cards.foldAll"),
        callback: () => this.setAllFolded(true),
      });
      this.host.addCommand({
        id: "unfold-all-sticky-cards",
        name: t("toolbar.cards.unfoldAll"),
        callback: () => this.setAllFolded(false),
      });
      this.host.addCommand({
        id: "align-sticky-cards-on-screen",
        name: t("toolbar.cards.align"),
        callback: () => this.alignStickyCardsOnScreen(),
      });
      this.host.addCommand({
        id: "reset-sticky-card-widths",
        name: t("toolbar.cards.reset"),
        callback: () => {
          this.widthMap = {};
          this.heightMap = {};
          this.foldedHeightMap = {};
          saveJsonMap(WIDTH_STORAGE_KEY, this.widthMap);
          saveJsonMap(HEIGHT_STORAGE_KEY, this.heightMap);
          saveJsonMap(FOLDED_HEIGHT_STORAGE_KEY, this.foldedHeightMap);
          this.refreshAll();
        },
      });
    }

    // Auto-save active WYSIWYG edit ONLY when tapping strictly outside the active card
    this.onDocumentPointerDown = (e) => {
      if (!this.activeEditSession) return;
      const { card } = this.activeEditSession;
      const target = e.target;
      if (card && target && (card === target || card.contains(target))) {
        return;
      }
      this.finishEditing(true);
    };
    document.addEventListener("pointerdown", this.onDocumentPointerDown, true);

    // Track caret/selection moves inside the active editing card (critical on iPadOS)
    this.onSelectionChange = () => {
      if (!this.activeEditSession) return;
      const { card } = this.activeEditSession;
      if (!card) return;
      try {
        const sel = window.getSelection();
        if (sel && sel.rangeCount > 0 && card.contains(sel.anchorNode)) {
          this.ensureEditingCardVisible();
        }
      } catch {
        /* Best effort when the view is detached. */
      }
    };
    document.addEventListener("selectionchange", this.onSelectionChange);

    // Keep editing card lifted above iPad soft keyboard whenever visualViewport resizes/scrolls
    this.onViewportChange = () => {
      if (this.activeEditSession) {
        this.ensureEditingCardVisible();
      }
    };
    if (window.visualViewport) {
      window.visualViewport.addEventListener("resize", this.onViewportChange);
      window.visualViewport.addEventListener("scroll", this.onViewportChange);
    }

    this.bodyObserver = new MutationObserver((mutations) => {
      for (const m of mutations) {
        if (m.type === "childList") {
          for (const node of m.addedNodes) {
            if (node.nodeType === 1) {
              if (
                node.classList?.contains("goodobsidian-page-textbox") ||
                node.querySelector?.(".goodobsidian-page-textbox") ||
                node.classList?.contains("goodobsidian-surface") ||
                node.querySelector?.(".goodobsidian-surface")
              ) {
                this.scheduleScan();
                return;
              }
            }
          }
        }
      }
    });

    if (document.body) {
      this.bodyObserver.observe(document.body, { childList: true, subtree: true });
    }

    if (this.app?.workspace?.on) {
      this.host.registerEvent(
        this.app.workspace.on("active-leaf-change", () => this.scheduleScan()),
      );
      this.host.registerEvent(this.app.workspace.on("layout-change", () => this.scheduleScan()));
      this.host.registerEvent(this.app.workspace.on("file-open", () => this.scheduleScan()));
    }

    this.scheduleScan();
  }

  onunload() {
    this.listeners.abort();
    this.stopFocusHold();
    this.stopKeyboardWatch();
    if (this.activeEditSession) {
      this.finishEditing(true);
    }
    this.unpatchFineNotesViews();
    if (this.onDocumentPointerDown) {
      document.removeEventListener("pointerdown", this.onDocumentPointerDown, true);
      this.onDocumentPointerDown = null;
    }
    if (this.onSelectionChange) {
      document.removeEventListener("selectionchange", this.onSelectionChange);
      this.onSelectionChange = null;
    }
    if (this.onViewportChange && window.visualViewport) {
      window.visualViewport.removeEventListener("resize", this.onViewportChange);
      window.visualViewport.removeEventListener("scroll", this.onViewportChange);
      this.onViewportChange = null;
    }
    if (this.rafId) {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    }
    if (this.bodyObserver) {
      this.bodyObserver.disconnect();
      this.bodyObserver = null;
    }
    for (const obs of this.styleObservers.values()) {
      obs.disconnect();
    }
    this.styleObservers.clear();

    const roots = Array.from(document.querySelectorAll(".goodobsidian-page-textbox.fnsc-active"));
    for (const root of roots) {
      this.teardownBox(root);
    }
    this.removeInjectedStyles();
    this.clearThemeVars();
  }

  injectStyles() {
    if (!document.head) return;
    // Remove any stale injected style elements from earlier plugin versions
    const stale = document.head.querySelectorAll('style[id^="fnsc-injected-style-"]');
    for (const el of stale) {
      if (el.id !== STYLE_ELEMENT_ID) el.remove();
    }
    let styleEl = document.getElementById(STYLE_ELEMENT_ID);
    if (!styleEl) {
      styleEl = document.createElement("style");
      styleEl.id = STYLE_ELEMENT_ID;
      document.head.appendChild(styleEl);
    }
    styleEl.textContent = INJECTED_CSS;
  }

  removeInjectedStyles() {
    const styleEl = document.getElementById(STYLE_ELEMENT_ID);
    if (styleEl) styleEl.remove();
  }

  async saveSettings() {
    this.host.settings.stickyCards = { ...this.settings };
    await this.host.saveSettings();
  }

  applyThemeVars() {
    const el = document.documentElement;
    if (!el) return;
    el.style.setProperty("--fnsc-head-bg", this.settings.headerBg || DEFAULT_SETTINGS.headerBg);
    el.style.setProperty(
      "--fnsc-accent",
      this.settings.accentColor || DEFAULT_SETTINGS.accentColor,
    );
    el.style.setProperty(
      "--fnsc-mark-bg",
      this.settings.highlightBg || DEFAULT_SETTINGS.highlightBg,
    );
  }

  clearThemeVars() {
    const el = document.documentElement;
    if (!el) return;
    el.style.removeProperty("--fnsc-head-bg");
    el.style.removeProperty("--fnsc-accent");
    el.style.removeProperty("--fnsc-mark-bg");
  }

  scheduleScan() {
    if (this.rafId) return;
    this.rafId = window.requestAnimationFrame(() => {
      this.rafId = 0;
      this.refreshAll();
    });
  }

  /* ---------- FineNotes Surface, Renderer & Tool Patching ---------- */

  patchFineNotesViews(plugin = this) {
    if (!this.app?.workspace?.iterateAllLeaves) return;
    this.app.workspace.iterateAllLeaves((leaf) => {
      const view = leaf?.view;
      if (!view?.surface || view.plugin !== this.host) return;
      if (!this.patchedPictures.has(view) && typeof view.cropPicture === "function") {
        const original = view.cropPicture;
        this.patchedPictures.set(view, original);
        view.cropPicture = async function (page, crop) {
          if (!plugin.settings.enabled) return original.call(this, page, crop);
          const boxes = page.textBoxes;
          let blob;
          try {
            page.textBoxes = blankStickyTextBoxes(boxes);
            blob = await original.call(this, page, crop);
          } finally {
            page.textBoxes = boxes;
          }
          if (!blob) return blob;
          return plugin.paintScreenshotCards(
            blob,
            crop,
            boxes || [],
            this.file?.path || "",
            page.id,
            this.surface,
          );
        };
      }
      this.patchSurface(view.surface, view);
    });
  }

  patchSurface(surface, view = null, plugin = this) {
    if (!surface) return;

    if (!this.patchedSurfaces.has(surface)) {
      const record = {
        surface,
        origRenderDry: surface.renderDry,
        origSyncViewport: surface.syncViewport,
        origSyncTextBoxes: surface.syncTextBoxes,
        origSetExtent: surface.scroller?.setExtent,
        origLabelTextHeight: surface.labelTextHeight,
        origPressHeldText: surface.pressHeldText,
        origFocusTextBox: surface.focusTextBox,
        origSelectionPicture: surface.selectionPicture,
        overlayCanvas: null,
        overlayRaf: 0,
      };
      this.patchedSurfaces.set(surface, record);

      if (typeof record.origSelectionPicture === "function") {
        surface.selectionPicture = async function (selection, background) {
          const renderSelection = plugin.settings.enabled
            ? { ...selection, textBoxes: blankStickyTextBoxes(selection.textBoxes) }
            : selection;
          const result = await record.origSelectionPicture.call(this, renderSelection, background);
          if (!result || !plugin.settings.enabled) return result;
          const bounds = this.groupBounds(selection);
          if (!bounds) return result;
          const padX = (result.width - (bounds.maxX - bounds.minX)) / 2;
          const padY = (result.height - (bounds.maxY - bounds.minY)) / 2;
          let filePath = view?.file?.path || "";
          if (!filePath) {
            plugin.app?.workspace?.iterateAllLeaves?.((leaf) => {
              if (leaf.view?.surface === this) filePath = leaf.view.file?.path || "";
            });
          }
          const crop = {
            x: bounds.minX - padX,
            y: bounds.minY - padY,
            width: result.width,
            height: result.height,
          };
          result.blob = await plugin.paintScreenshotCards(
            result.blob,
            crop,
            selection.textBoxes || [],
            filePath,
            selection.pageId,
            this,
          );
          const folded = (selection.textBoxes || []).filter((tb) => {
            const card = this.textBoxInputs
              ?.get?.(`${selection.pageId}:${tb.id}`)
              ?.root?.querySelector?.(":scope > .fnsc-card");
            return (
              isStickyText(tb.text) &&
              !tb.rotation &&
              card?.classList.contains("is-folded") &&
              card.getBoundingClientRect().width > 0
            );
          });
          if (folded.length) {
            const other = this.groupBounds({
              ...selection,
              textBoxes: selection.textBoxes.filter((tb) => !folded.includes(tb)),
            });
            const cards = folded.map((tb) => ({
              tb,
              rect: this.textBoxInputs
                .get(`${selection.pageId}:${tb.id}`)
                .root.querySelector(":scope > .fnsc-card")
                .getBoundingClientRect(),
            }));
            const height = foldedScreenshotHeight(result.height, crop.y, padY, other?.maxY, cards);
            if (height < result.height) {
              try {
                const bitmap = await createImageBitmap(result.blob);
                try {
                  const canvas = document.createElement("canvas");
                  canvas.width = bitmap.width;
                  canvas.height = Math.max(1, Math.ceil((bitmap.height * height) / result.height));
                  canvas.getContext("2d").drawImage(bitmap, 0, 0);
                  const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
                  if (blob) {
                    result.blob = blob;
                    result.height = height;
                  }
                } finally {
                  bitmap.close?.();
                }
              } catch {
                /* Keep the original image if trimming fails. */
              }
            }
          }
          return result;
        };
      }

      // 1) Hook scroller.setExtent so bottom sticky cards always get enough trailY above iPad keyboard
      if (surface.scroller && typeof record.origSetExtent === "function") {
        surface.scroller.setExtent = function (opts) {
          if (opts && plugin.activeEditSession && plugin.activeEditSession.surface === surface) {
            const neededTrail = plugin.computeKeyboardTrailY(surface);
            if (neededTrail > (opts.trailY || 0)) {
              return record.origSetExtent.call(
                this,
                Object.assign({}, opts, { trailY: neededTrail }),
              );
            }
          }
          return record.origSetExtent.call(this, opts);
        };
      }

      // 2) Hook labelTextHeight so vertical Lasso resize (is-n / is-s) shrinks smoothly on sticky cards
      if (typeof record.origLabelTextHeight === "function") {
        surface.labelTextHeight = function (tbObj, w) {
          if (plugin.settings.enabled && tbObj && isStickyText(tbObj.text)) {
            let isFolded = false;
            try {
              const inputs = surface.textBoxInputs;
              if (inputs && typeof inputs.values === "function") {
                for (const viewObj of inputs.values()) {
                  if (viewObj && viewObj.id === tbObj.id && viewObj.root) {
                    isFolded = viewObj.root.classList.contains("fnsc-folded");
                    break;
                  }
                }
              }
            } catch {
              /* Best effort when the view is detached. */
            }
            return isFolded ? 22 : 38;
          }
          return record.origLabelTextHeight.call(this, tbObj, w);
        };
      }

      // 3) Hook pressHeldText: keep Fold (▲) clickable and capture 2nd-tap coordinates on held sticky cards
      if (typeof record.origPressHeldText === "function") {
        surface.pressHeldText = function (viewObj, key, evt) {
          if (plugin.settings.enabled && viewObj?.root?.classList?.contains("fnsc-active")) {
            if (evt?.target?.closest?.(".fnsc-arrow, .fnsc-toolbar, .fnsc-editing")) {
              return;
            }
            if (evt && typeof evt.clientX === "number" && typeof evt.clientY === "number") {
              this._fnscLastHeldTap = {
                boxKey: key,
                clientX: evt.clientX,
                clientY: evt.clientY,
                time: performance.now(),
              };
            }
          }
          return record.origPressHeldText.call(this, viewObj, key, evt);
        };
      }

      // 4) Hook focusTextBox: 2nd tap on a selected (is-held) sticky card opens WYSIWYG edit at the tapped spot
      if (typeof record.origFocusTextBox === "function") {
        surface.focusTextBox = function (inputEl) {
          if (
            plugin.settings.enabled &&
            inputEl?.closest?.(".goodobsidian-page-textbox.fnsc-active")
          ) {
            const root = inputEl.closest(".goodobsidian-page-textbox.fnsc-active");
            const card = root?.querySelector(":scope > .fnsc-card");
            if (root && card) {
              const boxKey = root.getAttribute("data-textbox-key") || "";
              const lastTap = this._fnscLastHeldTap;
              this._fnscLastHeldTap = null;
              let tapOpts = {};
              if (lastTap && lastTap.boxKey === boxKey && performance.now() - lastTap.time < 1500) {
                tapOpts = { clientX: lastTap.clientX, clientY: lastTap.clientY };
              } else if (
                this.tapClient &&
                typeof this.tapClient.x === "number" &&
                typeof this.tapClient.y === "number"
              ) {
                tapOpts = { clientX: this.tapClient.x, clientY: this.tapClient.y };
              }
              plugin.startEditing(root, inputEl, card, tapOpts);
            }
            return;
          }
          return record.origFocusTextBox.call(this, inputEl);
        };
      }

      // 5) Hook renderDry / syncViewport / syncTextBoxes to keep ink-over-card overlay in sync
      if (typeof record.origRenderDry === "function") {
        surface.renderDry = function (...args) {
          const res = record.origRenderDry.apply(this, args);
          plugin.ensureRendererPatched(this);
          plugin.paintInkOverlay(this);
          return res;
        };
      }

      if (typeof record.origSyncViewport === "function") {
        surface.syncViewport = function (...args) {
          const res = record.origSyncViewport.apply(this, args);
          plugin.ensureRendererPatched(this);
          plugin.paintInkOverlay(this);
          return res;
        };
      }

      if (typeof record.origSyncTextBoxes === "function") {
        surface.syncTextBoxes = function (...args) {
          const res = record.origSyncTextBoxes.apply(this, args);
          plugin.scheduleOverlayPaint(this);
          return res;
        };
      }
    }

    this.ensureRendererPatched(surface);
  }

  ensureRendererPatched(surface, plugin = this) {
    const renderer = surface?.renderer;
    if (!renderer || this.patchedRenderers.has(renderer)) return;
    const methods = [
      "renderWet",
      "renderWetMany",
      "renderWetStrokes",
      "renderWetRuns",
      "clearWet",
      "replayWet",
    ];
    const originals = {};
    for (const name of methods) {
      if (typeof renderer[name] === "function") {
        originals[name] = renderer[name];
        renderer[name] = function (...args) {
          const res = originals[name].apply(this, args);
          plugin.paintInkOverlay(surface);
          return res;
        };
      }
    }
    this.patchedRenderers.set(renderer, { renderer, originals });
  }

  unpatchFineNotesViews() {
    for (const [view, original] of this.patchedPictures) {
      try {
        view.cropPicture = original;
      } catch {
        /* Best effort when the view is detached. */
      }
    }
    this.patchedPictures.clear();
    for (const { renderer, originals } of this.patchedRenderers.values()) {
      for (const [name, fn] of Object.entries(originals)) {
        try {
          renderer[name] = fn;
        } catch {
          /* Best effort when the view is detached. */
        }
      }
    }
    this.patchedRenderers.clear();

    for (const rec of this.patchedSurfaces.values()) {
      const s = rec.surface;
      try {
        if (rec.overlayRaf) window.cancelAnimationFrame(rec.overlayRaf);
        if (rec.overlayCanvas) rec.overlayCanvas.remove();
        if (s.scroller && rec.origSetExtent) s.scroller.setExtent = rec.origSetExtent;
        if (rec.origLabelTextHeight) s.labelTextHeight = rec.origLabelTextHeight;
        if (rec.origPressHeldText) s.pressHeldText = rec.origPressHeldText;
        if (rec.origFocusTextBox) s.focusTextBox = rec.origFocusTextBox;
        if (rec.origRenderDry) s.renderDry = rec.origRenderDry;
        if (rec.origSyncViewport) s.syncViewport = rec.origSyncViewport;
        if (rec.origSyncTextBoxes) s.syncTextBoxes = rec.origSyncTextBoxes;
        if (rec.origSelectionPicture) s.selectionPicture = rec.origSelectionPicture;
      } catch {
        /* Best effort when the view is detached. */
      }
    }
    this.patchedSurfaces.clear();
  }

  async paintScreenshotCards(blob, crop, boxes, filePath, pageId, surface) {
    const cards = boxes.filter((tb) => isStickyText(tb.text));
    if (!cards.length) return blob;
    let bitmap;
    try {
      bitmap = await createImageBitmap(blob);
      const canvas = document.createElement("canvas");
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      const ctx = canvas.getContext("2d");
      if (!ctx) return blob;
      ctx.drawImage(bitmap, 0, 0);
      ctx.setTransform(
        canvas.width / crop.width,
        0,
        0,
        canvas.height / crop.height,
        (-crop.x * canvas.width) / crop.width,
        (-crop.y * canvas.height) / crop.height,
      );
      for (const tb of cards) {
        const key = `${filePath}::${pageId}:${tb.id}`;
        const card = surface?.textBoxInputs
          ?.get?.(`${pageId}:${tb.id}`)
          ?.root?.querySelector?.(":scope > .fnsc-card");
        if (!drawLiveStickyCardOnCanvas(ctx, tb, card)) {
          drawStickyCardOnCanvas(ctx, tb, this.isFolded(key), this.settings.cardFontSize || 12);
        }
      }
      return await new Promise((resolve) =>
        canvas.toBlob((result) => resolve(result || blob), "image/png"),
      );
    } catch {
      return blob;
    } finally {
      bitmap?.close?.();
    }
  }

  /* ---------- Lightweight Ink-Over-Card Overlay (Highlighter & Pen above Opaque Cards) ---------- */

  ensureInkOverlayCanvas(surface, record) {
    if (!surface || !surface.paperEl || !record) return null;
    if (
      record.overlayCanvas &&
      record.overlayCanvas.isConnected &&
      record.overlayCanvas.parentNode === surface.paperEl
    ) {
      return record.overlayCanvas;
    }
    const existing = surface.paperEl.querySelector(":scope > .fnsc-ink-overlay");
    if (existing) {
      record.overlayCanvas = existing;
      return existing;
    }
    const doc = surface.paperEl.ownerDocument || document;
    const canvas = doc.createElement("canvas");
    canvas.className = "fnsc-ink-overlay";
    canvas.setAttribute("aria-hidden", "true");
    canvas.style.display = "none";
    surface.paperEl.appendChild(canvas);
    record.overlayCanvas = canvas;
    return canvas;
  }

  scheduleOverlayPaint(surface) {
    if (!surface) return;
    const rec = this.patchedSurfaces.get(surface);
    if (!rec || rec.overlayRaf) return;
    rec.overlayRaf = window.requestAnimationFrame(() => {
      rec.overlayRaf = 0;
      this.paintInkOverlay(surface);
    });
  }

  hideInkOverlay(canvas) {
    if (!canvas) return;
    if (canvas.style.display !== "none") {
      const ctx = canvas.getContext("2d");
      if (ctx) {
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, canvas.width, canvas.height);
      }
      canvas.style.display = "none";
    }
  }

  paintInkOverlay(surface) {
    if (!surface || !surface.paperEl || !surface.renderer || !surface.doc) return;
    const rec = this.patchedSurfaces.get(surface);
    if (!rec) return;
    const canvas = this.ensureInkOverlayCanvas(surface, rec);
    if (!canvas) return;

    if (!this.settings.enabled) {
      this.hideInkOverlay(canvas);
      return;
    }

    const renderer = surface.renderer;
    const scale =
      typeof surface.unitScale === "number" &&
      Number.isFinite(surface.unitScale) &&
      surface.unitScale > 0.05
        ? surface.unitScale
        : typeof surface.scale === "number" && surface.scale > 0.05
          ? surface.scale
          : 1;
    const dpr = renderer.screen?.dpr || window.devicePixelRatio || 1;
    const cssW = Math.max(
      1,
      Math.round(renderer.screen?.width || surface.cssW || surface.surfaceEl?.clientWidth || 1),
    );
    const cssH = Math.max(
      1,
      Math.round(renderer.screen?.height || surface.cssH || surface.surfaceEl?.clientHeight || 1),
    );
    const pxW = Math.max(1, Math.round(cssW * dpr));
    const pxH = Math.max(1, Math.round(cssH * dpr));

    const activeRoots = surface.textBoxesEl
      ? surface.textBoxesEl.querySelectorAll(
          ":scope > .goodobsidian-page-textbox.fnsc-active:not(.fnsc-editing):not(.is-parked)",
        )
      : null;

    if (!activeRoots || activeRoots.length === 0) {
      this.hideInkOverlay(canvas);
      return;
    }

    const ox = typeof renderer.originX === "number" ? renderer.originX : surface.offsetX || 0;
    const viewTop =
      typeof renderer.view?.scrollY === "number"
        ? renderer.view.scrollY
        : (surface.scroller?.position?.y || 0) / scale;
    const viewBottom = viewTop + cssH / scale;
    const viewLeft = -ox / scale;
    const viewRight = viewLeft + cssW / scale;
    const cardFontSize = clampCardFontSize(this.settings.cardFontSize);

    const pageCards = new Map();
    for (const root of activeRoots) {
      const boxKey = root.getAttribute("data-textbox-key") || "";
      const { pageId, id } = parseTextboxKey(boxKey);
      if (!pageId) continue;

      const pageBox =
        typeof surface.boxForPage === "function"
          ? surface.boxForPage(pageId)
          : surface.pageLayout?.boxes?.find((b) => b.id === pageId);
      const page =
        pageBox && typeof surface.pageAt === "function"
          ? surface.pageAt(pageBox.index)
          : surface.doc.pages?.find((p) => p.id === pageId);
      if (!pageBox || !page) continue;

      const leftPx = parseFloat(root.style.left);
      const topPx = parseFloat(root.style.top);
      const wPx = parseFloat(root.style.getPropertyValue("--fnsc-box-w")) || root.offsetWidth;
      const hPx = parseFloat(root.style.getPropertyValue("--fnsc-box-h")) || root.offsetHeight;
      if (!Number.isFinite(leftPx) || !Number.isFinite(topPx) || !(wPx > 1) || !(hPx > 1)) continue;

      const layoutX = leftPx / scale;
      const layoutY = topPx / scale;
      const wU = wPx / scale;
      const hU = hPx / scale;

      if (
        layoutX + wU < viewLeft ||
        layoutX > viewRight ||
        layoutY + hU < viewTop ||
        layoutY > viewBottom
      ) {
        continue;
      }

      const tbObj =
        typeof surface.liveTextBox === "function" ? surface.liveTextBox(pageId, id) : null;
      const rotation = tbObj && typeof tbObj.rotation === "number" ? tbObj.rotation : 0;

      const minX = layoutX - pageBox.x;
      const minY = layoutY - pageBox.y;
      const maxX = minX + wU;
      const maxY = minY + hU;
      const r = Math.min(cardFontSize * 0.62, wU / 2, hU / 2);

      let bucket = pageCards.get(pageId);
      if (!bucket) {
        bucket = { pageBox, page, rects: [] };
        pageCards.set(pageId, bucket);
      }
      bucket.rects.push({ minX, minY, maxX, maxY, w: wU, h: hU, r, rotation });
    }

    if (pageCards.size === 0) {
      this.hideInkOverlay(canvas);
      return;
    }

    const wetCanvas = renderer.wet?.canvas;
    const wetVisible = !!(
      wetCanvas &&
      !wetCanvas.classList.contains("goodobsidian-wet-hidden") &&
      wetCanvas.width > 0 &&
      wetCanvas.height > 0
    );

    let preview = {};
    try {
      if (typeof surface.erasePreviewPass === "function") {
        preview = surface.erasePreviewPass() || {};
      }
    } catch {
      /* Best effort when the view is detached. */
    }
    const usePressure = surface.inkPressure === true;

    const drawJobs = [];
    const canPaintStrokes =
      typeof renderer.paintStroke === "function" &&
      typeof renderer.toLayoutSpace === "function" &&
      typeof renderer.enterPage === "function";

    if (canPaintStrokes) {
      for (const { pageBox, page, rects } of pageCards.values()) {
        const strokes = Array.isArray(page.strokes) ? page.strokes : [];
        if (strokes.length === 0) continue;

        let hiddenLayers = null;
        try {
          if (typeof renderer.hiddenLayersOf === "function") {
            hiddenLayers = renderer.hiddenLayersOf(page.id);
          }
        } catch {
          /* Best effort when the view is detached. */
        }

        let uMinX = Infinity,
          uMinY = Infinity,
          uMaxX = -Infinity,
          uMaxY = -Infinity;
        for (const rc of rects) {
          const pad = rc.rotation ? Math.hypot(rc.w, rc.h) : 0;
          const x0 = rc.minX - pad;
          const y0 = rc.minY - pad;
          const x1 = rc.maxX + pad;
          const y1 = rc.maxY + pad;
          if (x0 < uMinX) uMinX = x0;
          if (y0 < uMinY) uMinY = y0;
          if (x1 > uMaxX) uMaxX = x1;
          if (y1 > uMaxY) uMaxY = y1;
        }

        const hlStrokes = [];
        const otherStrokes = [];
        for (const st of strokes) {
          if (!st || st.onSticky !== undefined) continue;
          if (hiddenLayers && hiddenLayers.size > 0 && st.layer && hiddenLayers.has(st.layer))
            continue;

          let reach = null;
          try {
            if (typeof renderer.strokeReach === "function") {
              reach = renderer.strokeReach(st);
            }
          } catch {
            /* Best effort when the view is detached. */
          }

          if (reach) {
            if (
              reach.maxX < uMinX ||
              reach.minX > uMaxX ||
              reach.maxY < uMinY ||
              reach.minY > uMaxY
            ) {
              continue;
            }
            let hitsAny = false;
            for (const rc of rects) {
              const pad = rc.rotation ? Math.hypot(rc.w, rc.h) : 0;
              if (
                reach.maxX >= rc.minX - pad &&
                reach.minX <= rc.maxX + pad &&
                reach.maxY >= rc.minY - pad &&
                reach.minY <= rc.maxY + pad
              ) {
                hitsAny = true;
                break;
              }
            }
            if (!hitsAny) continue;
          }

          if (st.tool === "highlighter") hlStrokes.push(st);
          else otherStrokes.push(st);
        }

        if (hlStrokes.length > 0 || otherStrokes.length > 0) {
          drawJobs.push({
            pageBox,
            rects,
            uBounds: { minX: uMinX, minY: uMinY, maxX: uMaxX, maxY: uMaxY },
            hlStrokes,
            otherStrokes,
          });
        }
      }
    }

    if (drawJobs.length === 0 && !wetVisible) {
      this.hideInkOverlay(canvas);
      return;
    }

    if (canvas.width !== pxW) canvas.width = pxW;
    if (canvas.height !== pxH) canvas.height = pxH;
    const nextCssW = `${cssW}px`;
    const nextCssH = `${cssH}px`;
    if (canvas.style.width !== nextCssW) canvas.style.width = nextCssW;
    if (canvas.style.height !== nextCssH) canvas.style.height = nextCssH;

    const sy = surface.scroller?.position?.y ?? viewTop * scale;
    const nextTransform = `translate(${(-ox).toFixed(2)}px, ${sy.toFixed(2)}px)`;
    if (canvas.style.transform !== nextTransform) canvas.style.transform = nextTransform;
    if (canvas.style.display !== "block") canvas.style.display = "block";

    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "source-over";
    ctx.clearRect(0, 0, pxW, pxH);

    // 1. Paint dry strokes clipped strictly to visible sticky card rects
    for (const job of drawJobs) {
      ctx.save();
      renderer.toLayoutSpace(ctx);
      renderer.enterPage(ctx, job.pageBox);
      try {
        // Clip each card rect (handling optional rotation cleanly)
        const hasRotated = job.rects.some((rc) => rc.rotation);
        if (!hasRotated) {
          ctx.beginPath();
          for (const rc of job.rects) {
            traceRoundedRect(ctx, rc.minX, rc.minY, rc.w, rc.h, rc.r);
          }
          ctx.clip();
          for (const st of job.hlStrokes) {
            renderer.paintStroke(
              ctx,
              st,
              job.uBounds,
              usePressure,
              "day",
              preview.hidden,
              preview.replaced,
              preview.greyed,
            );
          }
          for (const st of job.otherStrokes) {
            renderer.paintStroke(
              ctx,
              st,
              job.uBounds,
              usePressure,
              "day",
              preview.hidden,
              preview.replaced,
              preview.greyed,
            );
          }
        } else {
          for (const rc of job.rects) {
            ctx.save();
            if (rc.rotation) {
              ctx.translate(rc.minX, rc.minY);
              ctx.rotate(rc.rotation);
              ctx.beginPath();
              traceRoundedRect(ctx, 0, 0, rc.w, rc.h, rc.r);
              ctx.clip();
              ctx.rotate(-rc.rotation);
              ctx.translate(-rc.minX, -rc.minY);
            } else {
              ctx.beginPath();
              traceRoundedRect(ctx, rc.minX, rc.minY, rc.w, rc.h, rc.r);
              ctx.clip();
            }
            for (const st of job.hlStrokes) {
              renderer.paintStroke(
                ctx,
                st,
                job.uBounds,
                usePressure,
                "day",
                preview.hidden,
                preview.replaced,
                preview.greyed,
              );
            }
            for (const st of job.otherStrokes) {
              renderer.paintStroke(
                ctx,
                st,
                job.uBounds,
                usePressure,
                "day",
                preview.hidden,
                preview.replaced,
                preview.greyed,
              );
            }
            ctx.restore();
          }
        }
      } finally {
        ctx.restore(); // matches renderer.enterPage's save()
        ctx.restore(); // matches our outer save()
      }
    }

    // 2. Mirror live wet stroke clipped strictly to visible sticky card rects
    if (wetVisible && typeof renderer.toLayoutSpace === "function") {
      ctx.save();
      try {
        renderer.toLayoutSpace(ctx);
        ctx.beginPath();
        for (const { pageBox, rects } of pageCards.values()) {
          for (const rc of rects) {
            if (rc.rotation) {
              // Approximate axis-aligned clip for rotated wet stroke mirror
              traceRoundedRect(ctx, pageBox.x + rc.minX, pageBox.y + rc.minY, rc.w, rc.h, rc.r);
            } else {
              traceRoundedRect(ctx, pageBox.x + rc.minX, pageBox.y + rc.minY, rc.w, rc.h, rc.r);
            }
          }
        }
        ctx.clip();
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.globalAlpha = 1;
        ctx.globalCompositeOperation = "source-over";
        ctx.drawImage(wetCanvas, 0, 0, pxW, pxH);
      } finally {
        ctx.restore();
      }
    }
  }

  /* ---------- Create / Delete Sticky Cards ---------- */

  createStickyCardAt(view, pageIndex, pagePoint) {
    const surface = view?.surface;
    if (!surface || view?.isProtected?.() || view?.refuseOnPdfTab?.()) return;

    const pageBox =
      surface.pageLayout?.boxes?.find((b) => b.index === pageIndex) ||
      surface.pageLayout?.boxes?.[pageIndex];
    const page =
      typeof surface.pageAt === "function"
        ? surface.pageAt(pageIndex)
        : surface.doc?.pages?.[pageIndex];

    if (!pageBox || !page || typeof surface.addTextBox !== "function") return;

    const defaultW = clampCardWidth(this.settings.cardWidth);
    const existing = (page.textBoxes || [])
      .filter((box) => isStickyText(box.text))
      .map((box) => {
        const key = `${view?.file?.path || ""}::${page.id}:${box.id}`;
        return { x: box.x, w: this.getCardWidthUnits(key) };
      });
    const { x, w } = findSnapColumnForNewCard(existing, pagePoint.x, defaultW, pageBox.width);
    const y = Math.max(6, Math.min(pagePoint.y, Math.max(6, pageBox.height - 60)));

    surface.addTextBox(pageBox, { x, y, w });

    const tbObj = page.textBoxes?.[page.textBoxes.length - 1];
    if (!tbObj) return;

    const boxKey = `${page.id}:${tbObj.id}`;
    const viewObj = surface.textBoxInputs?.get?.(boxKey);
    if (!viewObj || !viewObj.root || !viewObj.input) return;

    tbObj.text = CARD_MARKER;
    viewObj.input.value = CARD_MARKER;
    try {
      viewObj.input.blur();
    } catch {
      /* Best effort when the view is detached. */
    }
    try {
      surface.releaseHeldText?.();
    } catch {
      /* Best effort when the view is detached. */
    }
    try {
      surface.callbacks?.onTextEditing?.(null);
    } catch {
      /* Best effort when the view is detached. */
    }
    viewObj.root.classList.remove("is-held", "is-tappable");

    const cardKey = this.getCardKey(viewObj.root);
    this.foldMap[cardKey] = false;
    if (w !== defaultW) this.setCardWidthUnits(cardKey, w);
    saveJsonMap(FOLD_STORAGE_KEY, this.foldMap);

    this.syncBox(viewObj.root);
    const card = viewObj.root.querySelector(":scope > .fnsc-card");
    if (card) {
      this.startEditing(viewObj.root, viewObj.input, card, {
        focusTarget: "title",
        isNew: true,
      });
    }
  }

  deleteStickyCard(root) {
    if (!root || !root.isConnected) return;
    if (this.activeEditSession && this.activeEditSession.root === root) {
      this.stopFocusHold();
      this.stopKeyboardWatch();
      if (this.activeEditSession.cleanupCaretListeners) {
        this.activeEditSession.cleanupCaretListeners();
      }
      this.activeEditSession = null;
    }

    const leaf = this.findLeafForElement(root);
    const surface = leaf?.view?.surface;
    const boxKey = root.getAttribute("data-textbox-key") || "";
    const { pageId, id } = parseTextboxKey(boxKey);
    const textarea = root.querySelector(":scope > .goodobsidian-page-textbox-input");

    // Clear any active FineNotes pointer/pinch state BEFORE and AFTER DOM removal
    // so 1-finger panning never turns into pinch-zoom on iPad
    clearFineNotesPointers(surface);
    try {
      document.activeElement?.blur?.();
    } catch {
      /* Best effort when the view is detached. */
    }

    this.teardownBox(root);

    if (surface && boxKey) {
      const tbObj = findFineNotesTextbox(surface, root, this.resolvePageScale(root) || 1);
      if (tbObj) tbObj.text = "";
      if (textarea) textarea.value = "";
      const viewObj = surface.textBoxInputs?.get?.(boxKey);
      let removed = false;
      if (viewObj && typeof surface.removeIfEmpty === "function") {
        try {
          surface.removeIfEmpty(viewObj);
          removed = true;
        } catch {
          /* Best effort when the view is detached. */
        }
      }
      if (!removed) {
        const page = surface.doc?.pages?.find((p) => p.id === pageId);
        if (page && Array.isArray(page.textBoxes)) {
          const idx = page.textBoxes.findIndex((b) => b.id === id);
          if (idx >= 0) page.textBoxes.splice(idx, 1);
          try {
            surface.syncTextBoxes?.();
          } catch {
            /* Best effort when the view is detached. */
          }
          triggerFineNotesPersist(leaf, surface, pageId);
        }
      }
      try {
        surface.ensurePaperSize?.();
      } catch {
        /* Best effort when the view is detached. */
      }
      this.scheduleOverlayPaint(surface);
      clearFineNotesPointers(surface);
      window.setTimeout(() => clearFineNotesPointers(surface), 60);
    }
  }

  /* ---------- iPad Keyboard Visibility Lift ---------- */

  getKeyboardHeight(doc = document) {
    let best = 0;
    const targets = [doc.body, doc.documentElement];
    for (const el of targets) {
      if (!el) continue;
      try {
        const raw = getComputedStyle(el).getPropertyValue("--keyboard-height");
        const val = parseFloat(raw);
        if (Number.isFinite(val) && val > best) best = val;
      } catch {
        /* Best effort when the view is detached. */
      }
    }
    return best;
  }

  isTouchOrMobileDevice() {
    if (Platform && (Platform.isMobile || Platform.isIosApp || Platform.isAndroidApp)) {
      return true;
    }
    try {
      return (
        (navigator.maxTouchPoints || 0) > 1 &&
        /Mac|iPad|iPhone|Android/i.test(navigator.userAgent || "")
      );
    } catch {
      return false;
    }
  }

  computeKeyboardReservePx(win = window, doc = document) {
    const innerH = win.innerHeight || 768;
    const innerW = win.innerWidth || 1024;
    const isLandscape = innerW > innerH;
    const cssKb = this.getKeyboardHeight(doc);

    let vvKb = 0;
    const vv = win.visualViewport;
    if (vv && Number.isFinite(vv.height)) {
      const diff = innerH - (vv.offsetTop + vv.height);
      if (diff > 60) vvKb = diff;
    }

    // Obsidian mobile toolbar sits directly above the iOS keyboard + predictive bar when open
    let mobileToolbarReserve = 0;
    try {
      const mt = doc.querySelector(".mobile-toolbar");
      if (mt) {
        const r = mt.getBoundingClientRect();
        if (r && r.height > 12 && r.top > 80 && r.top < innerH - 40) {
          mobileToolbarReserve = innerH - r.top;
        }
      }
    } catch {
      /* Best effort when the view is detached. */
    }

    // Use the estimate only when WebKit and Obsidian report no keyboard edge.
    const measured = Math.max(cssKb, vvKb, mobileToolbarReserve);
    if (measured || !this.isTouchOrMobileDevice()) return measured;
    return innerH * (isLandscape ? 0.57 : 0.47);
  }

  computeKeyboardTrailY(surface) {
    const doc = surface?.surfaceEl?.ownerDocument || document;
    const win = doc.defaultView || window;
    const reserve = this.computeKeyboardReservePx(win, doc);
    // Add generous scroll runway so even a card touching the bottom edge of the last page lifts completely clear
    return reserve > 0 ? Math.ceil(reserve + 180) : 0;
  }

  captureScrollSnapshot(surface) {
    const ancestors = [];
    const el = surface?.surfaceEl;
    const win = el?.ownerDocument?.defaultView || window;
    for (let cur = el?.parentElement; cur; cur = cur.parentElement) {
      ancestors.push({ el: cur, top: cur.scrollTop, left: cur.scrollLeft });
    }
    return {
      ancestors,
      windowX: win.scrollX || 0,
      windowY: win.scrollY || 0,
    };
  }

  restoreNativeScrollSnapshot(snap, win = window) {
    if (!snap) return;
    for (const a of snap.ancestors) {
      if (!a.el || !a.el.isConnected) continue;
      if (a.el.scrollTop !== a.top) a.el.scrollTop = a.top;
      if (a.el.scrollLeft !== a.left) a.el.scrollLeft = a.left;
    }
    if ((win.scrollX || 0) !== snap.windowX || (win.scrollY || 0) !== snap.windowY) {
      try {
        win.scrollTo(snap.windowX, snap.windowY);
      } catch {
        /* Best effort when the view is detached. */
      }
    }
  }

  startFocusHold(surface, targetEl, snap) {
    this.stopFocusHold();
    const doc = targetEl?.ownerDocument || document;
    const win = doc.defaultView || window;
    const endAt = performance.now() + 1200;

    const tick = () => {
      this._focusHoldRaf = 0;
      if (!this.activeEditSession || this.activeEditSession.surface !== surface) return;
      this.restoreNativeScrollSnapshot(snap, win);
      this.ensureEditingCardVisible();
      if (performance.now() < endAt) {
        this._focusHoldRaf = win.requestAnimationFrame(tick);
      }
    };
    tick();
  }

  stopFocusHold() {
    if (this._focusHoldRaf) {
      window.cancelAnimationFrame(this._focusHoldRaf);
      this._focusHoldRaf = 0;
    }
  }

  startKeyboardWatch() {
    this.stopKeyboardWatch();
    this._lastSeenKeyboardHeight = this.getKeyboardHeight();
    this._keyboardWatchTimer = window.setInterval(() => {
      if (!this.activeEditSession) {
        this.stopKeyboardWatch();
        return;
      }
      const kh = this.getKeyboardHeight();
      if (kh !== this._lastSeenKeyboardHeight) {
        this._lastSeenKeyboardHeight = kh;
        this.ensureEditingCardVisible();
      }
    }, 120);
  }

  stopKeyboardWatch() {
    if (this._keyboardWatchTimer) {
      window.clearInterval(this._keyboardWatchTimer);
      this._keyboardWatchTimer = 0;
    }
  }

  getActiveCaretRect(win, doc, card) {
    try {
      const sel = win.getSelection();
      if (!sel || sel.rangeCount === 0 || !card.contains(sel.anchorNode)) return null;
      const range = sel.getRangeAt(0);

      // 1) Direct client rects
      const rects = range.getClientRects();
      if (rects && rects.length > 0) {
        const last = rects[rects.length - 1];
        if (last && (last.height > 0 || last.top > 0)) {
          return { top: last.top, bottom: last.bottom };
        }
      }

      // 2) Range bounding rect
      const bRect = range.getBoundingClientRect();
      if (bRect && (bRect.height > 0 || bRect.top > 0)) {
        return { top: bRect.top, bottom: bRect.bottom };
      }

      // 3) Fallback for collapsed caret at empty <p><br></p> or end of <li> on iOS WebKit
      let node = range.startContainer;
      if (
        node &&
        node.nodeType === 1 &&
        range.startOffset > 0 &&
        node.childNodes[range.startOffset - 1]
      ) {
        const prev = node.childNodes[range.startOffset - 1];
        if (prev.nodeType === 1) node = prev;
      } else if (node && node.nodeType === 1 && node.childNodes[range.startOffset]) {
        const cur = node.childNodes[range.startOffset];
        if (cur.nodeType === 1) node = cur;
      }
      const el = node?.nodeType === 1 ? node : node?.parentElement;
      const block = el?.closest?.("li, p, div, span") || el;
      if (block && card.contains(block)) {
        const er = block.getBoundingClientRect();
        if (er && er.height > 0) {
          return { top: er.top, bottom: er.bottom };
        }
      }
    } catch {
      /* Best effort when the view is detached. */
    }
    return null;
  }

  ensureEditingCardVisible() {
    const session = this.activeEditSession;
    if (!session || !session.card || !session.root) return;

    const surface = session.surface || this.findLeafForElement(session.root)?.view?.surface;
    if (!surface || !surface.surfaceEl || !surface.scroller) return;

    const doc = session.root.ownerDocument || document;
    const win = doc.defaultView || window;

    // Ensure scroller has enough trailY BEFORE computing/applying scroll
    try {
      surface.ensurePaperSize?.();
    } catch {
      /* Best effort when the view is detached. */
    }

    const surfaceRect = surface.surfaceEl.getBoundingClientRect();
    const vv = win.visualViewport;
    const vvBottom = vv ? vv.offsetTop + vv.height : win.innerHeight;
    const reservedKb = this.computeKeyboardReservePx(win, doc);
    let top = Math.max(surfaceRect.top, vv?.offsetTop || 0);
    const view = surface.surfaceEl.closest(".goodobsidian-view");
    for (const bar of view?.querySelectorAll(".goodobsidian-toolbar, .goodobsidian-options") ||
      []) {
      const r = bar.getBoundingClientRect();
      // Ignore side and bottom docks, and hidden rows.
      if (r.height > 0 && r.width > r.height && r.top <= top + 12 && r.bottom > top) {
        top = r.bottom;
      }
    }
    const visibleTop = top + 12;
    const visibleBottom = Math.min(surfaceRect.bottom, vvBottom, win.innerHeight - reservedKb) - 12;

    if (visibleBottom <= visibleTop + 28) return;

    const cardRect = session.card.getBoundingClientRect();
    const availH = visibleBottom - visibleTop;
    const caret = this.getActiveCaretRect(win, doc, session.card);
    let deltaY = 0;
    if (cardRect.height <= availH) {
      if (cardRect.bottom > visibleBottom) deltaY = cardRect.bottom - visibleBottom;
      else if (cardRect.top < visibleTop) deltaY = cardRect.top - visibleTop;
    } else {
      // Keep the heading in view until the typing line itself needs more room.
      const line = caret && caret.bottom - caret.top <= availH ? caret : null;
      if (!line) deltaY = cardRect.top - visibleTop;
      else if (line.bottom > visibleBottom) deltaY = line.bottom - visibleBottom;
      else if (line.top < visibleTop) deltaY = line.top - visibleTop;
      else if (cardRect.top < visibleTop) {
        deltaY = Math.max(cardRect.top - visibleTop, line.bottom - visibleBottom);
      }
    }

    if (Math.abs(deltaY) < 1) return;

    try {
      const pos = surface.scroller.position;
      if (pos && typeof pos.x === "number" && typeof pos.y === "number") {
        surface.scroller.setPosition(pos.x, pos.y + deltaY);
        if ("textSeen" in surface) surface.textSeen = null;
        surface.syncViewport?.();
        surface.requestFrame?.();
      }
    } catch {
      /* Best effort when the view is detached. */
    }
  }

  /* ---------- Leaf / Scale / State Helpers ---------- */

  findLeafForElement(el) {
    const leafEl = el?.closest?.(".workspace-leaf");
    if (!leafEl || !this.app?.workspace?.iterateAllLeaves) return null;
    let found = null;
    this.app.workspace.iterateAllLeaves((leaf) => {
      if (leaf.containerEl === leafEl) found = leaf;
    });
    return found;
  }

  resolvePageScale(root) {
    const leaf = this.findLeafForElement(root);
    const surface = leaf?.view?.surface;
    if (surface) {
      if (
        typeof surface.unitScale === "number" &&
        Number.isFinite(surface.unitScale) &&
        surface.unitScale > 0.05
      ) {
        return surface.unitScale;
      }
      if (
        typeof surface.scale === "number" &&
        Number.isFinite(surface.scale) &&
        surface.scale > 0.05
      ) {
        return surface.scale;
      }
    }
    const paper = root?.closest?.(".goodobsidian-paper");
    if (paper) {
      const pxW = parseFloat(paper.style?.width) || paper.offsetWidth;
      const layoutW = surface?.pageLayout?.width || DEFAULT_PAGE_WIDTH;
      if (Number.isFinite(pxW) && pxW > 50 && Number.isFinite(layoutW) && layoutW > 50) {
        return pxW / layoutW;
      }
    }
    return null;
  }

  shouldPassThroughForDrawing(root, card, e) {
    if (card.classList.contains("fnsc-editing")) return false;
    const target = e.target;
    // Dedicated controls (Fold arrow, drag handle, edit toolbar, width resize handle) handle their own gestures
    if (
      target &&
      target.closest?.(".fnsc-arrow, .fnsc-drag-handle, .fnsc-toolbar, .fnsc-resize-handle")
    ) {
      return false;
    }
    // Everything else on a non-editing card passes through to FineNotes:
    // - 1st tap selects the sticky note (is-held) with native handles
    // - 2nd tap on a selected card triggers pressHeldText -> focusTextBox -> startEditing at tap point
    // - Finger drag scrolls the page (or moves the card when held); Apple Pencil draws/highlights on top
    return true;
  }

  getCardKey(root) {
    const boxKey = root.getAttribute("data-textbox-key") || "";
    const leaf = this.findLeafForElement(root);
    let filePath = leaf?.view?.file?.path || "";
    if (!filePath && this.app?.workspace?.getActiveFile) {
      filePath = this.app.workspace.getActiveFile()?.path || "";
    }
    return `${filePath}::${boxKey}`;
  }

  getCardWidthUnits(cardKey) {
    if (Object.prototype.hasOwnProperty.call(this.widthMap, cardKey)) {
      return clampStoredCardWidth(this.widthMap[cardKey]);
    }
    return clampCardWidth(this.settings.cardWidth);
  }

  setCardWidthUnits(cardKey, widthUnits) {
    const clamped = clampStoredCardWidth(widthUnits);
    this.widthMap[cardKey] = clamped;
    saveJsonMap(WIDTH_STORAGE_KEY, this.widthMap);
    return clamped;
  }

  isFolded(cardKey) {
    if (Object.prototype.hasOwnProperty.call(this.foldMap, cardKey)) {
      return this.foldMap[cardKey] === true;
    }
    return this.settings.defaultFolded === true;
  }

  setFolded(root, card, cardKey, folded) {
    if (folded && this.activeEditSession && this.activeEditSession.root === root) {
      this.finishEditing(true);
    }

    const leaf = this.findLeafForElement(root);
    const surface = leaf?.view?.surface;
    const scale = this.resolvePageScale(root) || 1;
    const tbObj = findFineNotesTextbox(surface, root, scale);
    if (card.classList.contains("is-folded") === folded) return;
    const oldH = card.getBoundingClientRect().height / scale;

    if (tbObj) {
      if (folded) {
        // Preserve any custom expanded height before folding into a crisp horizontal bar
        if (!card.classList.contains("is-folded") && typeof tbObj.h === "number" && tbObj.h > 14) {
          this.heightMap[cardKey] = clampStoredCardHeight(tbObj.h);
          saveJsonMap(HEIGHT_STORAGE_KEY, this.heightMap);
        }
        const savedFoldedH = Object.prototype.hasOwnProperty.call(this.foldedHeightMap, cardKey)
          ? clampStoredCardHeight(this.foldedHeightMap[cardKey])
          : null;
        if (savedFoldedH !== null) {
          tbObj.h = savedFoldedH;
        } else {
          delete tbObj.h;
        }
      } else {
        // Restore saved expanded height (or auto height) on unfold
        const savedExpandedH = Object.prototype.hasOwnProperty.call(this.heightMap, cardKey)
          ? clampStoredCardHeight(this.heightMap[cardKey])
          : null;
        if (savedExpandedH !== null) {
          tbObj.h = savedExpandedH;
        } else {
          delete tbObj.h;
        }
      }
      root._fnscLastTbH = typeof tbObj.h === "number" ? tbObj.h : null;
    }

    this.foldMap[cardKey] = folded;
    saveJsonMap(FOLD_STORAGE_KEY, this.foldMap);
    root.classList.toggle("fnsc-folded", folded);
    card.classList.toggle("is-folded", folded);
    const arrow = card.querySelector(".fnsc-arrow");
    if (arrow) {
      arrow.setAttribute(
        "aria-label",
        folded ? t("toolbar.cards.expand") : t("toolbar.cards.fold"),
      );
    }
    const textarea = root.querySelector(":scope > .goodobsidian-page-textbox-input");
    if (textarea) {
      this.updateCardLayout(root, textarea, card);
    }
    if (surface && tbObj) {
      const { pageId } = parseTextboxKey(root.getAttribute("data-textbox-key") || "");
      const pageBox =
        pageId && typeof surface.boxForPage === "function" ? surface.boxForPage(pageId) : null;
      const newH = card.getBoundingClientRect().height / scale;
      const cardRect = card.getBoundingClientRect();
      const entries = Array.from(
        document.querySelectorAll(".goodobsidian-page-textbox.fnsc-active"),
      )
        .filter((otherRoot) => otherRoot !== root && this.findLeafForElement(otherRoot) === leaf)
        .map((otherRoot) => {
          const otherPageId = parseTextboxKey(
            otherRoot.getAttribute("data-textbox-key") || "",
          ).pageId;
          const other = findFineNotesTextbox(surface, otherRoot, scale);
          const rect = otherRoot.getBoundingClientRect();
          return (
            other && {
              root: otherRoot,
              tb: other,
              pageId: otherPageId,
              x: other.x,
              y: other.y,
              w: rect.width / scale,
              h: rect.height / scale,
            }
          );
        })
        .filter(Boolean);
      const current = { pageId, x: tbObj.x, y: tbObj.y, w: cardRect.width / scale };
      const shifts = computeVerticalReflowShifts(
        current,
        entries,
        newH - oldH,
        newH,
        pageBox?.height || 2000,
        folded,
      );
      for (const { other, y } of shifts) {
        other.tb.y = y;
        other.root.style.top = `${(((pageBox?.y || 0) + y) * scale).toFixed(2)}px`;
      }
      if (shifts.length) triggerFineNotesPersist(leaf, surface, pageId);
    }
    if (surface) {
      this.scheduleOverlayPaint(surface);
    }
  }

  alignStickyCardsOnScreen() {
    const byLeaf = new Map();
    for (const root of document.querySelectorAll(".goodobsidian-page-textbox.fnsc-active")) {
      const rect = root.getBoundingClientRect();
      if (
        !rect.width ||
        !rect.height ||
        rect.bottom <= 0 ||
        rect.right <= 0 ||
        rect.top >= window.innerHeight ||
        rect.left >= window.innerWidth
      ) {
        continue;
      }
      const leaf = this.findLeafForElement(root);
      const surface = leaf?.view?.surface;
      const pageId = parseTextboxKey(root.getAttribute("data-textbox-key") || "").pageId;
      const pageBox = pageId && surface?.boxForPage?.(pageId);
      const scale = this.resolvePageScale(root) || 1;
      const tb = surface && findFineNotesTextbox(surface, root, scale);
      if (!leaf || !pageBox || !tb || !Number.isFinite(tb.x) || !Number.isFinite(tb.y)) continue;
      if (!byLeaf.has(leaf)) byLeaf.set(leaf, []);
      byLeaf.get(leaf).push({
        root,
        tb,
        surface,
        pageBox,
        pageId,
        scale,
        x: tb.x,
        y: tb.y,
        w: rect.width / scale,
        pageWidth: pageBox.width,
      });
    }
    for (const [leaf, entries] of byLeaf) {
      const changedPages = new Map();
      for (const { entry, x } of computeColumnAlignment(entries)) {
        if (entry.tb.x === x) continue;
        entry.tb.x = x;
        entry.root.style.left = `${((entry.pageBox.x || 0) + x) * entry.scale}px`;
        changedPages.set(entry.pageId, entry.surface);
      }
      for (const [pageId, surface] of changedPages) triggerFineNotesPersist(leaf, surface, pageId);
    }
  }

  setAllFolded(folded) {
    const roots = Array.from(document.querySelectorAll(".goodobsidian-page-textbox.fnsc-active"));
    roots.sort(
      (a, b) => (a.getBoundingClientRect().top - b.getBoundingClientRect().top) * (folded ? -1 : 1),
    );
    for (const root of roots) {
      const card = root.querySelector(":scope > .fnsc-card");
      if (!card) continue;
      const key = this.getCardKey(root);
      this.setFolded(root, card, key, folded);
    }
  }

  updateCardLayout(root, textarea, card) {
    if (!card || this.updatingBoxes.has(root)) return;

    // Skip relayout while FineNotes is live-scaling root via corner handles (startTextScale) or pinch zoom
    if (root.style && root.style.transform && root.style.transform.includes("scale(")) {
      return;
    }

    this.updatingBoxes.add(root);
    try {
      const pageScale = this.resolvePageScale(root);
      const effectiveScale =
        typeof pageScale === "number" && Number.isFinite(pageScale) && pageScale > 0.05
          ? pageScale
          : Math.max(0.1, extractEffectiveFontPx(textarea) / 12);

      const leaf = this.findLeafForElement(root);
      const surface = leaf?.view?.surface;
      const boxKey = root.getAttribute("data-textbox-key") || "";
      const { pageId } = parseTextboxKey(boxKey);
      const tbObj = findFineNotesTextbox(surface, root, effectiveScale);

      // FineNotes places selected roots on each drag frame. Leave that geometry
      // alone until FineNotes clears groupDrag and applies the committed frame.
      if (isNativeGroupDragBox(surface, pageId, tbObj)) {
        this.scheduleOverlayPaint(surface);
        return;
      }

      const dragHandle = card.querySelector(".fnsc-drag-handle");
      if (dragHandle) {
        dragHandle.classList.toggle("is-hidden", !tbObj);
      }

      const cardKey = this.getCardKey(root);
      const isFolded = card.classList.contains("is-folded");
      const isHeld = root.classList.contains("is-held");
      const isDragging = root.classList.contains("is-dragging");
      const draftFrame =
        surface?.frameDraft && surface.frameDraft.key === boxKey ? surface.frameDraft.frame : null;
      const isNativeResizing = !!draftFrame || isDragging;

      if (draftFrame) {
        root._fnscHadDraft = true;
      }

      const liveTbW = tbObj && typeof tbObj.w === "number" && tbObj.w > 30 ? tbObj.w : null;
      const liveTbH = tbObj && typeof tbObj.h === "number" && tbObj.h > 14 ? tbObj.h : null;

      // Adopt width/height changes committed by FineNotes native Lasso handles (side drag or corner scale)
      if (!draftFrame && tbObj) {
        const hadDraft = root._fnscHadDraft === true;
        if (hadDraft) root._fnscHadDraft = false;

        const wChanged =
          liveTbW !== null &&
          (hadDraft ||
            (root._fnscLastTbW !== undefined && Math.abs(liveTbW - root._fnscLastTbW) > 1.5));
        if (wChanged) {
          const adoptedW = clampStoredCardWidth(liveTbW);
          this.widthMap[cardKey] = adoptedW;
          saveJsonMap(WIDTH_STORAGE_KEY, this.widthMap);
        }

        const prevH = root._fnscLastTbH;
        const hChanged =
          hadDraft ||
          (prevH !== undefined &&
            ((liveTbH === null) !== (prevH === null) ||
              (liveTbH !== null && prevH !== null && Math.abs(liveTbH - prevH) > 1.5)));
        if (hChanged) {
          if (isFolded) {
            if (liveTbH !== null) {
              this.foldedHeightMap[cardKey] = clampStoredCardHeight(liveTbH);
            } else {
              delete this.foldedHeightMap[cardKey];
            }
            saveJsonMap(FOLDED_HEIGHT_STORAGE_KEY, this.foldedHeightMap);
          } else {
            if (liveTbH !== null) {
              this.heightMap[cardKey] = clampStoredCardHeight(liveTbH);
            } else {
              delete this.heightMap[cardKey];
            }
            saveJsonMap(HEIGHT_STORAGE_KEY, this.heightMap);
          }
        }
      }

      // Compute effective width (live draft during drag -> saved/default width otherwise)
      const hasCustomWidth = Object.prototype.hasOwnProperty.call(this.widthMap, cardKey);
      let effectiveWidthUnits =
        draftFrame && typeof draftFrame.w === "number"
          ? clampStoredCardWidth(draftFrame.w)
          : this.getCardWidthUnits(cardKey);

      const pageBox =
        pageId && typeof surface?.boxForPage === "function" ? surface.boxForPage(pageId) : null;
      // Keep collapsed cards horizontal unless user explicitly narrowed them
      if (isFolded && !isNativeResizing && !hasCustomWidth && effectiveWidthUnits < 180) {
        effectiveWidthUnits = Math.min(
          clampCardWidth(this.settings.cardWidth),
          Math.max(180, effectiveWidthUnits),
        );
      }

      if (pageBox && tbObj && typeof tbObj.x === "number" && !isNativeResizing && !isHeld) {
        const fitted = fitCardToPage(tbObj.x, effectiveWidthUnits, pageBox.width);
        tbObj.x = fitted.x;
        effectiveWidthUnits = fitted.width;
        root.style.left = `${((pageBox.x || 0) + tbObj.x) * effectiveScale}px`;
      }

      // Sync tbObj.w ONLY when FineNotes is NOT holding/dragging the box
      if (tbObj && !isNativeResizing && !isHeld) {
        if (typeof tbObj.w === "number" && Math.abs(tbObj.w - effectiveWidthUnits) > 2) {
          tbObj.w = effectiveWidthUnits;
          if ("fit" in tbObj) delete tbObj.fit;
        } else if (
          typeof tbObj.width === "number" &&
          Math.abs(tbObj.width - effectiveWidthUnits) > 2
        ) {
          tbObj.width = effectiveWidthUnits;
        }
      }

      // Compute effective height:
      // - During active draft drag: follow draftFrame.h live
      // - Folded: default to auto single-line horizontal bar unless user explicitly set a folded height
      // - Expanded: follow saved heightMap or tbObj.h if present, else auto
      let effectiveHeightUnits = null;
      if (draftFrame) {
        effectiveHeightUnits =
          typeof draftFrame.h === "number" && draftFrame.h > 14 ? draftFrame.h : null;
      } else if (isFolded) {
        effectiveHeightUnits = Object.prototype.hasOwnProperty.call(this.foldedHeightMap, cardKey)
          ? clampStoredCardHeight(this.foldedHeightMap[cardKey])
          : null;
      } else {
        if (Object.prototype.hasOwnProperty.call(this.heightMap, cardKey)) {
          effectiveHeightUnits = clampStoredCardHeight(this.heightMap[cardKey]);
        } else if (liveTbH !== null) {
          effectiveHeightUnits = clampStoredCardHeight(liveTbH);
        }
      }

      // Ensure tbObj.h matches folded auto-height when not actively dragging so Lasso box hugs the bar
      if (tbObj && !isNativeResizing && !isHeld) {
        if (effectiveHeightUnits !== null) {
          if (typeof tbObj.h !== "number" || Math.abs(tbObj.h - effectiveHeightUnits) > 2) {
            tbObj.h = effectiveHeightUnits;
          }
        } else if (isFolded && "h" in tbObj) {
          delete tbObj.h;
        }
      }

      root._fnscLastTbW = tbObj && typeof tbObj.w === "number" ? tbObj.w : effectiveWidthUnits;
      root._fnscLastTbH = tbObj && typeof tbObj.h === "number" && tbObj.h > 14 ? tbObj.h : null;

      const cardFontSize = clampCardFontSize(this.settings.cardFontSize);
      const desiredFontPx = cardFontSize * effectiveScale;
      const visualWidthPx = effectiveWidthUnits * effectiveScale;

      const shrink = Math.min(1, Math.max(0.05, desiredFontPx / MIN_RENDER_FONT_PX));
      const renderFontPx = desiredFontPx / shrink;
      const renderWidthPx = visualWidthPx / shrink;

      if (effectiveHeightUnits !== null) {
        const renderHeightPx = (effectiveHeightUnits * effectiveScale) / shrink;
        const nextCardH = `${renderHeightPx.toFixed(2)}px`;
        if (card.style.getPropertyValue("--fnsc-card-h") !== nextCardH) {
          card.style.setProperty("--fnsc-card-h", nextCardH);
        }
        card.classList.add("fnsc-custom-h");
        card.classList.toggle(
          "fnsc-folded-tall",
          isFolded && effectiveHeightUnits > cardFontSize * 3.2,
        );
      } else {
        card.classList.remove("fnsc-custom-h", "fnsc-folded-tall");
        card.style.removeProperty("--fnsc-card-h");
      }

      const nextFs = `${renderFontPx.toFixed(3)}px`;
      const nextCardW = `${renderWidthPx.toFixed(2)}px`;
      const nextTransform = shrink < 0.9999 ? `scale(${shrink.toFixed(5)})` : "none";

      if (card.style.getPropertyValue("--fnsc-fs") !== nextFs) {
        card.style.setProperty("--fnsc-fs", nextFs);
      }
      if (card.style.getPropertyValue("--fnsc-card-w") !== nextCardW) {
        card.style.setProperty("--fnsc-card-w", nextCardW);
      }
      const nextArrowTarget = `${(MIN_ARROW_TARGET_PX / shrink).toFixed(2)}px`;
      if (card.style.getPropertyValue("--fnsc-arrow-target") !== nextArrowTarget) {
        card.style.setProperty("--fnsc-arrow-target", nextArrowTarget);
      }
      if (card.style.transform !== nextTransform) {
        card.style.transform = nextTransform;
      }
      if (card.style.transformOrigin !== "0px 0px") {
        card.style.transformOrigin = "0 0";
      }

      const rawCardH = card.offsetHeight || 28;
      const visualBoxW = visualWidthPx;
      const visualBoxH = Math.max(14, rawCardH * shrink);

      const nextBoxW = `${visualBoxW.toFixed(2)}px`;
      const nextBoxH = `${visualBoxH.toFixed(2)}px`;

      if (root.style.getPropertyValue("--fnsc-box-w") !== nextBoxW) {
        root.style.setProperty("--fnsc-box-w", nextBoxW);
      }
      if (root.style.getPropertyValue("--fnsc-box-h") !== nextBoxH) {
        root.style.setProperty("--fnsc-box-h", nextBoxH);
      }

      if (surface) {
        this.scheduleOverlayPaint(surface);
      }
    } finally {
      this.updatingBoxes.delete(root);
    }
  }

  refreshAll() {
    this.patchFineNotesViews();

    const boxes = document.querySelectorAll(".goodobsidian-page-textbox");
    for (const root of boxes) {
      this.syncBox(root);
    }
    for (const [el, obs] of this.styleObservers.entries()) {
      if (!el.isConnected) {
        obs.disconnect();
        this.styleObservers.delete(el);
      }
    }
    for (const rec of this.patchedSurfaces.values()) {
      this.scheduleOverlayPaint(rec.surface);
    }
  }

  teardownBox(root) {
    if (this.activeEditSession && this.activeEditSession.root === root) {
      this.finishEditing(false);
    }
    root.classList.remove("fnsc-active", "fnsc-folded", "fnsc-editing");
    root.style.removeProperty("--fnsc-box-w");
    root.style.removeProperty("--fnsc-box-h");
    const card = root.querySelector(":scope > .fnsc-card");
    if (card) card.remove();
    const obs = this.styleObservers.get(root);
    if (obs) {
      obs.disconnect();
      this.styleObservers.delete(root);
    }
  }

  bindTextarea(root, textarea) {
    if (this.boundTextareas.has(textarea)) return;
    this.boundTextareas.add(textarea);

    const onInput = () => {
      // If user is typing/pasting directly in FineNotes's Text tool (not already a sticky card),
      // keep it as a normal Text box unless convertTextToolPin is explicitly enabled.
      if (!root.classList.contains("fnsc-active") && !hasCardMarker(textarea.value || "")) {
        this.userTextToolBoxes.add(root);
      }
      this.syncBox(root);
    };
    const onUpdate = () => this.syncBox(root);

    const options = { signal: this.listeners.signal };
    textarea.addEventListener("input", onInput, options);
    textarea.addEventListener("blur", onUpdate, options);
    textarea.addEventListener("change", onUpdate, options);

    textarea.addEventListener(
      "focus",
      () => {
        if (root.classList.contains("fnsc-active")) {
          textarea.blur();
          const leaf = this.findLeafForElement(root);
          try {
            leaf?.view?.surface?.callbacks?.onTextEditing?.(null);
          } catch {
            /* Best effort when the view is detached. */
          }
        }
      },
      options,
    );
  }

  watchBoxStyle(root, textarea) {
    if (this.styleObservers.has(root)) return;
    const obs = new MutationObserver(() => {
      if (this.updatingBoxes.has(root)) return;
      const card = root.querySelector(":scope > .fnsc-card");
      if (card) this.updateCardLayout(root, textarea, card);
    });
    obs.observe(root, { attributes: true, attributeFilter: ["style", "class"] });
    obs.observe(textarea, { attributes: true, attributeFilter: ["style"] });
    this.styleObservers.set(root, obs);
  }

  syncBox(root) {
    const textarea = root.querySelector(":scope > .goodobsidian-page-textbox-input");
    if (!textarea) return;

    this.bindTextarea(root, textarea);

    const rawText = textarea.value || "";
    const isMarkedCard = hasCardMarker(rawText);
    const isLegacyPin = !isMarkedCard && isStickyText(rawText);

    // Do NOT hijack boxes typed/pasted in the Text tool unless convertTextToolPin is enabled
    if (
      isLegacyPin &&
      !this.settings.convertTextToolPin &&
      (this.userTextToolBoxes.has(root) || document.activeElement === textarea)
    ) {
      if (root.classList.contains("fnsc-active")) {
        this.teardownBox(root);
      }
      return;
    }

    if (!this.settings.enabled || (!isMarkedCard && !isLegacyPin)) {
      if (root.classList.contains("fnsc-active")) {
        this.teardownBox(root);
      }
      return;
    }

    const parsed = parseStickyCard(rawText);
    if (!parsed) {
      this.teardownBox(root);
      return;
    }

    root.classList.add("fnsc-active");
    this.watchBoxStyle(root, textarea);

    let card = root.querySelector(":scope > .fnsc-card");
    const cardKey = this.getCardKey(root);
    const isEditingThis = this.activeEditSession && this.activeEditSession.root === root;
    const folded = isEditingThis ? false : this.isFolded(cardKey);

    if (!card) {
      card = this.createCardElement(root, textarea);
      root.appendChild(card);
    }

    root.classList.toggle("fnsc-folded", folded);
    card.classList.toggle("is-folded", folded);

    if (!isEditingThis && card.dataset.rawText !== rawText) {
      card.dataset.rawText = rawText;
      this.renderCardContent(card, parsed);
    }

    this.updateCardLayout(root, textarea, card);
  }

  /* ---------- Paste Markdown into Editing Card ---------- */

  applyMarkdownToEditingCard(root, textarea, card, rawMarkdown) {
    const parsed = parseAnyMarkdownToCard(rawMarkdown);
    if (!parsed) return false;

    const doc = card.ownerDocument || document;
    const titleEl = card.querySelector(".fnsc-title");
    const glossEl = card.querySelector(".fnsc-gloss");
    const bodyEl = card.querySelector(".fnsc-body");

    if (titleEl && parsed.title) {
      titleEl.textContent = parsed.title;
    }

    if (glossEl) {
      if (parsed.gloss) {
        glossEl.style.display = "";
        glossEl.textContent = parsed.gloss;
        glossEl.setAttribute("contenteditable", "true");
        glossEl.setAttribute("data-placeholder", t("toolbar.cards.subtitle"));
        glossEl.setAttribute("dir", "auto");
      } else if (!glossEl.textContent.trim()) {
        glossEl.style.display = "none";
        glossEl.removeAttribute("contenteditable");
      }
    }

    if (bodyEl) {
      if (parsed.blocks.length > 0) {
        renderBlocksIntoBody(doc, bodyEl, parsed.blocks, false);
      } else if (!bodyEl.textContent.trim()) {
        const p = doc.createElement("p");
        p.appendChild(doc.createElement("br"));
        bodyEl.appendChild(p);
      }
      syncBodyEmptyAttr(bodyEl);
    }

    this.updateCardLayout(root, textarea, card);
    this.ensureEditingCardVisible();
    return true;
  }

  /* ---------- Inline WYSIWYG Edit Mode ---------- */

  startEditing(root, textarea, card, opts = {}) {
    if (this.activeEditSession && this.activeEditSession.root === root) return;
    if (this.activeEditSession) {
      this.finishEditing(true);
    }

    const leaf = this.findLeafForElement(root);
    const surface = leaf?.view?.surface;
    if (surface) {
      this.patchSurface(surface);
      try {
        surface.releaseHeldText?.();
      } catch {
        /* Best effort when the view is detached. */
      }
      try {
        surface.callbacks?.onTextEditing?.(null);
      } catch {
        /* Best effort when the view is detached. */
      }
    }
    root.classList.remove("is-held", "is-tappable");
    try {
      textarea.blur();
    } catch {
      /* Best effort when the view is detached. */
    }

    const cardKey = this.getCardKey(root);
    if (this.isFolded(cardKey)) {
      this.setFolded(root, card, cardKey, false);
    }

    const parsed = parseStickyCard(textarea.value || "") || {
      title: "",
      gloss: "",
      blocks: [],
    };

    const titleEl = card.querySelector(".fnsc-title");
    const glossEl = card.querySelector(".fnsc-gloss");
    const bodyEl = card.querySelector(".fnsc-body");
    const doc = card.ownerDocument || document;
    const win = doc.defaultView || window;

    const hasTapPoint =
      typeof opts.clientX === "number" &&
      typeof opts.clientY === "number" &&
      Number.isFinite(opts.clientX) &&
      Number.isFinite(opts.clientY);

    const tappedSection = hasTapPoint
      ? resolveTappedEditTarget({
          doc,
          card,
          titleEl,
          glossEl,
          bodyEl,
          clientX: opts.clientX,
          clientY: opts.clientY,
        })
      : null;

    const preEl =
      tappedSection === "gloss" ? glossEl : tappedSection === "title" ? titleEl : bodyEl;
    const preTargetTop = hasTapPoint && preEl ? preEl.getBoundingClientRect().top : null;

    root.classList.add("fnsc-editing");
    card.classList.add("fnsc-editing");

    if (titleEl) {
      titleEl.textContent = parsed.title || "";
      titleEl.setAttribute("contenteditable", "true");
      titleEl.setAttribute("data-placeholder", t("toolbar.cards.title"));
      titleEl.setAttribute("dir", "auto");
    }

    if (glossEl) {
      if (parsed.gloss) {
        glossEl.style.display = "";
        glossEl.textContent = parsed.gloss;
        glossEl.setAttribute("contenteditable", "true");
        glossEl.setAttribute("data-placeholder", t("toolbar.cards.subtitle"));
        glossEl.setAttribute("dir", "auto");
      } else {
        glossEl.style.display = "none";
        glossEl.textContent = "";
        glossEl.removeAttribute("contenteditable");
      }
    }

    if (bodyEl) {
      unwrapBdiElements(bodyEl);
      if (!bodyEl.textContent.trim() && bodyEl.children.length === 0) {
        const p = doc.createElement("p");
        p.appendChild(doc.createElement("br"));
        bodyEl.appendChild(p);
      }
      bodyEl.setAttribute("contenteditable", "true");
      bodyEl.setAttribute("data-placeholder", t("toolbar.cards.body"));
      bodyEl.setAttribute("dir", "auto");
      syncBodyEmptyAttr(bodyEl);
    }

    const scrollSnap = this.captureScrollSnapshot(surface);

    this.activeEditSession = {
      root,
      textarea,
      card,
      surface,
      isNew: opts.isNew === true,
    };

    // Immediately boost scroller trailY so ensureEditingCardVisible() is never clamped
    try {
      surface?.ensurePaperSize?.();
    } catch {
      /* Best effort when the view is detached. */
    }
    this.updateCardLayout(root, textarea, card);
    this.startKeyboardWatch();
    if (surface) this.scheduleOverlayPaint(surface);

    const onCaretMove = () => {
      if (this.activeEditSession && this.activeEditSession.card === card) {
        this.ensureEditingCardVisible();
        window.setTimeout(() => this.ensureEditingCardVisible(), 60);
        window.setTimeout(() => this.ensureEditingCardVisible(), 220);
      }
    };
    card.addEventListener("pointerup", onCaretMove);
    card.addEventListener("touchend", onCaretMove, { passive: true });
    card.addEventListener("keyup", onCaretMove);
    card.addEventListener("focusin", onCaretMove);
    this.activeEditSession.cleanupCaretListeners = () => {
      card.removeEventListener("pointerup", onCaretMove);
      card.removeEventListener("touchend", onCaretMove);
      card.removeEventListener("keyup", onCaretMove);
      card.removeEventListener("focusin", onCaretMove);
    };

    const resolvedSection =
      tappedSection || (opts.focusTarget === "title" || !parsed.title ? "title" : "body");
    const targetEl =
      resolvedSection === "gloss" && glossEl && glossEl.style.display !== "none"
        ? glossEl
        : resolvedSection === "title" && titleEl
          ? titleEl
          : bodyEl;

    const postTargetTop = hasTapPoint && targetEl ? targetEl.getBoundingClientRect().top : null;
    const adjustedY =
      hasTapPoint &&
      preTargetTop !== null &&
      postTargetTop !== null &&
      preTargetTop > 0 &&
      postTargetTop > 0
        ? opts.clientY + (postTargetTop - preTargetTop)
        : opts.clientY;

    const applyInitialCaret = () => {
      if (!targetEl) return;
      try {
        targetEl.focus({ preventScroll: true });
      } catch {
        targetEl.focus();
      }
      const placed = hasTapPoint && placeCaretAtPoint(doc, win, targetEl, opts.clientX, adjustedY);
      if (!placed) {
        try {
          const sel = win.getSelection();
          const range = doc.createRange();
          range.selectNodeContents(targetEl);
          range.collapse(false);
          sel.removeAllRanges();
          sel.addRange(range);
        } catch {
          /* Best effort when the view is detached. */
        }
      }
    };

    // Focus synchronously inside the user gesture so iPadOS opens the keyboard reliably
    applyInitialCaret();

    window.requestAnimationFrame(() => {
      if (!this.activeEditSession || this.activeEditSession.card !== card) return;
      if (doc.activeElement !== targetEl) {
        applyInitialCaret();
      }
      this.updateCardLayout(root, textarea, card);
      if (surface) {
        this.startFocusHold(surface, targetEl, scrollSnap);
      } else {
        this.ensureEditingCardVisible();
      }
      window.setTimeout(() => this.ensureEditingCardVisible(), 140);
      window.setTimeout(() => this.ensureEditingCardVisible(), 340);
      window.setTimeout(() => this.ensureEditingCardVisible(), 650);
    });
  }

  finishEditing(saveChanges) {
    const session = this.activeEditSession;
    if (!session) return;
    this.activeEditSession = null;
    this.stopFocusHold();
    this.stopKeyboardWatch();
    if (session.cleanupCaretListeners) session.cleanupCaretListeners();

    const { root, textarea, card, surface, isNew } = session;
    const titleEl = card.querySelector(".fnsc-title");
    const glossEl = card.querySelector(".fnsc-gloss");
    const bodyEl = card.querySelector(".fnsc-body");

    const titleText = (titleEl ? titleEl.textContent : "").trim();
    const glossText = (
      glossEl && glossEl.style.display !== "none" ? glossEl.textContent : ""
    ).trim();
    const bodyMd = bodyEl ? serializeBodyToMarkdown(bodyEl) : "";

    if (isNew && !titleText && !glossText && !bodyMd) {
      window.setTimeout(() => this.deleteStickyCard(root), 20);
      return;
    }

    if (titleEl) {
      titleEl.removeAttribute("contenteditable");
      titleEl.removeAttribute("data-placeholder");
      titleEl.removeAttribute("dir");
    }
    if (glossEl) {
      glossEl.removeAttribute("contenteditable");
      glossEl.removeAttribute("data-placeholder");
      glossEl.removeAttribute("dir");
    }
    if (bodyEl) {
      bodyEl.removeAttribute("contenteditable");
      bodyEl.removeAttribute("data-placeholder");
      bodyEl.removeAttribute("data-empty");
      bodyEl.removeAttribute("dir");
    }

    root.classList.remove("fnsc-editing");
    card.classList.remove("fnsc-editing");

    if (saveChanges) {
      const nextRaw = buildStickyMarkdown(titleText, glossText, bodyMd);
      card.dataset.rawText = nextRaw;
      if (textarea.value !== nextRaw) {
        setNativeTextareaValue(textarea, nextRaw);
      }
      const parsed = parseStickyCard(nextRaw);
      if (parsed) this.renderCardContent(card, parsed);
    } else {
      const parsed = parseStickyCard(textarea.value || "");
      if (parsed) {
        card.dataset.rawText = textarea.value || "";
        this.renderCardContent(card, parsed);
      }
    }

    this.updateCardLayout(root, textarea, card);

    // Restore normal scroller bounds (trailY -> 0) and repaint ink overlay
    if (surface) {
      try {
        surface.ensurePaperSize?.();
        surface.syncViewport?.();
        surface.requestFrame?.();
      } catch {
        /* Best effort when the view is detached. */
      }
      this.scheduleOverlayPaint(surface);
    }
  }

  /* ---------- Card DOM Construction ---------- */

  createCardElement(root, textarea) {
    const doc = root.ownerDocument || document;
    const card = doc.createElement("div");
    card.className = "fnsc-card";

    // Block pointer/touch bubbling ONLY while editing or on dedicated controls;
    // otherwise let FineNotes handle 1st-tap select, 2nd-tap edit, scrolling, pinch, and pen ink!
    const stopPointerIfNeeded = (e) => {
      if (this.shouldPassThroughForDrawing(root, card, e)) return;
      e.stopPropagation();
    };
    for (const ev of [
      "pointerdown",
      "pointermove",
      "pointerup",
      "pointercancel",
      "mousedown",
      "mouseup",
      "click",
      "dblclick",
    ]) {
      card.addEventListener(ev, stopPointerIfNeeded);
    }
    const stopTouchIfNeeded = (e) => {
      if (e.touches && e.touches.length >= 2) return;
      if (this.shouldPassThroughForDrawing(root, card, e)) return;
      e.stopPropagation();
    };
    for (const ev of ["touchstart", "touchmove", "touchend", "touchcancel"]) {
      card.addEventListener(ev, stopTouchIfNeeded, { passive: true });
    }

    // Header (no 📌 pin icon)
    const head = doc.createElement("div");
    head.className = "fnsc-head";

    const headLeft = doc.createElement("div");
    headLeft.className = "fnsc-head-left";

    const dragHandle = doc.createElement("span");
    dragHandle.className = "fnsc-drag-handle is-hidden";
    dragHandle.textContent = "⋮⋮";
    dragHandle.setAttribute("title", t("toolbar.cards.move"));
    dragHandle.setAttribute("aria-label", t("toolbar.cards.move"));

    const titleEl = doc.createElement("span");
    titleEl.className = "fnsc-title";

    const glossEl = doc.createElement("span");
    glossEl.className = "fnsc-gloss";

    headLeft.appendChild(dragHandle);
    headLeft.appendChild(titleEl);
    headLeft.appendChild(glossEl);

    const headRight = doc.createElement("div");
    headRight.className = "fnsc-head-right";

    const arrow = doc.createElement("span");
    arrow.className = "fnsc-arrow";
    const arrowGlyph = doc.createElement("span");
    arrowGlyph.textContent = "▲";
    arrow.appendChild(arrowGlyph);
    arrow.setAttribute("role", "button");
    arrow.setAttribute("aria-label", t("toolbar.cards.toggle"));

    headRight.appendChild(arrow);

    head.appendChild(headLeft);
    head.appendChild(headRight);

    // WYSIWYG Formatting Toolbar (shown only while editing)
    const toolbar = doc.createElement("div");
    toolbar.className = "fnsc-toolbar";

    const makeTbBtn = (label, title, extraClass, onAction) => {
      const btn = doc.createElement("button");
      btn.type = "button";
      btn.className = `fnsc-tb-btn${extraClass ? ` ${extraClass}` : ""}`;
      btn.innerHTML = label;
      btn.setAttribute("title", title);
      btn.setAttribute("aria-label", title);

      let lastFired = 0;
      const fireOnce = (e) => {
        e.preventDefault();
        e.stopPropagation();
        const now = Date.now();
        if (now - lastFired < 250) return;
        lastFired = now;
        onAction();
      };

      btn.addEventListener("pointerdown", (e) => {
        e.preventDefault();
        e.stopPropagation();
      });
      btn.addEventListener("mousedown", (e) => {
        e.preventDefault();
        e.stopPropagation();
      });
      btn.addEventListener(
        "touchstart",
        (e) => {
          e.preventDefault();
          e.stopPropagation();
        },
        { passive: false },
      );
      btn.addEventListener("pointerup", fireOnce);
      btn.addEventListener("click", fireOnce);
      return btn;
    };

    const body = doc.createElement("div");
    body.className = "fnsc-body";

    const execOnBody = (cmd) => {
      const sel = (doc.defaultView || window).getSelection();
      if (!sel || !body.contains(sel.anchorNode)) {
        try {
          body.focus({ preventScroll: true });
        } catch {
          body.focus();
        }
      }
      try {
        doc.execCommand(cmd, false, null);
      } catch {
        /* Best effort when the view is detached. */
      }
      syncBodyEmptyAttr(body);
      this.updateCardLayout(root, textarea, card);
      this.ensureEditingCardVisible();
    };

    toolbar.appendChild(
      makeTbBtn("<b>B</b>", t("toolbar.cards.bold"), "", () => execOnBody("bold")),
    );
    toolbar.appendChild(
      makeTbBtn("<i>I</i>", t("toolbar.cards.italic"), "", () => execOnBody("italic")),
    );
    toolbar.appendChild(
      makeTbBtn("H", t("toolbar.cards.mark"), "fnsc-tb-hl", () => {
        toggleHighlightInEditor(body);
        this.updateCardLayout(root, textarea, card);
      }),
    );
    toolbar.appendChild(
      makeTbBtn("•", t("toolbar.cards.bullets"), "", () => execOnBody("insertUnorderedList")),
    );
    toolbar.appendChild(
      makeTbBtn("1.", t("toolbar.cards.numbers"), "", () => execOnBody("insertOrderedList")),
    );

    const spacer = doc.createElement("span");
    spacer.className = "fnsc-tb-spacer";
    toolbar.appendChild(spacer);

    toolbar.appendChild(
      makeTbBtn("🗑", t("toolbar.cards.delete"), "fnsc-tb-del", () => {
        // Defer removal slightly until touch/pointer sequence completes cleanly
        window.setTimeout(() => this.deleteStickyCard(root), 35);
      }),
    );
    toolbar.appendChild(
      makeTbBtn("✓", t("toolbar.cards.done"), "fnsc-tb-done", () => this.finishEditing(true)),
    );

    const resizeHandle = doc.createElement("div");
    resizeHandle.className = "fnsc-resize-handle";
    resizeHandle.setAttribute("title", t("toolbar.cards.resize"));

    card.appendChild(head);
    card.appendChild(toolbar);
    card.appendChild(body);
    card.appendChild(resizeHandle);

    // Keep root visual height synced & card visible above keyboard while typing
    const onEditorInput = () => {
      syncBodyEmptyAttr(body);
      this.updateCardLayout(root, textarea, card);
      this.ensureEditingCardVisible();
    };
    titleEl.addEventListener("input", onEditorInput);
    glossEl.addEventListener("input", onEditorInput);
    body.addEventListener("input", onEditorInput);

    // Keyboard shortcuts inside WYSIWYG editor
    card.addEventListener("keydown", (e) => {
      if (!card.classList.contains("fnsc-editing")) return;
      e.stopPropagation();

      if (e.key === "Enter" && (e.target === titleEl || e.target === glossEl)) {
        e.preventDefault();
        try {
          body.focus({ preventScroll: true });
        } catch {
          body.focus();
        }
        this.ensureEditingCardVisible();
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
        e.preventDefault();
        this.finishEditing(true);
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        this.finishEditing(true);
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === "h") {
        e.preventDefault();
        toggleHighlightInEditor(body);
      }
    });

    // Smart paste in Title or Body: if clipboard has Markdown, auto-format the whole sticky card!
    const handleSmartPaste = (e) => {
      if (!card.classList.contains("fnsc-editing")) return;
      const plain = (e.clipboardData || window.clipboardData)?.getData("text/plain") || "";
      if (!plain) return;

      if (
        shouldApplyCardPaste(
          plain,
          titleEl.textContent,
          glossEl.textContent,
          body.textContent,
          titleEl.contains(e.target),
        )
      ) {
        e.preventDefault();
        e.stopPropagation();
        this.applyMarkdownToEditingCard(root, textarea, card, plain);
        return;
      }

      if (body.contains(e.target)) {
        e.preventDefault();
        try {
          doc.execCommand("insertText", false, plain);
        } catch {
          const sel = (doc.defaultView || window).getSelection();
          if (sel && sel.rangeCount > 0) {
            const range = sel.getRangeAt(0);
            range.deleteContents();
            range.insertNode(doc.createTextNode(plain));
          }
        }
        onEditorInput();
      }
    };
    card.addEventListener("paste", handleSmartPaste);

    // Dedicated fold tap on the ▲ arrow (works in normal, Lasso, and held mode)
    let lastArrowTap = 0;
    const triggerFoldArrow = (e) => {
      if (card.classList.contains("fnsc-editing")) return;
      e.stopPropagation();
      e.stopImmediatePropagation();
      e.preventDefault();
      const now = Date.now();
      if (now - lastArrowTap < 250) return;
      lastArrowTap = now;
      const cardKey = this.getCardKey(root);
      this.setFolded(root, card, cardKey, !this.isFolded(cardKey));
    };
    arrow.addEventListener("pointerdown", (e) => {
      if (card.classList.contains("fnsc-editing")) return;
      e.stopPropagation();
      e.stopImmediatePropagation();
      e.preventDefault();
    });
    arrow.addEventListener(
      "touchstart",
      (e) => {
        if (card.classList.contains("fnsc-editing")) return;
        e.stopPropagation();
        e.stopImmediatePropagation();
        e.preventDefault();
      },
      { passive: false },
    );
    arrow.addEventListener("pointerup", triggerFoldArrow);
    arrow.addEventListener("click", triggerFoldArrow);

    this.bindDragHandle(root, textarea, card, dragHandle);
    this.bindResizeHandle(root, textarea, card, resizeHandle);

    // Ensure 1st tap selects an unselected sticky card even when FineNotes's Text (T) tool is active
    // (FineNotes's fingerHoldsTextBox skips tool === "text" so tapping empty PDF creates a new box).
    let textToolPointerId = null;
    let textToolStartX = 0;
    let textToolStartY = 0;
    card.addEventListener("pointerdown", (e) => {
      if (card.classList.contains("fnsc-editing") || root.classList.contains("is-held")) return;
      if (e.pointerType === "pen") return;
      if (e.pointerType === "mouse" && e.button !== 0) return;
      if (e.target && e.target.closest(".fnsc-arrow, .fnsc-drag-handle, .fnsc-resize-handle"))
        return;
      const leaf = this.findLeafForElement(root);
      const surface = leaf?.view?.surface;
      if (surface?.toolState?.tool === "text") {
        textToolPointerId = e.pointerId;
        textToolStartX = e.clientX;
        textToolStartY = e.clientY;
      }
    });
    card.addEventListener("pointerup", (e) => {
      if (textToolPointerId !== e.pointerId) return;
      textToolPointerId = null;
      if (card.classList.contains("fnsc-editing") || root.classList.contains("is-held")) return;
      if (Math.hypot(e.clientX - textToolStartX, e.clientY - textToolStartY) > 10) return;
      const leaf = this.findLeafForElement(root);
      const surface = leaf?.view?.surface;
      const boxKey = root.getAttribute("data-textbox-key") || "";
      const viewObj = surface?.textBoxInputs?.get?.(boxKey);
      if (surface && viewObj && typeof surface.holdTextBox === "function") {
        e.stopPropagation();
        e.preventDefault();
        try {
          surface.setTool?.("select");
        } catch {
          /* Best effort when the view is detached. */
        }
        try {
          surface.callbacks?.onToolChange?.("select");
        } catch {
          /* Best effort when the view is detached. */
        }
        surface.holdTextBox(viewObj, "text", true);
      }
    });
    card.addEventListener("pointercancel", () => {
      textToolPointerId = null;
    });

    return card;
  }

  bindDragHandle(root, textarea, card, dragHandle) {
    let dragging = false;
    let pointerId = null;
    let startClientX = 0;
    let startClientY = 0;
    let origX = 0;
    let origY = 0;
    let scale = 1;
    let tbObj = null;
    let leaf = null;
    let surface = null;

    dragHandle.addEventListener("pointerdown", (e) => {
      if (e.pointerType === "mouse" && e.button !== 0) return;
      e.stopPropagation();
      e.preventDefault();

      leaf = this.findLeafForElement(root);
      surface = leaf?.view?.surface;
      scale = this.resolvePageScale(root) || 1;
      tbObj = findFineNotesTextbox(surface, root, scale);
      if (!tbObj) return;

      dragging = true;
      pointerId = e.pointerId;
      startClientX = e.clientX;
      startClientY = e.clientY;
      origX = tbObj.x;
      origY = tbObj.y;
      try {
        dragHandle.setPointerCapture(pointerId);
      } catch {
        /* Best effort when the view is detached. */
      }
    });

    dragHandle.addEventListener("pointermove", (e) => {
      if (!dragging || e.pointerId !== pointerId || !tbObj) return;
      e.stopPropagation();
      e.preventDefault();

      const dxUnits = (e.clientX - startClientX) / scale;
      const dyUnits = (e.clientY - startClientY) / scale;

      const { pageId } = parseTextboxKey(root.getAttribute("data-textbox-key") || "");
      const pageBox =
        pageId && typeof surface?.boxForPage === "function" ? surface.boxForPage(pageId) : null;
      const pageWUnits = pageBox?.width || DEFAULT_PAGE_WIDTH;
      const pageHUnits = pageBox?.height || 2000;
      const offsetX = pageBox?.x || 0;
      const offsetY = pageBox?.y || 0;

      const cardWUnits = this.getCardWidthUnits(this.getCardKey(root));
      const maxX = Math.max(0, pageWUnits - cardWUnits - 6);
      const maxY = Math.max(0, pageHUnits - 30);

      const nextX = Math.max(0, Math.min(maxX, origX + dxUnits));
      const nextY = Math.max(0, Math.min(maxY, origY + dyUnits));

      tbObj.x = nextX;
      tbObj.y = nextY;

      this.updatingBoxes.add(root);
      try {
        root.style.left = `${((offsetX + nextX) * scale).toFixed(2)}px`;
        root.style.top = `${((offsetY + nextY) * scale).toFixed(2)}px`;
      } finally {
        this.updatingBoxes.delete(root);
      }
      this.updateCardLayout(root, textarea, card);
    });

    const endDrag = (e) => {
      if (!dragging || e.pointerId !== pointerId) return;
      dragging = false;
      try {
        dragHandle.releasePointerCapture(pointerId);
      } catch {
        /* Best effort when the view is detached. */
      }
      pointerId = null;
      triggerFineNotesPersist(
        leaf,
        surface,
        parseTextboxKey(root.getAttribute("data-textbox-key") || "").pageId,
      );
    };

    dragHandle.addEventListener("pointerup", endDrag);
    dragHandle.addEventListener("pointercancel", endDrag);
  }

  bindResizeHandle(root, textarea, card, resizeHandle) {
    let resizing = false;
    let pointerId = null;
    let startClientX = 0;
    let startWidthUnits = DEFAULT_SETTINGS.cardWidth;
    let scale = 1;

    resizeHandle.addEventListener("pointerdown", (e) => {
      if (e.pointerType === "mouse" && e.button !== 0) return;
      e.stopPropagation();
      e.preventDefault();

      resizing = true;
      pointerId = e.pointerId;
      startClientX = e.clientX;
      scale = this.resolvePageScale(root) || 1;
      startWidthUnits = this.getCardWidthUnits(this.getCardKey(root));
      card.classList.add("fnsc-resizing");
      try {
        resizeHandle.setPointerCapture(pointerId);
      } catch {
        /* Best effort when the view is detached. */
      }
    });

    resizeHandle.addEventListener("pointermove", (e) => {
      if (!resizing || e.pointerId !== pointerId) return;
      e.stopPropagation();
      e.preventDefault();

      const dxUnits = (e.clientX - startClientX) / scale;
      const nextUnits = this.setCardWidthUnits(this.getCardKey(root), startWidthUnits + dxUnits);

      const leaf = this.findLeafForElement(root);
      const surface = leaf?.view?.surface;
      const tbObj = findFineNotesTextbox(surface, root, scale);
      if (tbObj) {
        if (typeof tbObj.w === "number") {
          tbObj.w = nextUnits;
          if ("fit" in tbObj) delete tbObj.fit;
        } else if (typeof tbObj.width === "number") {
          tbObj.width = nextUnits;
        }
      }
      this.updateCardLayout(root, textarea, card);
    });

    const endResize = (e) => {
      if (!resizing || e.pointerId !== pointerId) return;
      resizing = false;
      card.classList.remove("fnsc-resizing");
      try {
        resizeHandle.releasePointerCapture(pointerId);
      } catch {
        /* Best effort when the view is detached. */
      }
      pointerId = null;
      const leaf = this.findLeafForElement(root);
      triggerFineNotesPersist(
        leaf,
        leaf?.view?.surface,
        parseTextboxKey(root.getAttribute("data-textbox-key") || "").pageId,
      );
    };

    resizeHandle.addEventListener("pointerup", endResize);
    resizeHandle.addEventListener("pointercancel", endResize);
  }

  renderCardContent(card, parsed) {
    const doc = card.ownerDocument || document;
    const titleEl = card.querySelector(".fnsc-title");
    const glossEl = card.querySelector(".fnsc-gloss");
    const bodyEl = card.querySelector(".fnsc-body");

    if (titleEl) {
      titleEl.textContent = "";
      appendTextWithBidi(doc, titleEl, parsed.title || "Note");
    }

    if (glossEl) {
      glossEl.textContent = "";
      if (parsed.gloss) {
        glossEl.style.display = "";
        appendTextWithBidi(doc, glossEl, `(${parsed.gloss})`);
      } else {
        glossEl.style.display = "none";
      }
    }

    if (bodyEl) {
      renderBlocksIntoBody(doc, bodyEl, parsed.blocks, true);
    }
  }
}

export {
  parseStickyCard,
  clampCardWidth,
  hasCardMarker,
  blankStickyTextBoxes,
  fitCardToPage,
  findSnapColumnForNewCard,
  computeColumnAlignment,
  computeVerticalReflowShifts,
  shouldApplyCardPaste,
  foldedScreenshotHeight,
  drawStickyCardOnCanvas,
  drawLiveStickyCardOnCanvas,
  computeCardFontPx,
  isNativeGroupDragBox,
  looksLikeRichMarkdown,
};
