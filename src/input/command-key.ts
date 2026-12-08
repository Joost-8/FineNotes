/**
 * Whether the command key (Cmd on macOS and iPadOS, Ctrl elsewhere) is held,
 * as this window's own key events show it, so a pen or mouse press does not
 * take a pointer event's word for it (FineNotes#439).
 *
 * Cmd or Ctrl held lends a press the lasso (`pen-modifiers.ts`). A pointer
 * event carries `metaKey` and `ctrlKey`, but on iPadOS WebKit can miss Cmd's
 * key-up after a system shortcut that leaves the app (Cmd+Tab, Cmd+Space,
 * Split View) and goes on reporting `metaKey` on every press until Cmd is
 * pressed again: every stroke lassoed while the toolbar still showed the
 * pen. So a press counts the key only while this watch saw it go down and
 * has heard nothing since that says it is up: its key-up, a key event
 * without it, the window losing focus, the page hidden.
 *
 * Ctrl is watched in the same way, for desktop and Android: nothing there is
 * known to report it stale, but one rule for both keys keeps a chord meaning
 * one thing everywhere.
 *
 * Pure: no DOM globals, no Obsidian. The surface hands `listen` its window
 * and document.
 */

/** The parts of a `KeyboardEvent` this module reads. */
export interface KeyInput {
  key: string;
  metaKey: boolean;
  ctrlKey: boolean;
}

/** What `listen` needs of a window or a document: its listeners. */
export interface KeyEventSource {
  addEventListener(type: string, listener: (event: never) => void, capture?: boolean): void;
  removeEventListener(type: string, listener: (event: never) => void, capture?: boolean): void;
}

/** `KeyboardEvent.key` of Cmd (macOS, iPadOS) and the Windows key; some engines said "OS". */
const META_KEYS: ReadonlySet<string> = new Set(["Meta", "OS"]);
const CONTROL_KEY = "Control";

export class CommandKeyWatch {
  private meta = false;
  private ctrl = false;

  /**
   * A key went down. Cmd or Ctrl itself is now held; any other key says,
   * through its own flags, whether they still are. A flag only ever takes a
   * key away here: it may be the stale one.
   */
  keyDown(event: KeyInput): void {
    this.meta = META_KEYS.has(event.key) || (this.meta && event.metaKey);
    this.ctrl = event.key === CONTROL_KEY || (this.ctrl && event.ctrlKey);
  }

  /** A key came up: Cmd's or Ctrl's own key-up lets go of it, and so does any key without its flag. */
  keyUp(event: KeyInput): void {
    this.meta = this.meta && !META_KEYS.has(event.key) && event.metaKey;
    this.ctrl = this.ctrl && event.key !== CONTROL_KEY && event.ctrlKey;
  }

  /** The window lost focus or the page was hidden: a key-up may go elsewhere, so nothing is held. */
  forget(): void {
    this.meta = false;
    this.ctrl = false;
  }

  /** Whether the command key is held: Cmd where `mac`, else Ctrl. */
  held(mac: boolean): boolean {
    return mac ? this.meta : this.ctrl;
  }

  /**
   * Hear `win`'s keys (in the capture phase, before anything can stop them),
   * its losing focus, and `doc` hidden. Returns the call that stops.
   */
  listen(win: KeyEventSource, doc: KeyEventSource & { visibilityState: string }): () => void {
    const down = (event: KeyInput): void => this.keyDown(event);
    const up = (event: KeyInput): void => this.keyUp(event);
    const blur = (): void => this.forget();
    const shown = (): void => {
      if (doc.visibilityState === "hidden") this.forget();
    };
    win.addEventListener("keydown", down, true);
    win.addEventListener("keyup", up, true);
    win.addEventListener("blur", blur);
    doc.addEventListener("visibilitychange", shown);
    return () => {
      win.removeEventListener("keydown", down, true);
      win.removeEventListener("keyup", up, true);
      win.removeEventListener("blur", blur);
      doc.removeEventListener("visibilitychange", shown);
    };
  }
}
