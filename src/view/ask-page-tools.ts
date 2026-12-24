/**
 * Runs Ask AI's page tools (`ask-page-calls.ts`) on the open notebook: what
 * is on a page by id, marks and comments on exact words, new pages on any
 * paper and other paper under old ones. The edits go through the host's
 * `apply`, which makes them the AI's: one undo step an answer, and each
 * call a change the chat can take back.
 */

import type { App } from "obsidian";
import { t, tn } from "../i18n/translate";
import type { Command } from "../model/commands";
import type { InkDocument, Page } from "../model/document";
import { CompositeCommand } from "../model/page-commands";
import { designBackdrop, designGeometry } from "../model/paper-design";
import { type PaperEntry, paperBackdrop } from "../model/paper-library";
import type { AskToolOutcome } from "../recognition/ai-client";
import type { AskPageCall } from "../recognition/ask-page-calls";
import { addNewPages, changePapers } from "../recognition/ask-pages";
import { type PaperWish, spanOf } from "../recognition/ask-paper";
import { type PlacedSpot, pointOutCommands } from "../recognition/ask-point";
import {
  type Area,
  type PageLook,
  type SightOf,
  ToldWords,
  areaOfId,
  findSpot,
  listObjects,
  objectsText,
  takenAreas,
} from "../recognition/ask-sight";
import { idsAfter, strokeIdsOf } from "./id-sequence";
import { copyPaperFor } from "./paper-copy";

const failed = (text: string): AskToolOutcome => ({ text, isError: true });

/** Where the copy of one of the user's own papers goes. */
export interface PaperPlace {
  pages: readonly Pick<Page, "backdrop">[];
  notePath: string;
  folder: string | undefined;
}

const ownPapersIn = (wishes: readonly PaperWish[]): PaperWish[] =>
  wishes.filter((wish) => wish.own !== undefined && !wish.given);

function ownPaper(papers: readonly PaperEntry[], wish: PaperWish): PaperEntry | undefined {
  const plain = (name: string): string => name.trim().toLowerCase();
  return papers.find((paper) => plain(paper.name) === plain(wish.own ?? ""));
}

const noSuchPaper = (wish: PaperWish): string =>
  `There is no paper called “${wish.own ?? ""}”. See add_pages and list_papers.`;

/** The first paper of `wishes` that the user does not have, said so; null when all are there. */
export async function ownPaperMissing(
  list: () => Promise<PaperEntry[]>,
  wishes: readonly PaperWish[],
): Promise<string | null> {
  const named = ownPapersIn(wishes);
  if (named.length === 0) return null;
  const papers = await list();
  const missing = named.find((wish) => !ownPaper(papers, wish));
  return missing ? noSuchPaper(missing) : null;
}

/**
 * Find each paper of the user's own that `wishes` name, and give the
 * notebook its copy; resolves to what is wrong, or null.
 */
export async function giveOwnPapers(
  app: App,
  list: () => Promise<PaperEntry[]>,
  wishes: readonly PaperWish[],
  place: PaperPlace,
): Promise<string | null> {
  const named = ownPapersIn(wishes);
  if (named.length === 0) return null;
  const papers = await list();
  // All are looked up before anything is copied.
  const found = named.map((wish) => ownPaper(papers, wish));
  for (const [i, wish] of named.entries()) {
    const entry = found[i];
    if (!entry) return noSuchPaper(wish);
    if (entry.design) {
      wish.given = {
        backdrop: designBackdrop(entry.design),
        geometry: designGeometry(entry.design),
      };
      continue;
    }
    const source = app.vault.getFileByPath(entry.path);
    if (!source) return `The paper “${entry.name}” is gone.`;
    const path = await copyPaperFor(app, source, place.pages, place.notePath, place.folder);
    wish.given = {
      backdrop: paperBackdrop(path, entry.page),
      geometry: { width: entry.width, height: entry.height },
    };
  }
  return null;
}

/** `list_papers`: the papers the user made or added. */
export function papersText(papers: readonly PaperEntry[]): string {
  if (papers.length === 0) return "The user has no papers of their own.";
  return [
    'The user\'s own papers, for "paper":',
    ...papers.map((paper) => `own:${paper.name}`),
  ].join("\n");
}

/** What the view does for these tools. */
export interface AskPageHost {
  readonly app: App;
  document: () => InkDocument | null;
  /** Why nothing can be changed now, or null. */
  refused: () => AskToolOutcome | null;
  /** A single page, or a practice sheet: its pages are fixed. */
  fixed: () => "single" | "practice" | null;
  /** What `page` says and where: the handwriting as read, and the print behind it. */
  look: (page: Page) => Promise<PageLook>;
  /** The layers of `page` not shown. */
  hidden: (page: Page) => ReadonlySet<string>;
  templates: () => ReadonlySet<string>;
  papers: () => Promise<PaperEntry[]>;
  paperPlace: () => PaperPlace;
  /** Makes one of the AI's edits. */
  apply: (command: Command) => void;
  /** Shows page `index`. */
  show: (index: number) => void;
}

export class AskPageTools {
  /** The words of the page lists the AI has read, by the numbers it was given. */
  private readonly told = new ToldWords();

  constructor(private readonly host: AskPageHost) {}

