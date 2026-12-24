/**
 * A study guide on pages of its own after the last one: formatted text
 * boxes, as many pages as it takes, one undo step for all.
 */

import { t } from "../i18n/translate";
import { AddPage, type Command } from "../model/commands";
import type { InkDocument, TextBoxElement } from "../model/document";
import { nextElementId } from "../recognition/ai-placement";
import { pageToInsertAfter } from "../model/page-commands";
import { guidePieces } from "../recognition/study-guide-prompt";

export interface GuidePages {
  document: InkDocument;
  templateNames: ReadonlySet<string>;
  /** A text box's height as the page paints it. */
  textHeight: (box: TextBoxElement) => number;
  apply: (command: Command) => void;
  /** Make one undo step of what was applied. */
  group: (commands: readonly Command[], label: string) => void;
}

/** Puts `guide` in; the index of its first page, or null when there is nothing to put in. */
export function addStudyGuide(guide: string, to: GuidePages): number | null {
  const doc = to.document;
  const rest = guidePieces(guide);
  if (rest.length === 0) return null;
  const first = doc.pages.length;
  const commands: Command[] = [];
  while (rest.length > 0) {
    const insert = pageToInsertAfter(doc, doc.pages.length - 1, to.templateNames);
    if (!insert) break;
    const { page } = insert;
    const { width, height } = page.geometry;
    const side = width * 0.08;
    const top = height * 0.06;
    const box: TextBoxElement = {
      id: nextElementId(doc, "t"),
      x: side,
      y: top,
      w: width - 2 * side,
      text: "",
      color: "#1a1a1a",
      // 16 px on an A4 page, and as large to the eye on any other.
      fontSize: Math.max(12, Math.round((width * 16) / 794)),
      lineHeight: 1.4,
      markdown: true,
    };
    const opening = commands.length === 0 ? [`# ${t("flashcards.make.guide")}`, ""] : [];
    box.text = takePage(rest, opening, (text) => {
      return to.textHeight({ ...box, text }) <= height - 2 * top;
    });
    page.textBoxes.push(box);
    if (commands.length === 0) page.title = t("flashcards.make.guide");
    const command = new AddPage(insert.index, page);
    to.apply(command);
    commands.push(command);
  }
  if (commands.length === 0) return null;
  to.group(commands, t("flashcards.make.addStep"));
  return first;
}

/** The words of the next page, after `opening`: what `fits`, taken from `rest`. */
export function takePage(
  rest: string[],
  opening: readonly string[],
  fits: (text: string) => boolean,
): string {
  const taken = [...opening];
  const words = (lines: readonly string[]): string => lines.join("\n").replace(/^\n+|\n+$/g, "");
  while (rest.length > 0 && fits(words([...taken, rest[0]]))) taken.push(...rest.splice(0, 1));
  if (taken.length === opening.length && rest.length > 0) {
    // Longer than a page: as many of its lines as fit, at least one.
    const lines = rest[0].split("\n");
    do taken.push(...lines.splice(0, 1));
    while (lines.length > 0 && fits(words([...taken, lines[0]])));
    rest.splice(0, 1, ...(lines.length > 0 ? [lines.join("\n")] : []));
  }
  return words(taken);
}
