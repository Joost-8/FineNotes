/**
 * The key a Companion PDF's journal keeps of this device's export switches,
 * so a changed switch makes the PDF behind here. Made from the switches
 * alone: the export's sources also carry the view's caches and readers,
 * which hold Obsidian's app (a cycle `JSON.stringify` throws on) and say
 * nothing about how the PDF looks. Pure.
 */

/** The parts of the export's sources that change what the PDF shows. */
export interface CompanionSwitches {
  paper?: unknown;
  usePressure?: boolean;
  highlighterAlpha?: number;
  plainPaper?: boolean;
  withoutTapes?: boolean;
  margins?: string;
  maxPixelScale?: number;
  vectorInk?: boolean;
  jpegQuality?: number;
}

/** Keys of {@link CompanionSwitches}, in the order the key is written. */
const SWITCHES = [
  "paper",
  "usePressure",
  "highlighterAlpha",
  "plainPaper",
  "withoutTapes",
  "margins",
  "maxPixelScale",
  "vectorInk",
  "jpegQuality",
] as const;

/** Only plain data: a value that is an object of objects is kept as its leaves. */
function plain(value: unknown, depth = 0): unknown {
  if (value === null || typeof value !== "object")
    return typeof value === "function" ? undefined : value;
  if (depth > 2) return undefined;
  if (Array.isArray(value)) return value.map((item) => plain(item, depth + 1));
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(value).sort()) {
    const item = plain((value as Record<string, unknown>)[key], depth + 1);
    if (item !== undefined) out[key] = item;
  }
  return out;
}

/** The same switches give the same key, whatever else the sources hold. */
export function companionOptionsKey(options: CompanionSwitches): string {
  const out: Record<string, unknown> = {};
  for (const key of SWITCHES) {
    const value = plain(options[key]);
    if (value !== undefined) out[key] = value;
  }
  return JSON.stringify(out);
}
