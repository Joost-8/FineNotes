/**
 * Making an arrangement so (`page-arrange.ts`): each page's sheet size, its
 * frame (and with it a PDF page's scale), the margin paper, and what is
 * written on the page, as **one** undo step for every page.
 *
 * What is written moves with what it was written against:
 *
 * - on the slide (an element's centre inside the old frame): scaled by the
 *   frame's scale about the frame's old corner, then moved with the frame,
 *   by the lasso's own `ScaleElements` and `TranslateElements`, so strokes and
 *   text keep their look at the new size;
 * - in the margin: not scaled, and kept against the edge of the frame it lies
 *   beyond: left of the frame it stays at the sheet's left edge, right of it
 *   it follows the frame's right edge, above it stays, below it follows the
 *   frame's foot; beside or above the frame's own span it moves with the
 *   frame along that axis. Notes in the margin are never cut off
 *   ({@link arrangeFloor}).
 *
 * Comments, section marks and regions are placed the same way by their point.
 *
 * Inverses restore the values they replaced, resolved by identity.
 *
 * PURE: no DOM.
 */

import type { Command } from "./commands";
import type { Backdrop, InkDocument, Page, PageGeometry } from "./document";
import { pdfFrameOf } from "./document";
import {
  type ArrangedPage,
  type Box,
  type PageArrangement,
  arrangePage,
  bandsOf,
  marginShift,
  onSlide,
} from "./page-arrange";
import {
  KINDS,
  type Kind,
  type MarginPaperChoice,
  listOf,
  marginPaperOf,
  marginSpacingOf,
  spanOf,
  withoutFrame,
} from "./page-margin";
import { ScaleElements, TranslateElements } from "./selection-commands";
import { t } from "../i18n/translate";

/** A page, the arrangement it is given and the margin paper. */
export interface ArrangeTarget {
  page: Page;
  arrangement: PageArrangement;
  paper: MarginPaperChoice;
}

type Lists = Partial<Record<Kind, unknown[]>>;

interface Moved {
  dx: number;
  dy: number;
  lists: Lists;
}

const same = (a: Box, b: Box): boolean =>
  a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;

interface Done {
  page: Page;
  geometry: PageGeometry;
  backdrop: Backdrop;
  subs: Command[];
  comments: Array<[number, number]>;
  sections: Array<[number, number]>;
  regions: Array<[number, number, number, number]>;
}

/** What arranging `page` would do: its frame now, the plan and the paper it ends with; null where nothing would change. */
export function arrangeStep(
  page: Page,
  arrangement: PageArrangement,
  paper: MarginPaperChoice,
): { old: Box; plan: ArrangedPage; paper: MarginPaperChoice } | null {
  const old = pdfFrameOf(page.backdrop, page.geometry);
  const plan = arrangePage(page, arrangement);
  const fills =
    plan.frame.x === 0 &&
    plan.frame.y === 0 &&
    plan.frame.width === plan.geometry.width &&
    plan.frame.height === plan.geometry.height;
  const nextPaper: MarginPaperChoice = fills ? "plain" : paper;
  if (
    plan.geometry.width === page.geometry.width &&
    plan.geometry.height === page.geometry.height &&
    same(plan.frame, old) &&
    nextPaper === marginPaperOf(page) &&
    (page.backdrop.frame !== undefined) === !fills
  )
    return null;
  return { old, plan, paper: nextPaper };
}

/**
 * What `page` holds off its slide (a note in the margin): a copy to draw in
 * the editor's preview, null where there is none. Arranged with
 * {@link placeMarginInk}.
 */
export function marginInkOf(page: Page): Page | null {
  const old = pdfFrameOf(page.backdrop, page.geometry);
  const copy = structuredClone(page);
  let any = false;
  for (const kind of KINDS) {
    const list = listOf(copy, kind) as unknown[];
    const kept = list.filter((element) => {
      const span = spanOf(kind, element);
      if (!span) return false;
      return !onSlide(bandsOf(old, [(span.minX + span.maxX) / 2, (span.minY + span.maxY) / 2]));
    });
    if (kept.length > 0) any = true;
    (copy as unknown as Record<string, unknown>)[kind] = kept;
  }
  copy.comments = [];
  copy.sections = [];
  copy.regions = [];
  return any ? copy : null;
}

/**
 * The margin ink `marginInk` ({@link marginInkOf}) as `arrangement` places it:
 * the page the editor draws over its sheet, the very placement Done makes.
 */
export function placeMarginInk(marginInk: Page, arrangement: PageArrangement): Page {
  const copy = structuredClone(marginInk);
  new ArrangePages([{ page: copy, arrangement, paper: "plain" }]).apply({
    pages: [copy],
  } as unknown as InkDocument);
  return { ...copy, backdrop: { kind: "blank" } };
}

/** Give each page the arrangement asked for: one step, one undo takes every page back. */
export class ArrangePages implements Command {
  readonly label = t("surface.command.margin");
  /** A resized page re-fits the view: stay on the page being read. */
  readonly keepsReading = true;
  private done: Done[] = [];

  constructor(private readonly targets: ReadonlyArray<ArrangeTarget>) {}

  /** The page's id when the step changes one page, so undo shows it. */
  get pageId(): string | undefined {
    return this.targets.length === 1 ? this.targets[0].page.id : undefined;
  }

  /** Whether the last apply changed anything: nothing to keep as a step if not. */
  get changedAny(): boolean {
    return this.done.length > 0;
  }

  apply(doc: InkDocument): void {
    this.done = [];
    for (const { page, arrangement, paper } of this.targets) {
      // By identity, like the other page commands: ids can repeat within a file.
      if (!doc.pages.includes(page)) continue;
      const step = arrangeStep(page, arrangement, paper);
      if (!step) continue;
      this.done.push(this.arrange(doc, page, step.old, step.plan, step.paper));
    }
  }

