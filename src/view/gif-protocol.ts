/** What the GIF worker and the page say to each other (`gif-worker.ts`, `gif-player.ts`). */

/** Marks our messages. */
export const GIF_TAG = "finenotes-gif";

export type GifRequest =
  /** Read a GIF and send its frame `at`. */
  | { type: "open"; id: number; bytes: ArrayBuffer; at: number }
  /** Send the frame after the last one sent. `spare` is a buffer to fill, handed back. */
  | { type: "next"; id: number; spare?: ArrayBuffer }
  | { type: "close"; id: number };

/** A frame of the picture `id`, RGBA; without `rgba` it could not be read. */
export interface GifReply {
  id: number;
  index: number;
  delay: number;
  rgba?: ArrayBuffer;
  /** With the first frame opened: no frame has a see-through px. */
  opaque?: boolean;
}
