/**
 * Callouts on a text note's page: their icon, which their first line draws
 * itself (nothing that cannot be edited sits in the text), and the menu a tap
 * on it opens, as a code block's head has one for its language.
 */

import { Menu, getIcon } from "obsidian";
import { svgUrl } from "../canvas/math-svg";
import {
  CALLOUT_ICONS,
  CALLOUT_LOOKS,
  calloutLines,
  type CalloutLook,
} from "../model/note-callout";
import type { NoteBlock } from "../model/text-note";

const icons = new Map<CalloutLook, string>();

/** A look's icon as a CSS mask. */
function iconMask(look: CalloutLook): string {
  const kept = icons.get(look);
  if (kept) return kept;
  const svg = getIcon(CALLOUT_ICONS[look]);
  if (!svg) return "none";
  svg.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  const url = svgUrl(svg.outerHTML.replace(/currentColor/g, "#000"));
  icons.set(look, url);
  return url;
}

/** Mark the lines that are callouts, with their look and the name a callout without a title shows. */
export function markCallouts(
  blocks: readonly NoteBlock[],
  lineOf: (id: string) => HTMLElement | undefined,
  name: (look: CalloutLook) => string,
): void {
  calloutLines(blocks).forEach((at, i) => {
    const el = lineOf(blocks[i].id);
    if (!el) return;
    if (!at) {
      if (el.dataset.callout === undefined) return;
      delete el.dataset.callout;
      delete el.dataset.calloutName;
      el.removeClasses(["is-callout-start", "is-callout-end"]);
      return;
    }
    el.toggleClass("is-callout-start", at.start);
    el.toggleClass("is-callout-end", at.end);
    if (at.start) {
      if (el.dataset.callout !== at.look) {
        el.setCssProps({ "--fn-callout-icon": iconMask(at.look) });
      }
      el.dataset.calloutName = name(at.look);
    } else delete el.dataset.calloutName;
    el.dataset.callout = at.look;
  });
}

/** Choose a callout's look, its own ticked. */
export function calloutMenu(
  event: MouseEvent,
  now: CalloutLook,
  name: (look: CalloutLook) => string,
  pick: (look: CalloutLook) => void,
): void {
  const menu = new Menu();
  for (const look of CALLOUT_LOOKS) {
    menu.addItem((item) =>
      item
        .setTitle(name(look))
        .setIcon(CALLOUT_ICONS[look])
        .setChecked(look === now)
        .onClick(() => pick(look)),
    );
  }
  menu.showAtMouseEvent(event);
}