  private arrange(
    doc: InkDocument,
    page: Page,
    old: Box,
    plan: ArrangedPage,
    paper: MarginPaperChoice,
  ): Done {
    const next = plan.frame;
    const record: Done = {
      page,
      geometry: page.geometry,
      backdrop: page.backdrop,
      subs: [],
      comments: (page.comments ?? []).map((c): [number, number] => [c.x, c.y]),
      sections: (page.sections ?? []).map((s): [number, number] => [s.x, s.y]),
      regions: (page.regions ?? []).map((r): [number, number, number, number] => [
        r.x,
        r.y,
        r.w,
        r.h,
      ]),
    };

    // Every element, by where it lies against the old frame, before anything moves.
    const buckets = new Map<string, Moved>();
    let slide: Lists | null = null;
    for (const kind of KINDS) {
      for (const element of listOf(page, kind)) {
        const span = spanOf(kind, element);
        if (!span) continue;
        const bands = bandsOf(old, [(span.minX + span.maxX) / 2, (span.minY + span.maxY) / 2]);
        if (onSlide(bands)) {
          slide ??= {};
          (slide[kind] ??= []).push(element);
          continue;
        }
        const { dx, dy } = marginShift(bands, span, old, next, plan.geometry);
        if (dx === 0 && dy === 0) continue;
        const key = `${dx}|${dy}`;
        let bucket = buckets.get(key);
        if (!bucket) buckets.set(key, (bucket = { dx, dy, lists: {} }));
        (bucket.lists[kind] ??= []).push(element);
      }
    }
    const run = (command: Command): void => {
      command.apply(doc);
      record.subs.push(command);
    };
    const asElements = (lists: Lists): ConstructorParameters<typeof TranslateElements>[1] =>
      ({
        strokes: lists.strokes ?? [],
        images: lists.images ?? [],
        textBoxes: lists.textBoxes ?? [],
        tables: lists.tables ?? [],
        graphs: lists.graphs ?? [],
        equations: lists.equations ?? [],
      }) as ConstructorParameters<typeof TranslateElements>[1];
    if (slide) {
      if (plan.scale !== 1)
        run(new ScaleElements(page.id, asElements(slide), old.x, old.y, plan.scale));
      if (next.x !== old.x || next.y !== old.y) {
        run(new TranslateElements(page.id, asElements(slide), next.x - old.x, next.y - old.y));
      }
    }
    for (const bucket of buckets.values()) {
      run(new TranslateElements(page.id, asElements(bucket.lists), bucket.dx, bucket.dy));
    }

    // Points: comments, section marks and regions.
    const place = (x: number, y: number): [number, number, boolean] => {
      const bands = bandsOf(old, [x, y]);
      if (onSlide(bands)) {
        return [next.x + (x - old.x) * plan.scale, next.y + (y - old.y) * plan.scale, true];
      }
      const { dx, dy } = marginShift(
        bands,
        { minX: x, maxX: x, minY: y, maxY: y },
        old,
        next,
        plan.geometry,
      );
      return [x + dx, y + dy, false];
    };
    for (const comment of page.comments ?? []) {
      [comment.x, comment.y] = place(comment.x, comment.y);
    }
    for (const section of page.sections ?? []) {
      [section.x, section.y] = place(section.x, section.y);
    }
    for (const region of page.regions ?? []) {
      const [x, y, onFrame] = place(region.x + region.w / 2, region.y + region.h / 2);
      if (onFrame) {
        region.w *= plan.scale;
        region.h *= plan.scale;
      }
      region.x = x - region.w / 2;
      region.y = y - region.h / 2;
    }

    // The page itself.
    const pitch = marginSpacingOf(page);
    const scaled = page.backdrop.kind === "pdf" && (plan.scale !== 1 || sheetOf(page.backdrop));
    if (
      paper === "plain" &&
      next.x === 0 &&
      next.y === 0 &&
      same(next, { x: 0, y: 0, ...plan.geometry })
    ) {
      page.backdrop = withoutFrame(page.backdrop);
    } else {
      const { marginPaper: _paper, marginSpacing: _spacing, ...rest } = page.backdrop;
      const { sheet: _sheet, ...plain } = rest;
      page.backdrop = {
        ...plain,
        frame: { ...next },
        ...(scaled ? { sheet: true as const } : {}),
        ...(paper !== "plain" ? { marginPaper: paper } : {}),
        ...(paper !== "plain" && pitch !== undefined ? { marginSpacing: pitch } : {}),
      };
    }
    page.geometry = plan.geometry;
    return record;
  }

  invert(doc: InkDocument): void {
    for (let i = this.done.length - 1; i >= 0; i--) {
      const record = this.done[i];
      const { page } = record;
      if (!doc.pages.includes(page)) continue;
      for (let j = record.subs.length - 1; j >= 0; j--) record.subs[j].invert(doc);
      (page.comments ?? []).forEach((comment, at) => {
        [comment.x, comment.y] = record.comments[at] ?? [comment.x, comment.y];
      });
      (page.sections ?? []).forEach((section, at) => {
        [section.x, section.y] = record.sections[at] ?? [section.x, section.y];
      });
      (page.regions ?? []).forEach((region, at) => {
        [region.x, region.y, region.w, region.h] = record.regions[at] ?? [
          region.x,
          region.y,
          region.w,
          region.h,
        ];
      });
      page.geometry = record.geometry;
      page.backdrop = record.backdrop;
    }
    this.done = [];
  }
}

function sheetOf(backdrop: Backdrop): boolean {
  return (backdrop as { sheet?: true }).sheet === true;
}
