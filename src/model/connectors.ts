/**
 * Arrows joining two shapes on a page (`ShapeConnector`, discussion #51):
 * what a page holds of them, how they are read and copied, and the two
 * edits that make and change linked shapes.
 *
 * A connector refers to its shapes by stroke id and draws only while both
 * are on its page (`liveConnectors`). Nothing removes a connector when one
 * of its shapes is erased or deleted: it simply stops being drawn and is
 * not saved, and the undo that brings the shape back brings the arrow back.
 * So no erase, cut or delete command needs to know about connectors, and
 * each stays one undo step. Only a move to another page does: a connector
 * goes along with its two shapes ({@link carryConnectors}).
 *
 * Pure: no DOM, no Obsidian.
 */

import { mintedId } from "./dot-ids";
import type { Command } from "./commands";
import { readDash, readHeads } from "./shape-style";
import {
  type ArrowHeads,
  CONNECTOR_SIDES,
  type ConnectorEnd,
  type ConnectorSide,
  type InkDocument,
  type Page,
  type ShapeConnector,
  type ShapeDash,
  type ShapeKind,
  type Stroke,
  pageById,
} from "./document";
import { t } from "../i18n/translate";

/** The page's connectors whose two shapes are both on it, in order. */
export function liveConnectors(page: Page): ShapeConnector[] {
  const list = page.connectors;
  if (!list || list.length === 0) return [];
  const ids = new Set(page.strokes.map((stroke) => stroke.id));
  return list.filter((c) => ids.has(c.from.stroke) && ids.has(c.to.stroke));
}

/** The live connectors of `page` with an end on stroke `id`. */
export function connectorsOf(page: Page, id: string): ShapeConnector[] {
  return liveConnectors(page).filter((c) => c.from.stroke === id || c.to.stroke === id);
}

/** The next free `cn<N>` id in the notebook. */
export function nextConnectorId(doc: InkDocument): string {
  const minted = mintedId(doc);
  if (minted) return minted;
  let max = 0;
  for (const page of doc.pages) {
    for (const c of page.connectors ?? []) {
      const match = /^cn(\d+)$/.exec(c.id);
      if (match) max = Math.max(max, Number(match[1]));
    }
  }
  return `cn${max + 1}`;
}

function isSide(value: unknown): value is ConnectorSide {
  return (CONNECTOR_SIDES as readonly unknown[]).includes(value);
}

function readEnd(raw: unknown, strokeIds: ReadonlySet<string>): ConnectorEnd | null {
  if (typeof raw !== "object" || raw === null) return null;
  const { stroke, side } = raw as Record<string, unknown>;
  if (typeof stroke !== "string" || !strokeIds.has(stroke) || !isSide(side)) return null;
  return { stroke, side };
}

const HEX = /^#[0-9a-f]{6}$/i;

/**
 * A page's stored connectors, checked: each needs a fresh id, two ends on
 * two different shapes of this page, a side for each, a `#rrggbb` colour
 * and a positive width. Anything else is dropped (a connector without its
 * shapes draws nothing anyway).
 */
export function readConnectors(
  raw: unknown,
  strokeIds: ReadonlySet<string>,
  seen: Set<string>,
): ShapeConnector[] {
  if (!Array.isArray(raw)) return [];
  const out: ShapeConnector[] = [];
  for (const item of raw) {
    if (typeof item !== "object" || item === null) continue;
    const { id, from, to, color, size, width, dash, heads, bends, layer } = item as Record<
      string,
      unknown
    >;
    if (typeof id !== "string" || id === "" || seen.has(id)) continue;
    const a = readEnd(from, strokeIds);
    const b = readEnd(to, strokeIds);
    if (!a || !b || a.stroke === b.stroke) continue;
    if (typeof color !== "string" || !HEX.test(color)) continue;
    if (typeof size !== "number" || !Number.isFinite(size) || size <= 0) continue;
    seen.add(id);
    const style = readConnectorStyle({ width, dash, heads });
    const parsedBends = readConnectorBends(bends);
    // Its board layer (`model/layers`), when it is not on the first.
    const onLayer = typeof layer === "string" && layer ? { layer } : {};
    out.push({
      id,
      from: a,
      to: b,
      color,
      size,
      ...style,
      ...(parsedBends ? { bends: parsedBends } : {}),
      ...onLayer,
    });
  }
  return out;
}

