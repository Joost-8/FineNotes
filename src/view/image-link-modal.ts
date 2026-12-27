/**
 * "From link" in the Insert image menu (FineNotes#573): one field and Insert.
 *
 *   Insert image
 *   [ https://…                     ]
 *   That link opens a web page, not a picture. …
 *                  [Cancel] [Insert]
 *
 * Nothing is asked of the link before Insert is tapped. Then it is
 * downloaded once, checked to be a picture, and handed on as bytes, like a
 * photo. What goes wrong is said under the field, with the link still there
 * to mend. Closing the dialog drops a download that is still running.
 */

import { type App, Modal, Platform, requestUrl } from "obsidian";
import { sniffImageMime } from "../canvas/image-raster";
import { t } from "../i18n/translate";
import {
  type LinkRefusal,
  looksLikeImageLink,
  readImageLink,
  refuseAnswer,
} from "../model/image-link";
import { DialogKeyboard } from "./dialog-keyboard";
import { onEnterKey } from "./enter-key";
import { winOf } from "./host-window";

/** The picture behind `url`, or why there is none. */
export type LinkDownload = (
  url: string,
) => Promise<{ bytes: ArrayBuffer; mime: string } | LinkRefusal>;

/** One request, made by Obsidian, so a site's cross-site rules do not stop it. */
export const downloadImageLink: LinkDownload = async (url) => {
  try {
    const answer = await requestUrl({ url, throw: false });
    const bytes = answer.arrayBuffer;
    const mime = sniffImageMime(new Uint8Array(bytes, 0, Math.min(bytes.byteLength, 512)));
    const refusal = refuseAnswer(answer.status, bytes.byteLength, mime);
    return refusal ?? { bytes, mime: mime ?? "" };
  } catch {
    return "failed";
  }
};

/**
 * The clipboard's text where reading it asks the user nothing: Obsidian on a
 * computer. An iPad shows a Paste bubble and Android a message, so there the
 * field starts empty.
 */
function quietClipboard(host: HTMLElement): Promise<string> {
  const clip = Platform.isDesktopApp ? winOf(host).navigator.clipboard : undefined;
  if (typeof clip?.readText !== "function") return Promise.resolve("");
  return clip.readText().catch(() => "");
}

function refusalText(refusal: LinkRefusal): string {
  if (refusal === "not-a-picture") return t("surface.imageMenu.linkNotPicture");
  if (refusal === "too-large") return t("surface.imageMenu.linkTooLarge");
  return t("surface.imageMenu.linkFailed");
}

export class ImageLinkModal extends Modal {
  private readonly keyboard: DialogKeyboard;
  private shown = false;

  constructor(
    app: App,
    private readonly insert: (bytes: ArrayBuffer, mime: string, name: string) => void,
    private readonly download: LinkDownload = downloadImageLink,
    private readonly clipboardText: (host: HTMLElement) => Promise<string> = quietClipboard,
  ) {
    super(app);
    this.keyboard = new DialogKeyboard(this.modalEl);
  }

  override onOpen(): void {
    this.shown = true;
    this.modalEl.addClass("goodobsidian-dialog", "goodobsidian-contents-modal");
    this.titleEl.setText(t("surface.imageMenu.linkTitle"));
    const body = this.contentEl;
    body.addClass("goodobsidian-ask");
    const row = body.createDiv({ cls: "goodobsidian-contents-field-row" });
    const field = row.createEl("input", {
      cls: "goodobsidian-contents-field",
      // Not "url": a pasted ![](link) is welcome too.
      type: "text",
      attr: {
        placeholder: "https://…",
        "aria-label": t("surface.imageMenu.fromLink"),
        inputmode: "url",
        enterkeyhint: "go",
        autocomplete: "off",
        autocapitalize: "off",
        spellcheck: "false",
      },
    });
    const status = row.createDiv({
      cls: "goodobsidian-ask-status",
      attr: { role: "status", "aria-live": "polite" },
    });
    const say = (text: string, isError: boolean): void => {
      status.setText(text);
      status.toggleClass("is-error", isError);
    };
    // The one line under the field: what Insert does, until there is something else to say.
    const hint = (): void => say(t("surface.imageMenu.linkSaved"), false);
    hint();
    const actions = body.createDiv({ cls: "goodobsidian-ask-actions" });
    const cancel = actions.createEl("button", { text: t("common.cancel") });
    cancel.addEventListener("click", () => this.close());
    const done = actions.createEl("button", { cls: "mod-cta", text: t("calculator.insert") });

    let busy = false;
    const setBusy = (on: boolean): void => {
      busy = on;
      field.readOnly = on;
      done.disabled = on;
    };
    const run = async (): Promise<void> => {
      if (busy) return;
      const link = readImageLink(field.value);
      if (!link) {
        say(t("surface.imageMenu.linkInvalid"), true);
        field.focus();
        return;
      }
      setBusy(true);
      say(t("surface.imageMenu.linkBusy"), false);
      const got = await this.download(link.url);
      // Closed meanwhile: the picture is no longer wanted.
      if (!this.shown) return;
      if (typeof got === "string") {
        setBusy(false);
        say(refusalText(got), true);
        field.focus();
        return;
      }
      this.close();
      this.insert(got.bytes, got.mime, link.name);
    };
    done.addEventListener("click", () => void run());
    onEnterKey(field, () => void run());
    field.addEventListener("input", () => {
      if (!busy) hint();
    });
    this.keyboard.watch(field, row);
    field.focus();

    void this.clipboardText(this.contentEl).then((text) => {
      if (!this.shown || field.value !== "" || !looksLikeImageLink(text)) return;
      field.value = text.trim();
      field.select();
    });
  }

  override onClose(): void {
    this.shown = false;
    this.keyboard.end();
    this.contentEl.empty();
  }
}
