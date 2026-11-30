/**
 * How a folder looks in the library: a colour and an icon the user chose,
 * kept by vault path in the plugin's settings. Also what a rename or a move
 * does to every path the library remembers (stars, folder looks).
 */

import type { TextKey } from "../i18n/translate";
import { parseHexColor } from "./colors";

export interface FolderStyle {
  color?: string;
  icon?: string;
}

export type FolderStyles = Record<string, FolderStyle>;

/** The folder colours on offer, `name` their text key; the first is what an unstyled folder wears. */
export const FOLDER_COLORS: ReadonlyArray<{ id: string; name: TextKey; color: string }> = [
  { id: "sky", name: "notebooks.home.colorName.sky", color: "#3fb6d8" },
  { id: "blue", name: "notebooks.home.colorName.blue", color: "#4a7df0" },
  { id: "violet", name: "notebooks.home.colorName.violet", color: "#8b6cf0" },
  { id: "pink", name: "notebooks.home.colorName.pink", color: "#e8629a" },
  { id: "red", name: "notebooks.home.colorName.red", color: "#e5534b" },
  { id: "orange", name: "notebooks.home.colorName.orange", color: "#f08a3c" },
  { id: "yellow", name: "notebooks.home.colorName.yellow", color: "#e8b630" },
  { id: "green", name: "notebooks.home.colorName.green", color: "#46b86a" },
  { id: "gray", name: "notebooks.home.colorName.gray", color: "#8a929c" },
];

/** The icons on offer (Lucide names), `name` their text key; the first is what an unstyled folder wears. */
export const FOLDER_ICONS: ReadonlyArray<{ id: string; name: TextKey }> = [
  { id: "graduation-cap", name: "notebooks.home.iconName.study" },
  { id: "book-open", name: "notebooks.home.iconName.reading" },
  { id: "briefcase", name: "notebooks.home.iconName.work" },
  { id: "flask-conical", name: "notebooks.home.iconName.science" },
  { id: "calculator", name: "notebooks.home.iconName.maths" },
  { id: "code", name: "notebooks.home.iconName.code" },
  { id: "palette", name: "notebooks.home.iconName.art" },
  { id: "music", name: "notebooks.home.iconName.music" },
  { id: "heart", name: "notebooks.home.iconName.personal" },
  { id: "house", name: "notebooks.home.iconName.home" },
  { id: "plane", name: "notebooks.home.iconName.travel" },
  { id: "folder", name: "notebooks.home.iconName.plain" },
];

export const DEFAULT_FOLDER_COLOR = FOLDER_COLORS[0].color;
export const DEFAULT_FOLDER_ICON = FOLDER_ICONS[0].id;

/** The saved looks, cleaned: known colours and icons only, nothing empty. */
export function folderStylesOf(raw: unknown): FolderStyles {
  const out: FolderStyles = {};
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return out;
  for (const [path, value] of Object.entries(raw)) {
    if (path === "" || typeof value !== "object" || value === null) continue;
    const { color, icon } = value as FolderStyle;
    const style: FolderStyle = {};
    const hex = typeof color === "string" ? parseHexColor(color) : null;
    if (hex) style.color = hex;
    if (FOLDER_ICONS.some((i) => i.id === icon)) style.icon = icon;
    if (style.color !== undefined || style.icon !== undefined) out[path] = style;
  }
  return out;
}

/** `styles` with `path` given `change`; a look with nothing left in it is dropped. */
export function withFolderStyle(
  styles: FolderStyles,
  path: string,
  change: FolderStyle,
): FolderStyles {
  const next = { ...styles, [path]: { ...styles[path], ...change } };
  return folderStylesOf(next);
}

/** `path` after `from` became `to`: itself, or what lies below it, moved with it. */
export function movedPath(path: string, from: string, to: string): string {
  if (path === from) return to;
  if (path.startsWith(`${from}/`)) return to + path.slice(from.length);
  return path;
}

/** Every path in `paths` followed through a rename or a move. */
export function movePaths(paths: readonly string[], from: string, to: string): string[] {
  return paths.map((p) => movedPath(p, from, to));
}

/** The looks followed through a rename or a move. */
export function moveStyles(styles: FolderStyles, from: string, to: string): FolderStyles {
  const out: FolderStyles = {};
  for (const [path, style] of Object.entries(styles)) out[movedPath(path, from, to)] = style;
  return out;
}

/** What a file name cannot hold: both slashes (code 92 is the backslash), and the rest. */
const BAD_NAME_CHARS = `${String.fromCharCode(92)}/:*?"<>|`;

/** `paths` without `gone` and whatever lay below it: what a delete leaves. */
export function dropPaths(paths: readonly string[], gone: string): string[] {
  return paths.filter((p) => p !== gone && !p.startsWith(`${gone}/`));
}

/** The looks without `gone`'s and those of the folders below it. */
export function dropStyles(styles: FolderStyles, gone: string): FolderStyles {
  const kept = new Set(dropPaths(Object.keys(styles), gone));
  return Object.fromEntries(Object.entries(styles).filter(([path]) => kept.has(path)));
}

/** A name for a file or folder: the typed text without slashes or edge blanks; "" if nothing is left. */
export function cleanName(raw: string): string {
  let out = "";
  for (const ch of raw) {
    out += ch.charCodeAt(0) < 32 || BAD_NAME_CHARS.includes(ch) ? " " : ch;
  }
  return out.replace(/\s+/g, " ").trim();
}

/** `base` + `ext`, or `base 2`, `base 3` … the first that `taken` does not claim. */
export function freeName(base: string, ext: string, taken: (path: string) => boolean): string {
  let name = `${base}${ext}`;
  for (let n = 2; taken(name); n++) name = `${base} ${n}${ext}`;
  return name;
}