  /** What is on `page` and where. */
  private async sight(page: Page): Promise<{ sight: SightOf; look: PageLook }> {
    const look = await this.host.look(page);
    const listed = listObjects(page, look, this.host.hidden(page));
    return { sight: { page, listed, print: look.print, told: this.told }, look };
  }

  /** Where `spot` (an id, or words that stand there) is on `page`; null when it is not there. */
  async find(page: Page, spot: string): Promise<Area | null> {
    const { sight, look } = await this.sight(page);
    return findSpot(sight, look, spot);
  }

  async run(call: AskPageCall): Promise<AskToolOutcome> {
    const doc = this.host.document();
    if (!doc) return failed("The notebook is not open.");
    if (call.tool === "read_objects") {
      const page = doc.pages[call.page - 1];
      if (!page) return failed("That page is not in the notebook.");
      const { sight } = await this.sight(page);
      this.told.told(page.id, sight.listed);
      return { text: objectsText(call.page, page, sight.listed, sight.print, call.from) };
    }
    const refused = this.host.refused();
    if (refused) return refused;
    switch (call.tool) {
      case "point_out":
        return this.pointOut(doc, call);
      case "add_pages":
        return this.addPages(doc, call);
      case "set_paper":
        return this.setPaper(doc, call);
    }
  }

  private async pointOut(
    doc: InkDocument,
    call: Extract<AskPageCall, { tool: "point_out" }>,
  ): Promise<AskToolOutcome> {
    const page = doc.pages[call.page - 1];
    if (!page) return failed("That page is not in the notebook.");
    const look = await this.host.look(page);
    // The page can have changed while it was read: from here on nothing is awaited.
    const refused = this.host.refused();
    if (refused) return refused;
    if (this.host.document() !== doc || !doc.pages.includes(page)) {
      return failed("The page changed in the meantime: read it again.");
    }
    const listed = listObjects(page, look, this.host.hidden(page));
    const sight: SightOf = { page, listed, print: look.print, told: this.told };
    const { width, height } = page.geometry;
    const placed: PlacedSpot[] = [];
    const wrong: string[] = [];
    call.spots.forEach((spot, i) => {
      const area: Area | string =
        "id" in spot
          ? areaOfId(sight, spot.id)
          : [
              spot.x * width,
              spot.y * height,
              (spot.x + spot.width) * width,
              (spot.y + spot.height) * height,
            ];
      if (typeof area === "string") wrong.push(`Spot ${i + 1}: ${area}`);
      else placed.push({ area, mark: spot.mark, comment: spot.comment });
    });
    if (placed.length === 0) {
      return failed([...wrong, "Nothing was marked. Read the page's objects again."].join("\n"));
    }
    const ids = idsAfter("s", doc, strokeIdsOf(doc));
    const parts = pointOutCommands(
      doc,
      page,
      placed,
      takenAreas(sight),
      () => ids.next(),
      Date.now(),
    );
    this.host.apply(new CompositeCommand(t("view.ask.markLabel"), parts));
    const what = `Marked ${placed.length} spot${placed.length === 1 ? "" : "s"} on page ${call.page}.`;
    return {
      text: [what, ...wrong].join("\n"),
      done: t("view.ask.doneMarked", { page: call.page }),
    };
  }

  private async addPages(
    doc: InkDocument,
    call: Extract<AskPageCall, { tool: "add_pages" }>,
  ): Promise<AskToolOutcome> {
    if (this.host.fixed()) return failed("This note is a single page; it cannot have more.");
    const wrong = await this.givePapers(call.pages);
    if (wrong) return failed(`${wrong} Nothing was added.`);
    const refused = this.host.refused();
    if (refused) return refused;
    const after = Math.min(call.after ?? doc.pages.length, doc.pages.length);
    const added = addNewPages(this.book(doc), call.pages, after);
    if (added.count === 0) return failed(added.error ?? "No page was added.");
    this.host.show(added.first - 1);
    const last = added.first + added.count - 1;
    const lines = [
      `Added ${spanOf(added.first, added.count)} of ${doc.pages.length}.` +
        ` Pages after that moved up by ${added.count}.`,
    ];
    if (added.error) lines.push(`The rest was not added: ${added.error}`);
    return {
      text: lines.join("\n"),
      done:
        added.count === 1
          ? t("view.ask.doneAddPage", { page: added.first })
          : t("view.ask.doneAddPages", { first: added.first, last }),
    };
  }

  private async setPaper(
    doc: InkDocument,
    call: Extract<AskPageCall, { tool: "set_paper" }>,
  ): Promise<AskToolOutcome> {
    if (this.host.fixed() === "practice") return failed("A practice sheet's paper is fixed.");
    const wrong = await this.givePapers([call.wish]);
    if (wrong) return failed(wrong);
    const refused = this.host.refused();
    if (refused) return refused;
    const { done, text } = changePapers(this.book(doc), call.pages, call.wish);
    if (done.length === 0) return failed(text);
    return {
      text,
      done:
        done.length === 1
          ? t("view.ask.donePaper", { page: done[0] })
          : tn("view.ask.donePapers", done.length),
    };
  }

  private book(doc: InkDocument): Parameters<typeof addNewPages>[0] {
    return { doc, templates: this.host.templates(), apply: (command) => this.host.apply(command) };
  }

  private givePapers(wishes: readonly PaperWish[]): Promise<string | null> {
    return giveOwnPapers(this.host.app, this.host.papers, wishes, this.host.paperPlace());
  }
}
