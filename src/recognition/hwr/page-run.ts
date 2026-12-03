/**
 * A page's reading, run half a line at a time and stoppable in between
 * (FineNotes#275). A page of 14 lines keeps a core of an older iPad busy for
 * seconds; a pen that lands meanwhile stops it, and the page, changed by
 * then, is read again once the pen has rested.
 *
 * PURE: the pause that lets messages in is passed in.
 */

/** What a stopped reading fails with. */
export class ReadingStoppedError extends Error {
  static readonly text = "reading stopped: the pen landed";
  constructor() {
    super(ReadingStoppedError.text);
    this.name = "ReadingStoppedError";
  }
}

/** Whether `error` is a reading stopped on purpose, here or over in the worker. */
export function wasStopped(error: unknown): boolean {
  return error instanceof Error && error.message === ReadingStoppedError.text;
}

export interface PageRun<T = unknown> {
  readonly done: Promise<T>;
  /** Stop at the next pause: `done` fails with {@link ReadingStoppedError}. */
  stop(): void;
}

/** Run `steps` to their end, pausing with `letIn` before each. */
export function pageRun<T>(
  steps: Generator<unknown, T, unknown>,
  letIn: () => Promise<void>,
): PageRun<T> {
  let stopped = false;
  const run = async (): Promise<T> => {
    for (;;) {
      await letIn();
      if (stopped) throw new ReadingStoppedError();
      const step = steps.next();
      if (step.done) return step.value;
    }
  };
  return {
    done: run(),
    stop: () => {
      stopped = true;
    },
  };
}
