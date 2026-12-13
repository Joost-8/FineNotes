/**
 * The extension API (`api/`) put into Obsidian: the object at
 * `app.plugins.plugins.finenotes.api`, delivering after the frame is drawn,
 * following the active notebook, and stopping when FineNotes unloads.
 */

import type { App, Plugin } from "obsidian";
import { ExtensionHost } from "../api/extension-host";
import { afterPainted } from "./after-painted";
import { InkView } from "./ink-view";

/** The API; `settingTab` is redrawn when an extension adds or drops a section. */
export function createExtensionApi(
  app: App,
  settingTab: () => { update(): void } | null,
): ExtensionHost {
  return new ExtensionHost({
    active: () => app.workspace.getActiveViewOfType(InkView)?.apiLink.state() ?? null,
    later: (deliver) => void afterPainted(activeWindow, deliver),
    log: (message, error) => console.warn(message, error),
    settingsChanged: () => settingTab()?.update(),
  });
}

/** Tell extensions when another notebook (or none) comes to the front, and when FineNotes goes. */
export function installExtensionApi(plugin: Plugin, api: ExtensionHost): void {
  const workspace = plugin.app.workspace;
  plugin.registerEvent(
    workspace.on("active-leaf-change", () => {
      api.viewChanged(workspace.getActiveViewOfType(InkView)?.file?.path ?? null);
    }),
  );
  plugin.register(() => api.unload());
}
