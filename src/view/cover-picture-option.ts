/**
 * The picture choice of "Change cover" (`cover-picker.ts`) for one cover page
 * of an open notebook: a picture from the image menu or from My covers is
 * saved beside the notebook, then becomes the cover as one undoable step
 * (`model/cover-image.ts`), and is remembered in My covers.
 */

import type { App } from "obsidian";
import type { Command } from "../model/commands";
import { SetCoverPicture, coverImageOf } from "../model/cover-image";
import { coverPictureOf } from "../model/cover-picture";
import type { Page } from "../model/document";
import type { CoverPictureOption } from "./cover-picker";
import {
  type CoverPictureChoice,
  chooseCoverPicture,
  saveCoverPicture,
  vaultPictureUrl,
} from "./cover-picture-pick";
import { type MyCoversStore, myCoversOption, rememberMyCover } from "./my-covers-host";

/** What the notebook view gives the choice. */
export interface CoverPictureHost {
  app: App;
  /** The view's element the image menu hangs from. */
  host: HTMLElement;
  plugin: MyCoversStore;
  /** The notebook's path, and its Images folder when it has one. */
  notePath: () => string | undefined;
  imagesFolder: () => string | undefined;
  /** Apply a command when the notebook may be edited; false when it was not. */
  apply: (command: Command) => boolean;
}

export function coverPictureOption(env: CoverPictureHost, page: Page): CoverPictureOption {
  const use = (choice: CoverPictureChoice, done: (url: string) => void): void => {
    const notePath = env.notePath();
    if (!notePath) return;
    void saveCoverPicture(env.app, choice, notePath, env.imagesFolder()).then((saved) => {
      if (!saved) return;
      if (!env.apply(new SetCoverPicture(page, saved.path, saved.size))) return;
      rememberMyCover(env.plugin, saved.path);
      done(vaultPictureUrl(env.app, saved.path)?.url ?? "");
    });
  };
  return {
    shown:
      vaultPictureUrl(env.app, coverImageOf(page)?.path ?? coverPictureOf(page.backdrop) ?? "")
        ?.url ?? null,
    choose: (at, done) => chooseCoverPicture(env.app, at, env.host, (choice) => use(choice, done)),
    mine: myCoversOption(env.app, env.plugin, (path, done) => use({ kind: "vault", path }, done)),
  };
}
