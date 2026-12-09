/**
 * Where the reader is, for the Contents tab: the page-px height whose
 * entries count as reached. PURE.
 *
 * On a page it is a third of the way down what shows: a heading is marked
 * once it has scrolled up past that line. A board is read the other way
 * round: going to a heading puts it in the middle of the pane (see
 * `boardScrollToCentre`), so the line sits at the middle, and a heading just
 * taken there counts as the one being read, not the one before it.
 */

/** Screen px of slack under a board's middle: a scroll position rounds. */
export const BOARD_READING_SLACK_PX = 2;

export function readingPointY(
  seen: { y: number; h: number },
  board: boolean,
  scale: number,
): number {
  if (!board) return seen.y + seen.h / 3;
  return seen.y + seen.h / 2 + BOARD_READING_SLACK_PX / (scale > 0 ? scale : 1);
}
