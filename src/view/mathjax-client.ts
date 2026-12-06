/**
 * Sets formulas with MathJax in a Web Worker, from the file the user chose
 * to download (`canvas/mathjax-asset.ts`: offered when an equation is
 * typed, and in Settings › Models). Nothing is downloaded from here. While
 * the file is not on this device every formula is declined and the
 * built-in layout draws it; once it is (a download, or vault sync), the
 * next formula starts the worker.
 */

import type { AssetStore } from "../downloads/model-store";
import type { MathLayout } from "../canvas/math-layout";
import { MATHJAX_TAG, type MathJaxReply } from "../canvas/mathjax-protocol";

/** A formula MathJax has not answered by then is left to the built-in layout. */
const TIMEOUT_MS = 10_000;

interface Pending {
  resolve: (layout: MathLayout | null) => void;
  timer: number;
}

export class MathJaxClient {
  private worker: Promise<Worker | null> | null = null;
  private url = "";
  private readonly pending = new Map<number, Pending>();
  private nextId = 1;

  constructor(private readonly store: AssetStore) {}

  /** `tex` set at `size`, or `null` where the built-in layout should set it. */
  async typeset(tex: string, size: number): Promise<MathLayout | null> {
    // Not there yet is asked again later (the file may arrive); a running worker is kept.
    this.worker ??= this.start().then((started) => {
      if (!started) this.worker = null;
      return started;
    });
    const worker = await this.worker;
    if (!worker) return null;
    const id = this.nextId++;
    return new Promise((resolve) => {
      const timer = window.setTimeout(() => this.answer(id, null), TIMEOUT_MS);
      this.pending.set(id, { resolve, timer });
      worker.postMessage({ [MATHJAX_TAG]: true, id, tex, size });
    });
  }

  private async start(): Promise<Worker | null> {
    try {
      // Read only when it is the pinned file; never fetched from here.
      const bytes = await this.store.bytes();
      if (!bytes) return null;
      this.url = URL.createObjectURL(new Blob([bytes], { type: "text/javascript" }));
      const worker = new Worker(this.url);
      worker.onmessage = (event: MessageEvent<{ [MATHJAX_TAG]?: true } & MathJaxReply>) => {
        const reply = event.data;
        if (reply?.[MATHJAX_TAG] === true) this.answer(reply.id, reply.layout);
      };
      worker.onerror = (event) => {
        event.preventDefault();
        for (const id of [...this.pending.keys()]) this.answer(id, null);
      };
      return worker;
    } catch (error) {
      console.warn("FineNotes: equations are set with the built-in layout", error);
      return null;
    }
  }

  private answer(id: number, layout: MathLayout | null): void {
    const waiting = this.pending.get(id);
    if (!waiting) return;
    this.pending.delete(id);
    window.clearTimeout(waiting.timer);
    waiting.resolve(layout);
  }

  dispose(): void {
    for (const id of [...this.pending.keys()]) this.answer(id, null);
    void this.worker?.then((worker) => worker?.terminate());
    this.worker = Promise.resolve(null);
    if (this.url) URL.revokeObjectURL(this.url);
  }
}
