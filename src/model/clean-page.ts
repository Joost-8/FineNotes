/**
 * A page as it was before anyone wrote on it, for an export without
 * annotations (#387): the paper and its template, or the PDF page, and
 * nothing added on top. Ink and highlights, text boxes, pictures, sticky
 * notes, tables, graphs, equations, arrows between shapes, comments, links
 * and tasks all go; what only names the page (its title, sections,
 * chapters, regions, bookmark) stays: none of it is drawn, and the page
 * keeps its number and name.
 *
 * Pure: no DOM, no Obsidian.
 */

import type { Page } from "./document";

/** Whether `page` has anything an export without annotations leaves out. */
export function hasAnnotations(page: Page): boolean {
  return (
    page.strokes.length > 0 ||
    page.images.length > 0 ||
    page.textBoxes.length > 0 ||
    (page.tables?.length ?? 0) > 0 ||
    (page.graphs?.length ?? 0) > 0 ||
    (page.equations?.length ?? 0) > 0 ||
    (page.connectors?.length ?? 0) > 0 ||
    (page.comments?.length ?? 0) > 0 ||
    (page.links?.length ?? 0) > 0 ||
    (page.tasks?.length ?? 0) > 0
  );
}

/**
 * The export dialog's annotations switch, as its host offers it: only in a
 * notebook with a PDF page, where a clean copy of the PDF is worth having
 * (on paper alone it would be blank pages). `state` holds the choice for
 * this dialog only; it is not remembered, so the next export starts with
 * the annotations and nobody exports blank pages by forgetting the switch.
 */
export function annotationsSwitch(
  pages: readonly Page[],
  state: { on: boolean },
): { withoutAnnotations?: boolean; setWithoutAnnotations?: (without: boolean) => void } {
  if (!pages.some((page) => page.backdrop.kind === "pdf")) return {};
  return {
    withoutAnnotations: state.on,
    setWithoutAnnotations: (without) => {
      state.on = without;
    },
  };
}

/** `page` without what was added on it; the page itself when nothing was. */
export function withoutAnnotations(page: Page): Page {
  if (!hasAnnotations(page)) return page;
  const {
    tables: _tables,
    graphs: _graphs,
    equations: _equations,
    connectors: _connectors,
    comments: _comments,
    links: _links,
    tasks: _tasks,
    ...rest
  } = page;
  return { ...rest, strokes: [], images: [], textBoxes: [] };
}
