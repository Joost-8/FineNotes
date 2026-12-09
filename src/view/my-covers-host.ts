/**
 * My covers on the plugin's side: the list in its settings, kept as pictures
 * are used as covers (`model/my-covers.ts`), and the row the cover choices
 * show from it (`cover-picker.ts`).
 */

import type { App } from "obsidian";
import { cleanMyCovers, forgetCover, rememberCover } from "../model/my-covers";
import type { MyCoversOption } from "./cover-picker";
import { vaultPictureUrl } from "./cover-picture-pick";

/** What the list needs of the plugin. */
export interface MyCoversStore {
  settings: { myCovers: string[] };
  saveSettings(): Promise<void>;
}

/** `path` is now the newest of My covers. */
export function rememberMyCover(store: MyCoversStore, path: string): void {
  store.settings.myCovers = rememberCover(cleanMyCovers(store.settings.myCovers), path);
  void store.saveSettings();
}

/**
 * The My covers row for a cover picker. `use` applies the picture at a path
 * as the cover and calls `done` with its preview URL.
 */
export function myCoversOption(
  app: App,
  store: MyCoversStore,
  use: (path: string, done: (url: string) => void) => void,
): MyCoversOption {
  return {
    paths: () =>
      cleanMyCovers(store.settings.myCovers).filter((path) => app.vault.getFileByPath(path)),
    urlOf: (path) => vaultPictureUrl(app, path)?.url ?? null,
    use,
    forget: (path) => {
      store.settings.myCovers = forgetCover(cleanMyCovers(store.settings.myCovers), path);
      void store.saveSettings();
    },
  };
}
