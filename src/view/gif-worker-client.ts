/**
 * The page's end of the GIF worker (`gif-worker.ts`). Imported only when a
 * GIF is about to play (`gif-layer.ts`), so nothing else brings it along.
 */

import workerSource from "worker:./gif-worker";
import { GIF_TAG, type GifReply, type GifRequest } from "./gif-protocol";

/** The worker of one notebook view, started with its first GIF. */
export class GifWorker {
  private readonly worker: Worker;
  private readonly url: string;
  private readonly players = new Map<number, (reply: GifReply) => void>();
  private nextId = 1;

  constructor(onFailed: () => void) {
    this.url = URL.createObjectURL(new Blob([workerSource], { type: "text/javascript" }));
    this.worker = new Worker(this.url);
    this.worker.onmessage = (event: MessageEvent<{ [GIF_TAG]?: true } & GifReply>) => {
      const reply = event.data;
      if (reply && reply[GIF_TAG] === true) this.players.get(reply.id)?.(reply);
    };
    this.worker.onerror = () => onFailed();
  }

  add(onReply: (reply: GifReply) => void): number {
    const id = this.nextId++;
    this.players.set(id, onReply);
    return id;
  }

  remove(id: number): void {
    if (this.players.delete(id)) this.post({ type: "close", id });
  }

  post(request: GifRequest, transfer: Transferable[] = []): void {
    this.worker.postMessage({ [GIF_TAG]: true, ...request }, transfer);
  }

  dispose(): void {
    this.players.clear();
    this.worker.terminate();
    URL.revokeObjectURL(this.url);
  }
}
