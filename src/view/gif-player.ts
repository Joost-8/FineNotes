/**
 * One GIF being played: its frames come one ahead of time from the GIF
 * worker (`gif-worker.ts`) and are put on a canvas of the picture's own size
 * when the page asks for the next. Placing it is `gif-layer.ts`'s work.
 */

import workerSource from "worker:./gif-worker";
import type { GifFile } from "../canvas/gif-file";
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

export class GifPlayer {
  /** The frame shown, at the picture's own size. Empty until {@link ready}. */
  readonly canvas = createEl("canvas");
  ready = false;
  /** No frame lets the page show through. */
  opaque = false;
  /** The frame shown. */
  index = 0;
  /** Its Pause button was pressed. */
  paused = false;
  /** It has played as often as the file says, and rests on its last frame. */
  ended = false;
  /** When the next frame is due, ms (`performance.now()`). */
  due = 0;
  private next: GifReply | null = null;
  private rounds = 0;
  private readonly id: number;
  private readonly ctx: CanvasRenderingContext2D | null;

  /** `onFrame` is called for each frame that arrives; `onFailed` if one could not be read. */
  constructor(
    private readonly worker: GifWorker,
    readonly file: GifFile,
    bytes: ArrayBuffer,
    at: number,
    private readonly onFrame: (first: boolean) => void,
    private readonly onFailed: () => void,
  ) {
    this.canvas.width = file.width;
    this.canvas.height = file.height;
    this.ctx = this.canvas.getContext("2d");
    this.id = worker.add((reply) => this.arrived(reply));
    worker.post({ type: "open", id: this.id, bytes, at }, [bytes]);
  }

  /** Whether the next frame is here and may be shown once it is due. */
  get waiting(): boolean {
    return this.next !== null && !this.paused && !this.ended;
  }

  private arrived(reply: GifReply): void {
    if (!reply.rgba) {
      this.onFailed();
      return;
    }
    this.next = reply;
    const first = !this.ready;
    if (first) {
      this.opaque = reply.opaque === true;
      this.ready = true;
      this.show(performance.now());
    }
    this.onFrame(first);
  }

  /** Put the next frame on the canvas and ask for the one after it. False when there is none. */
  show(now: number): boolean {
    const frame = this.next;
    if (!frame?.rgba || !this.ctx) return false;
    // Back at the start: a round is over.
    if (frame.index === 0 && this.index > 0 && ++this.rounds >= this.file.plays) {
      this.ended = true;
      return false;
    }
    this.next = null;
    const { width, height } = this.file;
    this.ctx.putImageData(new ImageData(new Uint8ClampedArray(frame.rgba), width, height), 0, 0);
    this.index = frame.index;
    this.due = now + frame.delay;
    this.worker.post({ type: "next", id: this.id, spare: frame.rgba }, [frame.rgba]);
    return true;
  }

  /** Play on, from the start when it had ended. */
  resume(): void {
    this.paused = false;
    if (this.ended) this.rounds = this.index = 0;
    this.ended = false;
    this.due = performance.now();
  }

  dispose(): void {
    this.worker.remove(this.id);
    this.next = null;
    // WebKit frees a canvas's memory only once it has no size.
    this.canvas.width = this.canvas.height = 0;
  }
}
