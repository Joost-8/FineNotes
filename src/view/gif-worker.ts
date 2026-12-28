/**
 * The GIF worker: decompresses the frames of the GIFs playing on a page off
 * the main thread, one at a time as they are asked for, so a large one never
 * holds up the pen. esbuild bundles this file into a string (`worker:`
 * imports, esbuild.config.mjs) and gif-player.ts starts it.
 *
 * No DOM and no Obsidian: only the worker's own `self`.
 */

import { GifPicture, parseGif, staysOpaque } from "../canvas/gif-file";
import { GIF_TAG, type GifReply, type GifRequest } from "./gif-protocol";

interface WorkerScope {
  onmessage: ((event: MessageEvent<{ [GIF_TAG]?: true } & GifRequest>) => void) | null;
  postMessage(message: unknown, transfer: Transferable[]): void;
}

const scope = self as unknown as WorkerScope;
const open = new Map<number, GifPicture>();

function send(id: number, picture: GifPicture, spare?: ArrayBuffer, opaque?: boolean): void {
  const size = picture.rgba.byteLength;
  const rgba = spare?.byteLength === size ? spare : new ArrayBuffer(size);
  new Uint8ClampedArray(rgba).set(picture.rgba);
  const { index, file } = picture;
  const reply: GifReply = { id, index, delay: file.frames[index].delay, rgba };
  if (opaque !== undefined) reply.opaque = opaque;
  scope.postMessage({ [GIF_TAG]: true, ...reply }, [rgba]);
}

scope.onmessage = (event) => {
  const request = event.data;
  if (!request || request[GIF_TAG] !== true) return;
  const { id } = request;
  try {
    if (request.type === "close") {
      open.delete(id);
    } else if (request.type === "open") {
      const bytes = new Uint8Array(request.bytes);
      const file = parseGif(bytes);
      if (!file) throw new Error("not a GIF");
      const picture = new GifPicture(bytes, file);
      picture.seek(0);
      const opaque = picture.isOpaque() && staysOpaque(file);
      if (request.at > 0) picture.seek(request.at);
      open.set(id, picture);
      send(id, picture, undefined, opaque);
    } else {
      const picture = open.get(id);
      if (!picture) return;
      picture.advance();
      send(id, picture, request.spare);
    }
  } catch {
    open.delete(id);
    scope.postMessage({ [GIF_TAG]: true, id, index: 0, delay: 0 }, []);
  }
};
