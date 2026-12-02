/**
 * How far below its placed top a look hangs a menu (px).
 *
 * A menu from a bar along the top is placed 6 px under its button. A look
 * whose bar floats clear of the view's edge (Island) moves its menus down
 * with a top margin in styles.css, so the look stays a matter of the
 * stylesheet. A menu that takes all the height the window has must take that
 * margin off it, or its foot reaches the window's edge.
 */

import { winOf } from "./host-window";

export function menuDrop(el: HTMLElement): number {
  return parseFloat(winOf(el).getComputedStyle(el).marginTop) || 0;
}
