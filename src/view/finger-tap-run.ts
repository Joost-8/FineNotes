/**
 * What a finger tap set in Settings › Writing does to a notebook (discussion
 * #522): the choice (`finger-tap-action.ts`) carried out, and named in the
 * readout pill, as a zoom shows its percentage. The surface lends its parts.
 */

import { t } from "../i18n/translate";
import { type OneFingerTapAction, tapTool } from "../input/finger-tap-action";
import { toolName } from "./finger-tap-names";
import type { ActiveTool } from "./toolbar";

export interface FingerTapHost {
  /** The notebook takes no changes now. */
  locked(): boolean;
  /** The tool in hand. */
  tool(): ActiveTool;
  /** The tool used before it, if any. */
  before(): ActiveTool | null;
  /** The pen or highlighter last in use. */
  drawing(): ActiveTool;
  /** The tool cannot be taken here (it is not on the bar). */
  refused(tool: ActiveTool): boolean;
  take(tool: ActiveTool): void;
  /** One step back, or forward; false when there is none. A step names itself. */
  step(redo: boolean): boolean;
  /** Switch Stylus only: whether it is on now, null when it cannot be switched on. */
  toggleStylusOnly(): boolean | null;
  /** Fit the page where it was tapped. */
  fit(): void;
  /** Show a word in the readout pill. */
  say(text: string): void;
}

export function runFingerTap(action: OneFingerTapAction, host: FingerTapHost): void {
  // Neither changes the notebook, so both work in one that is read-only.
  if (action === "fit") {
    host.fit();
    return;
  }
  if (action === "stylus") {
    const on = host.toggleStylusOnly();
    if (on === null) host.say(notHere(t("toolbar.tool.stylusOnly")));
    else host.say(on ? t("toolbar.stylusOn") : t("toolbar.stylusOff"));
    return;
  }
  if (action === "none" || host.locked()) return;
  if (action === "undo" || action === "redo") {
    const redo = action === "redo";
    if (!host.step(redo))
      host.say(redo ? t("surface.readout.nothingToRedo") : t("surface.readout.nothingToUndo"));
    return;
  }
  const from = host.tool();
  const last = host.before();
  const tool = tapTool(action, from, last && !host.refused(last) ? last : null, host.drawing());
  if (host.refused(tool)) {
    host.say(notHere(toolName(tool) ?? ""));
    return;
  }
  if (tool !== from) host.take(tool);
  const now = host.tool();
  const name = toolName(now);
  if (name && now !== from) host.say(name);
}

const notHere = (tool: string): string => t("surface.readout.toolNotHere", { tool });