/** A connector's line style as stored: each field only when it is readable. */
function readConnectorStyle(raw: {
  width: unknown;
  dash: unknown;
  heads: unknown;
}): Pick<ShapeConnector, "width" | "dash" | "heads"> {
  const out: Pick<ShapeConnector, "width" | "dash" | "heads"> = {};
  if (typeof raw.width === "number" && Number.isFinite(raw.width) && raw.width > 0) {
    out.width = Math.min(MAX_CONNECTOR_WIDTH, raw.width);
  }
  const dash = readDash(raw.dash);
  if (dash) out.dash = dash;
  // Stored only once set: `{}` is "no heads", which is not the same as absent.
  if (typeof raw.heads === "object" && raw.heads !== null) out.heads = readHeads(raw.heads) ?? {};
  return out;
}

/** Most interior bend coordinates stored on one connector (12 bend points). */
const MAX_CONNECTOR_BEND_COORDS = 24;

function readConnectorBends(raw: unknown): number[] | undefined {
  if (!Array.isArray(raw) || raw.length < 2 || raw.length % 2 !== 0) return undefined;
  if (raw.length > MAX_CONNECTOR_BEND_COORDS) return undefined;
  const out: number[] = [];
  for (const v of raw) {
    if (typeof v !== "number" || !Number.isFinite(v)) return undefined;
    out.push(v);
  }
  return out;
}

/** The widest a connector is drawn, page px. */
export const MAX_CONNECTOR_WIDTH = 40;

/** Whether a connector has a style of its own (the `shape-content` format feature). */
export function isStyledConnector(connector: ShapeConnector): boolean {
  return (
    connector.width !== undefined || connector.dash !== undefined || connector.heads !== undefined
  );
}

/** What a connector's line panel sets; `null` puts a field back to its default. */
export interface ConnectorStyle {
  color?: string;
  width?: number;
  dash?: ShapeDash | null;
  heads?: ArrowHeads | null;
}

/** The heads a connector shows: an open one at its end unless it says otherwise. */
export function connectorHeads(connector: ShapeConnector): ArrowHeads {
  return connector.heads ?? { end: "open" };
}

type StyleKey = "color" | "width" | "dash" | "heads";

/**
 * Restyle one connector (its colour, width, dash or heads) as one undo
 * step; undo puts back exactly the fields it had, absent ones absent.
 * Held by identity, as the other connector commands are.
 */
export class RestyleConnector implements Command {
  readonly label = t("surface.command.changeShapeStyle");
  private previous: Partial<Pick<ShapeConnector, StyleKey>> | null = null;

  constructor(
    readonly pageId: string,
    private readonly connector: ShapeConnector,
    private readonly style: ConnectorStyle,
  ) {}

  apply(doc: InkDocument): void {
    this.previous = null;
    const page = pageById(doc, this.pageId);
    if (!page || !(page.connectors ?? []).includes(this.connector)) return;
    const c = this.connector;
    const before: Partial<Pick<ShapeConnector, StyleKey>> = {};
    for (const key of ["color", "width", "dash", "heads"] as const) {
      if (c[key] !== undefined) Object.assign(before, { [key]: structuredClone(c[key]) });
    }
    this.previous = before;
    const { color, width, dash, heads } = this.style;
    if (color !== undefined && HEX.test(color)) c.color = color.toLowerCase();
    if (width !== undefined && Number.isFinite(width) && width > 0) {
      c.width = Math.min(MAX_CONNECTOR_WIDTH, width);
    }
    if (dash !== undefined) {
      if (dash === null) delete c.dash;
      else c.dash = dash;
    }
    if (heads !== undefined) c.heads = heads === null ? {} : { ...heads };
  }

