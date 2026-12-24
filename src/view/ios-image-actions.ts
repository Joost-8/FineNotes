/**
 * iOS/iPadOS quick image actions for the notebook and inline toolbars.
 *
 * Exposes a 1-tap Photos button, a compact chevron menu (`From vault`,
 * `Scan document`, `Generate with AI` when configured, and `Choose files`),
 * and a 1-tap Camera button, while keeping desktop and Android unchanged.
 */

import { Notice, Platform } from "obsidian";
import { t, tn } from "../i18n/translate";
import { winOf } from "./host-window";
import { pickImageFiles } from "./image-import";
import type { ImageMenuContext, ImageMenuPopover } from "./image-menu";
import {
  pickImagesWithFallback,
  type AttachImageResult,
  type PickedImageData,
} from "./native-attach-image-picker";

export interface IosImageContext extends ImageMenuContext {
  scan?: () => void;
  generate: () => void;
}

const importingImages = new WeakSet<Document>();

/** Controls the iOS Photos, secondary chevron menu, and Camera toolbar actions. */
export class IosImageActions {
  private picker?: AbortController;
  private menu?: ImageMenuPopover;
  private menuRequest = 0;
  private destroyed = false;

  constructor(private readonly context: () => IosImageContext | null) {}

  openIosSecondaryImageMenu(anchor: HTMLElement): void {
    if (this.destroyed) return;
    if (this.menu?.isOpen) {
      this.menu.close();
      return;
    }
    const ctx = this.context();
    if (!ctx || importingImages.has(ctx.host.ownerDocument)) return;
    this.picker?.abort();
    const request = ++this.menuRequest;
    void import("./image-menu").then(({ imageMenuEntries, ImageMenuPopover }) => {
      if (this.destroyed || request !== this.menuRequest) return;
      if (importingImages.has(ctx.host.ownerDocument)) return;
      const entries = imageMenuEntries(!!ctx.scan).flatMap((entry) => {
        switch (entry.id) {
          case "photos":
          case "camera":
            return [];
          case "scan":
            return ctx.scan ? [{ ...entry, run: ctx.scan }] : [];
          case "generate-ai":
            return [{ ...entry, run: ctx.generate }];
          default:
            return [entry];
        }
      });
      entries.push({
        id: "choose-files",
        icon: "file-image",
        label: t("surface.imageMenu.chooseFiles"),
        run: () => void this.pick("files"),
      });
      this.menu = new ImageMenuPopover(anchor, entries, ctx, t("view.image.insert"));
    });
  }

  async pick(kind: "photos" | "camera" | "files"): Promise<void> {
    if (Platform.isIosApp !== true || this.destroyed) return;
    const ctx = this.context();
    if (!ctx) return;
    const doc = ctx.host.ownerDocument;
    if (importingImages.has(doc)) return;
    this.menu?.close();
    this.picker?.abort();
    const job = new AbortController();
    this.picker = job;
    const { signal } = job;
    const multiple = kind !== "camera" && !!ctx.insertManyBytes;
    const html = () => this.readFiles(ctx, kind === "camera", multiple, signal);
    try {
      const result =
        kind === "photos" || kind === "files"
          ? await pickImagesWithFallback(
              {
                kind,
                multiple,
                signal,
                win: winOf(ctx.host),
              },
              html,
            )
          : await html();
      if (signal.aborted || result.status === "cancelled") return;
      if (result.status !== "picked") {
        new Notice(result.reason);
        return;
      }
      if (importingImages.has(doc)) return;
      importingImages.add(doc);
      try {
        if (result.skippedCount && result.skippedCount > 0) {
          new Notice(tn("surface.imageMenu.skippedUnsupported", result.skippedCount));
        }
        if (result.failedCount > 0) {
          new Notice(tn("surface.imageMenu.importFailed", result.failedCount));
        }
        if (ctx.insertManyBytes) {
          await ctx.insertManyBytes(result.images);
        } else {
          const [image] = result.images;
          if (image) await ctx.insertBytes(image.bytes, image.mime, image.name);
        }
      } finally {
        importingImages.delete(doc);
      }
    } catch {
      if (!signal.aborted) new Notice(t("surface.imageMenu.readFailed"));
    } finally {
      if (this.picker === job) this.picker = undefined;
    }
  }

