/**
 * The settings Ask AI may change, each only after the user's yes: their
 * names, what they do and the values they take, all in the settings tab's
 * own words. Never on the list: keys, sync, folders, the AI services, what
 * Ask AI may read, and anything that sends something; for those Ask AI says
 * where they are and the user changes them.
 *
 * PURE: no DOM, no Obsidian.
 */

import type { TextKey } from "../i18n/translate";
import { LOOK_PALETTES, LOOK_STYLES } from "../model/look";

/** One setting, by its key in the plugin's settings (`penGestures.<name>` for a pen gesture's switch). */
export interface AskSetting {
  id: string;
  title: TextKey;
  /** What it does, where the settings tab has a line on it. */
  line?: TextKey;
  /** Its values; without any it is a switch, on or off. */
  values?: readonly string[];
}

const FINGER_TAPS = [
  "none",
  "undo",
  "redo",
  "last",
  "pen",
  "highlighter",
  "eraser",
  "select",
  "text",
  "shape",
  "pan",
] as const;

export const ASK_SETTINGS: readonly AskSetting[] = [
  {
    id: "lookStyle",
    title: "settings.look.styleLabel",
    line: "settings.look.styleLine",
    values: LOOK_STYLES,
  },
  {
    id: "lookPalette",
    title: "settings.look.paletteLabel",
    line: "settings.look.paletteLine",
    values: LOOK_PALETTES,
  },
  { id: "simpleLook", title: "settings.simpleLook.name", line: "settings.simpleLook.line" },
  { id: "gestureHints", title: "settings.gestureHints.name", line: "settings.gestureHints.line" },
  {
    id: "keepOptionsAcrossTools",
    title: "settings.keepOptionsAcrossTools.name",
    line: "settings.keepOptionsAcrossTools.line",
  },
  {
    id: "pageAppearance",
    title: "settings.pageAppearance.name",
    line: "settings.pageAppearance.line",
    values: ["light", "dark", "system"],
  },
  { id: "pressureWidth", title: "settings.pressure.name", line: "settings.pressure.line" },
  { id: "pencilTilt", title: "settings.pencilTilt.name", line: "settings.pencilTilt.line" },
  { id: "lassoTouches", title: "settings.lassoTouches.name", line: "settings.lassoTouches.line" },
  { id: "textDragSize", title: "settings.textDragSize.name", line: "settings.textDragSize.line" },
  {
    id: "twoFingerTap",
    title: "settings.fingerTap.onceName",
    line: "settings.fingerTap.onceLine",
    values: FINGER_TAPS,
  },
  {
    id: "twoFingerDoubleTap",
    title: "settings.fingerTap.twiceName",
    line: "settings.fingerTap.twiceLine",
    values: FINGER_TAPS,
  },
  { id: "penGestures.scribbleErase", title: "toolbar.gesture.scribbleErase" },
  { id: "penGestures.scribbleFill", title: "toolbar.gesture.scribbleFill" },
  { id: "penGestures.circleLasso", title: "toolbar.gesture.circleLasso" },
  { id: "calcNotes", title: "settings.calcNotes.name", line: "settings.calcNotes.line" },
  { id: "columnSums", title: "settings.columnSums.name", line: "settings.columnSums.line" },
  {
    id: "handwriteGrows",
    title: "settings.handwriteGrows.name",
    line: "settings.handwriteGrows.line",
  },
  {
    id: "notebookOwnFolder",
    title: "settings.notebookOwnFolder.name",
    line: "settings.notebookOwnFolder.line",
  },
];

/** The setting called `id`, whatever case it was written in. */
export function askSetting(id: string): AskSetting | null {
  const wanted = id.trim().toLowerCase();
  return ASK_SETTINGS.find((setting) => setting.id.toLowerCase() === wanted) ?? null;
}

/** The values a setting takes, as the AI writes them. */
export function valuesOf(setting: AskSetting): readonly string[] {
  return setting.values ?? ["on", "off"];
}

/** `value` as one of `setting`'s values, or null. */
export function settingValue(setting: AskSetting, value: string): string | null {
  const wanted = value.trim().toLowerCase();
  const meant = setting.values ? wanted : ({ true: "on", false: "off" }[wanted] ?? wanted);
  return valuesOf(setting).find((v) => v.toLowerCase() === meant) ?? null;
}

/** The settings that can be changed, for the AI's instructions: each id with its name and values. */
export function askSettingsPrompt(text: (key: TextKey) => string): string {
  const list = ASK_SETTINGS.map(
    (setting) => `${setting.id} (${text(setting.title)}: ${valuesOf(setting).join(", ")})`,
  );
  return [
    "When the user asks for something a setting does, offer it with change_setting: the chat shows them a card with the value now and the new one, and nothing changes until they say yes. Never call it for something they did not ask about.",
    `The settings you may change: ${list.join("; ")}. Any other one only the user changes: tell them where it is.`,
  ].join("\n");
}