  invert(doc: InkDocument): void {
    const before = this.previous;
    if (!before || !pageById(doc, this.pageId)) return;
    const c = this.connector;
    delete c.width;
    delete c.dash;
    delete c.heads;
    Object.assign(c, structuredClone(before));
    this.previous = null;
  }
}

/**
 * Update a connector's manual interior bend points as one undo step; undo
 * puts back the exact previous bends (deleting the field when absent).
 */
export class RerouteConnector implements Command {
  readonly label = t("surface.command.editShape");
  private previous: number[] | undefined = undefined;
  private applied = false;

  constructor(
    readonly pageId: string,
    private readonly connector: ShapeConnector,
    private readonly bends: number[] | undefined,
  ) {}

  apply(doc: InkDocument): void {
    this.applied = false;
    const page = pageById(doc, this.pageId);
    if (!page || !(page.connectors ?? []).includes(this.connector)) return;
    this.previous = this.connector.bends ? this.connector.bends.slice() : undefined;
    if (this.bends && this.bends.length >= 2) this.connector.bends = this.bends.slice();
    else delete this.connector.bends;
    this.applied = true;
  }

  invert(doc: InkDocument): void {
    if (!this.applied || !pageById(doc, this.pageId)) return;
    if (this.previous) this.connector.bends = this.previous.slice();
    else delete this.connector.bends;
    this.previous = undefined;
    this.applied = false;
  }
}

/** Take one connector off its page as one undo step; undo puts it back where it stood. */
export class RemoveConnector implements Command {
  readonly label = t("common.delete");
  private index = -1;

  constructor(
    readonly pageId: string,
    private readonly connector: ShapeConnector,
  ) {}

  apply(doc: InkDocument): void {
    this.index = -1;
    const page = pageById(doc, this.pageId);
    const list = page?.connectors;
    if (!page || !list) return;
    const at = list.indexOf(this.connector);
    if (at < 0) return;
    list.splice(at, 1);
    this.index = at;
    if (list.length === 0) delete page.connectors;
  }

  invert(doc: InkDocument): void {
    const page = pageById(doc, this.pageId);
    if (!page || this.index < 0) return;
    const list = (page.connectors ??= []);
    list.splice(Math.min(this.index, list.length), 0, this.connector);
    this.index = -1;
  }
}

/**
 * A copied page's connectors, following its strokes' new ids (`strokeIds`,
 * old to new) and renumbered from `nextId`; those whose shapes did not come
 * along are left behind.
 */
export function remapConnectors(
  list: readonly ShapeConnector[] | undefined,
  strokeIds: ReadonlyMap<string, string>,
  nextId: () => string,
): ShapeConnector[] {
  const out: ShapeConnector[] = [];
  for (const c of list ?? []) {
    const from = strokeIds.get(c.from.stroke);
    const to = strokeIds.get(c.to.stroke);
    if (!from || !to) continue;
    out.push({
      ...c,
      id: nextId(),
      from: { ...c.from, stroke: from },
      to: { ...c.to, stroke: to },
      ...(c.bends ? { bends: c.bends.slice() } : {}),
    });
  }
  return out;
}

/**
 * Shapes went from page `from` to page `to`, shifted by (dx, dy): the
 * connectors whose two shapes both went (`strokeIds`, old id to new) go too.
 * One with a single shape gone stays behind, not drawn and not saved, and an
 * undo that brings the shape back has it whole again.
 *
 * The connectors stay the same objects, so later steps that hold one still
 * find it, and the lists are replaced, never edited. Returns what takes it
 * all back, or `null` when none went.
 */
