/** The names of what a finger tap can do: its dropdowns', and the readout's once it did. */

import { t } from "../i18n/translate";
import type { FingerTapAction, OneFingerTapAction } from "../input/finger-tap-action";
import type { ActiveTool } from "./toolbar";

/** What a tap or double tap with two fingers can do, as its dropdown names it (discussion #522). */
export function fingerTapNames(): Record<FingerTapAction, string> {
  return {
    none: t("settings.fingerTap.none"),
    undo: t("common.undo"),
    redo: t("common.redo"),
    last: t("settings.fingerTap.last"),
    pen: t("toolbar.tool.pen"),
    highlighter: t("toolbar.tool.highlighter"),
    eraser: t("toolbar.tool.eraser"),
    select: t("toolbar.tool.lasso"),
    text: t("toolbar.tool.text"),
    shape: t("toolbar.tool.shapes"),
    pan: t("toolbar.tool.hand"),
  };
}

/** What a double tap with one finger can do: the same, the page fit before it and Stylus only after. */
export function oneFingerTapNames(): Record<OneFingerTapAction, string> {
  return {
    fit: t("settings.fingerTap.fit"),
    ...fingerTapNames(),
    stylus: t("settings.fingerTap.stylus"),
  };
}

/** A tool's name, where a tap can take it in hand; undefined for the others. */
export function toolName(tool: ActiveTool): string | undefined {
  return (fingerTapNames() as Partial<Record<ActiveTool, string>>)[tool];
}
