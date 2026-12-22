/**
 * Where the eraser's ring stands on the paper (FineNotes#570). PURE.
 *
 * The ring moves with every pen event, and what it leaves must be painted
 * again. Its halo used to reach 1.5 px outside its box, so its lowest row
 * could lie on half a CSS px. In a screenshot from an iPad that row stayed
 * behind at every place the ring had been; most likely the repaint missed the
 * half px (not reproduced). So the element is a box of whole px with room for
 * the halo inside it, moved by a transform on a layer of its own (styles.css,
 * `.goodobsidian-eraser-cursor`).
 */

/** Px between the element's edge and the ring, on every side: more than the halo's 1.5. */
export const ERASER_RING_ROOM = 2;

/** The smallest ring shown, px across. */
const MIN_RING_PX = 4;

export interface EraserRingBox {
  /** The element's top-left corner on the paper, whole px. */
  x: number;
  y: number;
  /** The element's side, whole px: the ring and its room. */
  side: number;
}

/**
 * The box of an eraser `size` page px across, centred on (`x`, `y`) of the
 * paper in page px, at `scale` screen px per page px.
 */
export function eraserRingBox(x: number, y: number, size: number, scale: number): EraserRingBox {
  const side = Math.max(MIN_RING_PX, Math.round(size * scale)) + 2 * ERASER_RING_ROOM;
  return { x: Math.round(x * scale - side / 2), y: Math.round(y * scale - side / 2), side };
}