export function carryConnectors(
  from: Page,
  to: Page,
  strokeIds: ReadonlyMap<string, string>,
  dx: number,
  dy: number,
): (() => void) | null {
  const list = from.connectors ?? [];
  const going = list.filter((c) => strokeIds.has(c.from.stroke) && strokeIds.has(c.to.stroke));
  if (going.length === 0) return null;
  const there = to.connectors;
  const before = going.map((c) => ({ from: c.from, to: c.to, bends: c.bends }));
  for (const c of going) {
    c.from = { ...c.from, stroke: strokeIds.get(c.from.stroke) ?? c.from.stroke };
    c.to = { ...c.to, stroke: strokeIds.get(c.to.stroke) ?? c.to.stroke };
    if (c.bends) c.bends = c.bends.map((v, i) => v + (i % 2 === 0 ? dx : dy));
  }
  from.connectors = list.filter((c) => !going.includes(c));
  to.connectors = [...(there ?? []), ...going];
  return () => {
    going.forEach((c, i) => {
      c.from = before[i].from;
      c.to = before[i].to;
      if (before[i].bends) c.bends = before[i].bends;
    });
    from.connectors = list;
    if (there) to.connectors = there;
    else delete to.connectors;
  };
}

/**
 * Add a linked copy: the copy of a shape, on top of the page's ink, and the
 * connector that joins the original to it, as one undo step. Both are held
 * by identity; undo takes out exactly these, and leaves a page that had no
 * connectors without the key.
 */
export class AddLinkedCopy implements Command {
  readonly label = t("surface.command.addLinkedShape");
  private hadList = false;

  constructor(
    readonly pageId: string,
    private readonly copy: Stroke,
    private readonly connector: ShapeConnector,
  ) {}

  apply(doc: InkDocument): void {
    const page = pageById(doc, this.pageId);
    if (!page) return;
    page.strokes.push(this.copy);
    this.hadList = page.connectors !== undefined;
    (page.connectors ??= []).push(this.connector);
  }

  invert(doc: InkDocument): void {
    const page = pageById(doc, this.pageId);
    if (!page) return;
    const at = page.strokes.lastIndexOf(this.copy);
    if (at >= 0) page.strokes.splice(at, 1);
    const list = page.connectors;
    if (!list) return;
    const c = list.lastIndexOf(this.connector);
    if (c >= 0) list.splice(c, 1);
    if (list.length === 0 && !this.hadList) delete page.connectors;
  }
}

/**
 * Join two shapes already on the page with a connector (a side dot's arrow
 * dropped on another shape), as one undo step. Held by identity; undo
 * leaves a page that had no connectors without the key.
 */
export class AddConnector implements Command {
  readonly label = t("surface.command.joinShapes");
  private hadList = false;

  constructor(
    readonly pageId: string,
    private readonly connector: ShapeConnector,
  ) {}

  apply(doc: InkDocument): void {
    const page = pageById(doc, this.pageId);
    if (!page) return;
    this.hadList = page.connectors !== undefined;
    (page.connectors ??= []).push(this.connector);
  }

  invert(doc: InkDocument): void {
    const list = pageById(doc, this.pageId)?.connectors;
    const page = pageById(doc, this.pageId);
    if (!page || !list) return;
    const c = list.lastIndexOf(this.connector);
    if (c >= 0) list.splice(c, 1);
    if (list.length === 0 && !this.hadList) delete page.connectors;
  }
}

/**
 * Turn a shape into another kind in place (the bar beside a new linked
 * shape: rectangle, circle, triangle, diamond, rounded rectangle): new
 * points, a fresh array, and the new kind; its id, style and connectors
 * stay. Undo puts back the very array and kind it had.
 */
export class RetypeShape implements Command {
  readonly label = t("surface.command.changeShape");
  private previous: { pts: number[]; shape?: ShapeKind } | null = null;

  constructor(
    readonly pageId: string,
    private readonly stroke: Stroke,
    private readonly pts: number[],
    private readonly shape: ShapeKind,
  ) {}

  apply(doc: InkDocument): void {
    this.previous = null;
    const page = pageById(doc, this.pageId);
    if (!page?.strokes.includes(this.stroke)) return;
    this.previous = { pts: this.stroke.pts, shape: this.stroke.shape };
    this.stroke.pts = this.pts;
    this.stroke.shape = this.shape;
  }

  invert(): void {
    const previous = this.previous;
    if (!previous) return;
    this.stroke.pts = previous.pts;
    if (previous.shape === undefined) delete this.stroke.shape;
    else this.stroke.shape = previous.shape;
    this.previous = null;
  }
}
