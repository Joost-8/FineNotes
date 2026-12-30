/**
 * "From link" in the Insert image menu (FineNotes#573): what counts as a
 * link to a picture, and what a site's answer to it means. The picture is
 * downloaded once and saved in the vault like any other, so the page does
 * not depend on the link.
 *
 * PURE: no DOM, no Obsidian, no network. `view/image-link-modal.ts` asks and
 * downloads.
 */

/** The most a picture from a link may weigh: as much as a paper from a file. */
export const MAX_LINK_IMAGE_BYTES = 40 * 1024 * 1024;

/** A link longer than this is not one somebody copied. */
const MAX_LINK_LENGTH = 8192;

/** `![name](address "title")`, or the same without the `!`; the address may hold brackets. */
const MARKDOWN = /^!?\[([^\]]*)\]\(\s*(?:<([^<>]+)>|(\S+?))(?:\s+(?:"[^"]*"|'[^']*'))?\s*\)$/;

export interface ImageLink {
  /** The address to ask, always https. */
  url: string;
  /** What to call the file: the picture's name in the link, or what Markdown called it. */
  name: string;
}

/** The picture link in what was pasted or typed, or `null` when there is none that can be used. */
export function readImageLink(text: string): ImageLink | null {
  const clean = text.trim();
  if (clean === "" || clean.length > MAX_LINK_LENGTH) return null;
  const markdown = MARKDOWN.exec(clean);
  const address = markdown
    ? (markdown[2] ?? markdown[3])
    : clean.replace(/^<([^<>]*)>$/, "$1").trim();
  if (!/^https:\/\//i.test(address) || /\s/.test(address)) return null;
  let url: URL;
  try {
    url = new URL(address);
  } catch {
    return null;
  }
  // Obsidian's size for a picture (`![name|300](…)`) is no part of its name.
  const called = markdown?.[1].replace(/\|[\dx\s]*$/i, "").trim() ?? "";
  return { url: url.href, name: called || lastPart(url.pathname) };
}

/** The last part of an address's path, readable. */
function lastPart(path: string): string {
  const part = path.split("/").filter(Boolean).pop() ?? "";
  try {
    return decodeURIComponent(part);
  } catch {
    return part;
  }
}

/** Whether the clipboard's text is worth putting in the field: a Markdown picture, or an address ending as one. */
export function looksLikeImageLink(text: string): boolean {
  const link = readImageLink(text);
  if (!link) return false;
  if (text.trim().startsWith("![")) return true;
  return /\.(png|jpe?g|gif|webp|avif|bmp|svg|heic)$/i.test(new URL(link.url).pathname);
}

/** Why a link gave no picture. */
export type LinkRefusal = "failed" | "not-a-picture" | "too-large";

/**
 * What a site answered: `null` when it is a picture to insert, else why not.
 * `mime` is read from the bytes, never taken from the site's word: a share
 * page answers "200, fine" with a web page.
 */
export function refuseAnswer(
  status: number,
  byteLength: number,
  mime: string | null,
): LinkRefusal | null {
  if (status < 200 || status >= 300 || byteLength === 0) return "failed";
  if (mime === null) return "not-a-picture";
  return byteLength > MAX_LINK_IMAGE_BYTES ? "too-large" : null;
}
