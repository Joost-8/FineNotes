import type GoodObsidianPlugin from "../main";
import type { InkView } from "./ink-view";

export interface ParsedStickyCard {
  title: string;
  gloss: string;
  blocks: { type: string; text?: string; items?: string[] }[];
}

export class StickyCards {
  constructor(host: GoodObsidianPlugin);
  settings: { enabled: boolean };
  start(): void;
  createStickyCardAt(view: InkView, index: number, point: { x: number; y: number }): void;
}

export function parseStickyCard(raw: string): ParsedStickyCard | null;
export function hasCardMarker(raw: string): boolean;
export function clampCardWidth(value: number): number;
export function blankStickyTextBoxes<T extends { text?: string }>(
  boxes: T[] | null | undefined,
): T[];
export function fitCardToPage(
  x: number,
  width: number,
  pageWidth: number,
): { x: number; width: number };
export function findSnapColumnForNewCard(
  existingBoxes: { x: number; w: number }[],
  tapX: number,
  defaultW: number,
  pageWidth: number,
  tolerance?: number,
): { x: number; w: number };
export function computeColumnAlignment<
  T extends { pageId: string; x: number; y: number; w: number; pageWidth: number },
>(entries: T[], tolerance?: number): { entry: T; x: number }[];
export function computeVerticalReflowShifts<
  T extends { pageId: string; x: number; y: number; w: number; h: number },
>(
  card: { pageId: string; x: number; y: number; w: number },
  others: T[],
  deltaH: number,
  newH: number,
  pageHeight: number,
  folded: boolean,
): { other: T; y: number }[];
export function shouldApplyCardPaste(
  text: string,
  title: string,
  gloss: string,
  body: string,
  inTitle: boolean,
): boolean;
export function foldedScreenshotHeight(
  height: number,
  cropY: number,
  padY: number,
  otherBottom: number | undefined,
  cards: { tb: { y: number; w: number }; rect: { width: number; height: number } }[],
): number;
export function drawStickyCardOnCanvas(
  ctx: unknown,
  tb: { x: number; y: number; w: number; h?: number; text: string },
  folded: boolean,
  fontSize?: number,
): boolean;
export function drawLiveStickyCardOnCanvas(
  ctx: unknown,
  tb: { x: number; y: number; w: number },
  card: unknown,
): boolean;
export function computeCardFontPx(opts: {
  cardFontSize: number;
  pageScale?: number | null;
  textarea?: { style?: { fontSize?: string; transform?: string } } | null;
}): number;
export function isNativeGroupDragBox(
  surface: {
    groupDrag?: { lifted?: boolean; selection?: { pageId?: string; textBoxes?: unknown[] } };
  } | null,
  pageId: string,
  box: unknown,
): boolean;
export function looksLikeRichMarkdown(text: string): boolean;
