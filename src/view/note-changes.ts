/**
 * Which lines of a text note's page the browser changed, so that a key in a
 * long note reads back the line it was typed in and not the whole note.
 *
 * Everything is watched, the editor's own drawing too ({@link forget} after
 * it). When in doubt the answer is "all of it", which is only slower.
 */

/** The part of a mutation this module reads. */
export interface ChangeLike {
  readonly target: Node;
  readonly type: string;
}

/**
 * The children of `root` the changes are inside, or null when they are not
 * all inside one: a line came, went or split, and the page is read whole.
 */
export function linesChanged(root: Node, changes: readonly ChangeLike[]): Set<Node> | null {
  const lines = new Set<Node>();
  for (const change of changes) {
    if (change.target === root) return null;
    let line: Node = change.target;
    while (line.parentNode && line.parentNode !== root) line = line.parentNode;
    // A node the browser took out again: what it was in is not known.
    if (line.parentNode !== root) return null;
    lines.add(line);
  }
  return lines;
}

export class NoteChanges {
  private readonly observer: MutationObserver;
  private changes: ChangeLike[] = [];

  constructor(private readonly root: HTMLElement) {
    const { MutationObserver: Observer } = root.win as Window & {
      MutationObserver: typeof MutationObserver;
    };
    this.observer = new Observer((records) => this.changes.push(...records));
    this.observer.observe(root, { childList: true, characterData: true, subtree: true });
  }

  /** The lines changed since the last call, or null for "read them all". */
  take(): Set<Node> | null {
    this.changes.push(...this.observer.takeRecords());
    const lines = linesChanged(this.root, this.changes);
    this.changes = [];
    return lines;
  }

  /** What was drawn just now is the note's own: nothing to read back. */
  forget(): void {
    this.observer.takeRecords();
    this.changes = [];
  }

  stop(): void {
    this.observer.disconnect();
  }
}
