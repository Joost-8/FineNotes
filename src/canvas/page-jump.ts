/**
 * Pure jump planner for navigating to a page (from the sidebar, outline,
 * search results, or page tabs).
 *
 * Gliding across dozens or hundreds of intermediate pages forces whole-canvas
 * repaints on every frame, thrashes the tile cache, and floods the PDF worker
 * with throwaway pages the user never meant to read. Nearby jumps (up to
 * {@link DISTANT_JUMP_PAGES} pages away) glide smoothly; distant jumps
 * teleport straight to the destination so only that page is painted and
 * rasterised, with a brief GPU-only directional arrival cue.
 *
 * PURE: no DOM, no Obsidian.
 */

/** Maximum page distance that uses a scroll glide; further jumps teleport. */
export const DISTANT_JUMP_PAGES = 2;

/** Duration of a nearby animated page glide, ms. */
export const NEAR_JUMP_MS = 220;

/** Distance of the GPU-only arrival nudge after a distant jump, CSS px. */
export const DISTANT_ARRIVAL_PX = 24;

/** Duration of the GPU-only arrival nudge after a distant jump, ms. */
export const DISTANT_ARRIVAL_MS = 130;

export type PageJumpPlan =
  | { kind: "instant"; direction: 0 }
  | { kind: "glide"; durationMs: number; direction: -1 | 1 }
  | { kind: "jump"; direction: -1 | 1 };

/**
 * Decide how to move from `fromPage` to `toPage`.
 *
 * - Unanimated or same-page moves are `"instant"`.
 * - Moves of 1–2 pages glide smoothly over {@link NEAR_JUMP_MS}.
 * - Moves past {@link DISTANT_JUMP_PAGES} teleport directly (`"jump"`) with
 *   `direction` (`1` forward, `-1` backward) for a GPU-only arrival cue.
 */
export function planPageJump(fromPage: number, toPage: number, animate: boolean): PageJumpPlan {
  const delta = toPage - fromPage;
  if (!animate || delta === 0) return { kind: "instant", direction: 0 };
  const direction: -1 | 1 = delta > 0 ? 1 : -1;
  if (Math.abs(delta) <= DISTANT_JUMP_PAGES) {
    return { kind: "glide", durationMs: NEAR_JUMP_MS, direction };
  }
  return { kind: "jump", direction };
}