  private async readFiles(
    ctx: ImageMenuContext,
    capture: boolean,
    multiple: boolean,
    signal: AbortSignal,
  ): Promise<AttachImageResult> {
    const files = await pickImageFiles(ctx.host, capture, "image/*", multiple, signal);
    if (signal.aborted || files.length === 0) return { status: "cancelled" };
    const images: PickedImageData[] = [];
    const failedNames: string[] = [];
    for (const file of multiple ? files : files.slice(0, 1)) {
      if (signal.aborted) return { status: "cancelled" };
      try {
        const bytes = await file.arrayBuffer();
        if (!bytes.byteLength) throw new Error("Empty image");
        images.push({ bytes, mime: file.type, name: file.name });
      } catch {
        failedNames.push(file.name);
      }
    }
    return images.length
      ? { status: "picked", images, failedCount: failedNames.length, failedNames }
      : { status: "error", reason: t("surface.imageMenu.readFailed") };
  }

  destroy(): void {
    this.destroyed = true;
    this.cancel();
  }

  cancel(): void {
    this.menuRequest += 1;
    this.picker?.abort();
    this.menu?.close();
  }
}

export interface IosImageButtons {
  photos: HTMLButtonElement;
  chevron: HTMLButtonElement;
  camera: HTMLButtonElement;
  actions: IosImageActions;
}

/** Create and configure the iOS Photos, secondary menu chevron, and Camera buttons. */
export function mountIosImageButtons(
  context: () => IosImageContext | null,
  makePhotos: (label: string, onClick: () => void) => HTMLButtonElement,
  makeButton: (
    rankOffset: number,
    icon: string,
    label: string,
    onClick: (button: HTMLElement) => void,
  ) => HTMLButtonElement,
  addFold: (label: string, button: HTMLButtonElement, onClick: () => void) => void,
): IosImageButtons {
  const actions = new IosImageActions(context);
  const pickPhotos = (): void => void actions.pick("photos");
  const photosLabel = t("surface.imageMenu.photos");
  const photos = makePhotos(photosLabel, pickPhotos);
  addFold(photosLabel, photos, pickPhotos);
  const chevron = makeButton(0.2, "chevron-down", t("surface.imageMenu.moreOptions"), (button) =>
    actions.openIosSecondaryImageMenu(button),
  );
  const cameraLabel = t("surface.imageMenu.takePhoto");
  const camera = makeButton(0.3, "camera", cameraLabel, () => void actions.pick("camera"));
  photos.addClass("goodobsidian-ios-photos");
  photos.title = photosLabel;
  chevron.addClass("goodobsidian-ios-image-chevron");
  chevron.setAttribute("aria-haspopup", "menu");
  camera.addClass("goodobsidian-ios-camera");
  camera.title = cameraLabel;
  return { photos, chevron, camera, actions };
}

/** Mount the iOS image trio only on iOS when context and allowed items permit. */
export function tryMountIosImageButtons(
  context: (() => IosImageContext | null) | undefined,
  allowedItems: ReadonlySet<string> | undefined,
  makePhotos: (label: string, onClick: () => void) => HTMLButtonElement,
  makeButton: (
    rankOffset: number,
    icon: string,
    label: string,
    onClick: (button: HTMLElement) => void,
  ) => HTMLButtonElement,
  addFold: (label: string, button: HTMLButtonElement, onClick: () => void) => void,
): IosImageButtons | undefined {
  if (Platform.isIosApp !== true || !context || (allowedItems && !allowedItems.has("image"))) {
    return undefined;
  }
  return mountIosImageButtons(context, makePhotos, makeButton, addFold);
}

/** Keep Photos, chevron, and Camera visible together without changing saved layout settings. */
export function placeIosImageButtons(
  buttons: IosImageButtons | undefined,
  tools: HTMLElement | undefined,
  toolbox: HTMLElement | null | undefined,
  imageInMiddle: boolean,
): void {
  if (!buttons || !tools) return;
  if (!imageInMiddle) {
    tools.insertBefore(buttons.photos, toolbox?.parentElement === tools ? toolbox : null);
  }
  buttons.photos.removeClass("is-unlisted");
  buttons.photos.after(buttons.chevron, buttons.camera);
}

/** Hide or show the iOS chevron and Camera buttons together on the PDF tab. */
export function syncIosImagePdfOff(buttons: IosImageButtons | undefined, off: boolean): void {
  buttons?.chevron.toggleClass("is-pdf-tab-off", off);
  buttons?.camera.toggleClass("is-pdf-tab-off", off);
}

/** Move the iOS image trio to the end of the fold order so primary tools stay visible longer. */
export function reorderIosImageFolds<T extends { button: Element; rank: number }>(
  all: T[],
  buttons: IosImageButtons,
  byRank: (a: T, b: T) => number,
): T[] {
  const isIosImage = (item: T): boolean =>
    item.button === buttons.photos ||
    item.button === buttons.chevron ||
    item.button === buttons.camera;
  return [...all.filter((item) => !isIosImage(item)), ...all.filter(isIosImage).sort(byRank)];
}
