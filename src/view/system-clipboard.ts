/**
 * Reading the system clipboard for the press menu's Paste
 * (`paste-choice.ts` has the rules for which clipboard wins).
 *
 * `navigator.clipboard.read()` must be called inside the tap that asked for
 * it, so {@link readSystemClipboard} starts the read synchronously. On iPad
 * WebKit shows its own "Paste" bubble at the tap first, unless the clipboard
 * holds what this page itself wrote; declining it rejects the read. Nothing
 * here can tell the bubble from a refusal, so both end the same way.
 */

import { InkClipboard } from "../model/clipboard";
import { cleanPastedText, clipboardHidSomething, pickClipboardType } from "./paste-choice";

/** Editable selection shared by all notebooks in this window. */
export const clipboard = new InkClipboard();

/** What the system clipboard held, as the press menu pastes it. */
export type SystemPaste =
  | { kind: "image"; file: File }
  | { kind: "text"; text: string }
  /** It could be read, and held nothing a page takes. */
  | { kind: "empty" }
  /** It could be read, but held something this engine keeps from the page (an iPad photo). */
  | { kind: "hidden" }
  /** It could not be read: no API here, a declined bubble, or a refusal. */
  | { kind: "unavailable" };

/**
 * Put `text` on the system clipboard. Every copy of text in FineNotes goes
 * through here, so the plugin's own ink clipboard learns it is now the
 * older of the two: a Paste after "Copy text" pastes the text, not ink
 * copied before it.
 */
export function writeSystemText(text: string): Promise<void> {
  const clip = typeof navigator !== "undefined" ? navigator.clipboard : undefined;
  if (!clip || typeof clip.writeText !== "function") {
    return Promise.reject(new Error("No clipboard here"));
  }
  const version = clipboard.version;
  return clip.writeText(text).then(() => {
    if (clipboard.version === version) clipboard.noteSystemCopy();
  });
}

/**
 * `writeSystemText` for text still being made, called in the tap that asked:
 * with `promised` (iPad and iPhone) the clipboard is handed the promise at
 * once, as WebKit takes no write that comes after the tap.
 */
export async function writeSystemTextLater(
  text: Promise<string>,
  promised: boolean,
): Promise<void> {
  const clip = typeof navigator !== "undefined" ? navigator.clipboard : undefined;
  if (promised && typeof clip?.write === "function" && typeof ClipboardItem !== "undefined") {
    const version = clipboard.version;
    const blob = text.then((value) => new Blob([value], { type: "text/plain" }));
    try {
      await clip.write([new ClipboardItem({ "text/plain": blob })]);
      if (clipboard.version === version) clipboard.noteSystemCopy();
      return;
    } catch {
      // An engine that takes no promise may still take the text.
    }
  }
  return writeSystemText(await text);
}

/** Empty the system clipboard without invalidating the editable selection. */
export async function clearSystemClipboard(): Promise<boolean> {
  const clip = typeof navigator !== "undefined" ? navigator.clipboard : undefined;
  if (!clip || typeof clip.writeText !== "function") return false;
  try {
    await clip.writeText("");
    return true;
  } catch {
    return false;
  }
}

/**
 * Write both clipboard representations in the gesture. This text represents
 * editable ink. `plainOnly`: Android's WebView takes a `ClipboardItem` and
 * then pastes it as nothing, so there only the plain text is written.
 */
export async function writeSelectionText(
  selection: { text: string; html: string },
  stillCurrent: () => boolean,
  plainOnly = false,
): Promise<boolean> {
  const clip = typeof navigator !== "undefined" ? navigator.clipboard : undefined;
  if (!clip || !cleanPastedText(selection.text)) return false;
  if (!plainOnly && typeof clip.write === "function" && typeof ClipboardItem !== "undefined") {
    try {
      await clip.write([
        new ClipboardItem({
          "text/plain": new Blob([selection.text], { type: "text/plain" }),
          "text/html": new Blob([selection.html], { type: "text/html" }),
        }),
      ]);
      return true;
    } catch {
      // Text-only clipboard implementations can still take the plain representation.
    }
  }
  if (!stillCurrent()) return false;
  try {
    await clip.writeText(selection.text);
    return true;
  } catch {
    return false;
  }
}

/** Whether this engine can read the system clipboard at all. */
export function canReadSystemClipboard(): boolean {
  const clip = typeof navigator !== "undefined" ? navigator.clipboard : undefined;
  return !!clip && (typeof clip.read === "function" || typeof clip.readText === "function");
}

/** Read the system clipboard: a picture first, then text. Never rejects. */
export function readSystemClipboard(): Promise<SystemPaste> {
  const clip = typeof navigator !== "undefined" ? navigator.clipboard : undefined;
  if (!clip) return Promise.resolve({ kind: "unavailable" });
  if (typeof clip.read === "function") {
    return clip.read().then(fromItems, () => ({ kind: "unavailable" }) as const);
  }
  if (typeof clip.readText === "function") {
    return clip.readText().then(fromText, () => ({ kind: "unavailable" }) as const);
  }
  return Promise.resolve({ kind: "unavailable" });
}

async function fromItems(items: readonly ClipboardItem[]): Promise<SystemPaste> {
  try {
    let text: string | null = null;
    for (const item of items) {
      const pick = pickClipboardType(item.types);
      if (pick?.kind === "image") {
        const blob = await item.getType(pick.type);
        // Android reads back an empty picture: no picture at all.
        if (blob.size > 0) {
          return { kind: "image", file: new File([blob], "Pasted image", { type: pick.type }) };
        }
        // Chromium lists every format in one item: read its text instead.
        if (text === null && item.types.includes("text/plain")) {
          text = await (await item.getType("text/plain")).text();
        }
        continue;
      }
      if (pick?.kind === "text" && text === null) {
        text = await (await item.getType(pick.type)).text();
      }
    }
    const found = fromText(text ?? "");
    if (found.kind === "empty" && clipboardHidSomething(items.map((item) => item.types))) {
      return { kind: "hidden" };
    }
    return found;
  } catch {
    return { kind: "unavailable" };
  }
}

function fromText(raw: string): SystemPaste {
  const text = cleanPastedText(raw);
  return text ? { kind: "text", text } : { kind: "empty" };
}
