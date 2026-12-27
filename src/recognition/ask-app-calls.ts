/**
 * Ask AI's tools for what is outside the open notebook: a list of a folder
 * (`list_library`), a new notebook with its pages (`create_notebook`), the
 * user's own papers (`list_papers`) and a setting, changed after their yes
 * (`change_setting`). A notebook's chat and the one on Home both have them.
 * Definitions, the check of a call's input and the chat's line for each;
 * running them is the view's (`ask-library-tools.ts`).
 *
 * PURE: no DOM, no Obsidian.
 */

import { t } from "../i18n/translate";
import { type CoverChoice } from "../model/new-notebook";
import { COVER_COLORS, COVER_TEMPLATES } from "../model/templates";
import { ASK_SETTINGS, askSetting, settingValue, valuesOf } from "./ask-app-settings";
import { type NewPage, newPagesSchema, parseNewPages } from "./ask-paper";

/** Longest title of a new notebook, characters. */
const MAX_TITLE = 120;

const folderPath = (description: string) => ({ type: "string", description }) as const;

export const APP_TOOLS = [
  {
    name: "list_library",
    description:
      "List the notebooks, notes, PDFs and folders in one folder, of those the user lets you read. Paths " +
      "are from the top of the vault. Use it when they ask what they have, or to find where something is.",
    input_schema: {
      type: "object",
      properties: {
        folder: folderPath("The folder's path. Leave it out for the top of what you may read."),
      },
      additionalProperties: false,
    },
  },
  {
    name: "create_notebook",
    description:
      "Make a new notebook, with its cover and its pages in one go: when the user wants pages in it, give " +
      "them here. It is not opened. To add more to it afterwards, give its path as `notebook` to add_pages, " +
      "set_paper or read_objects.",
    input_schema: {
      type: "object",
      properties: {
        title: { type: "string", description: "Its title, which becomes its name." },
        folder: folderPath(
          "The folder it goes in, made when it is not there. Leave it out for the usual one.",
        ),
        cover: {
          type: "string",
          enum: [...COVER_TEMPLATES.map((design) => design.ruling), "none"],
          description: "Its first page, with the title on it. Default as the user's last notebook.",
        },
        cover_color: { type: "string", enum: COVER_COLORS.map((color) => color.id) },
        pages: newPagesSchema(false, "The pages after the cover. Default one empty page."),
      },
      required: ["title"],
      additionalProperties: false,
    },
  },
  {
    name: "list_papers",
    description:
      "List the papers the user made or added themselves (My templates), to use as a page's paper.",
    input_schema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "change_setting",
    description:
      "Change one of FineNotes' settings. The user is asked first, with the value now and the new one, and " +
      "can take it back afterwards. Only when they ask for what it does.",
    input_schema: {
      type: "object",
      properties: {
        setting: {
          type: "string",
          enum: ASK_SETTINGS.map((setting) => setting.id),
          description: "Its id.",
        },
        value: { type: "string", description: "One of its values; on or off for a switch." },
      },
      required: ["setting", "value"],
      additionalProperties: false,
    },
  },
] as const;

/** What a new notebook is to be; what is left out is as the user's last one. */
export interface NotebookWish {
  title: string;
  folder?: string;
  cover?: CoverChoice;
  coverColor?: string;
  pages: NewPage[];
}

export type AskAppCall =
  | { tool: "list_library"; folder: string }
  | ({ tool: "create_notebook" } & NotebookWish)
  | { tool: "list_papers" }
  | { tool: "change_setting"; setting: string; value: string };

/** A folder's path as the AI wrote it, made plain; null when it could leave the vault or is hidden. */
export function folderOf(raw: unknown): string | null {
  if (raw === undefined || raw === null) return "";
  if (typeof raw !== "string") return null;
  const path = raw
    .trim()
    .replace(/\\/g, "/")
    .replace(/\/{2,}/g, "/")
    .replace(/^\/+|\/+$/g, "");
  if (path.split("/").some((part) => part.startsWith(".")) || /[:*?"<>|]/.test(path)) return null;
  return path;
}

/** Check a call to one of {@link APP_TOOLS}; null when `name` is not one. */
export function parseAppCall(
  name: string,
  args: Record<string, unknown>,
): AskAppCall | { error: string } | null {
  const text = (key: string): string => (typeof args[key] === "string" ? args[key].trim() : "");
  switch (name) {
    case "list_library": {
      const folder = folderOf(args.folder);
      return folder === null
        ? { error: '"folder" must be a folder\'s path in the vault.' }
        : { tool: "list_library", folder };
    }
    case "create_notebook": {
      const title = text("title");
      if (!title) return { error: '"title" is empty.' };
      if (title.length > MAX_TITLE) {
        return { error: `"title" is too long (at most ${MAX_TITLE} characters).` };
      }
      const folder = folderOf(args.folder);
      if (folder === null) return { error: '"folder" must be a folder\'s path in the vault.' };
      const cover = text("cover");
      if (cover && cover !== "none" && !COVER_TEMPLATES.some((d) => d.ruling === cover)) {
        return { error: `There is no cover "${cover}".` };
      }
      const color = text("cover_color");
      if (color && !COVER_COLORS.some((c) => c.id === color)) {
        return { error: `There is no cover colour "${color}".` };
      }
      const pages = args.pages === undefined ? [] : parseNewPages(args.pages);
      if (typeof pages === "string") return { error: pages };
      return {
        tool: "create_notebook",
        title,
        ...(typeof args.folder === "string" ? { folder } : {}),
        ...(cover ? { cover: cover as CoverChoice } : {}),
        ...(color ? { coverColor: color } : {}),
        pages,
      };
    }
    case "list_papers":
      return { tool: "list_papers" };
    case "change_setting": {
      const setting = askSetting(text("setting"));
      if (!setting) {
        return {
          error: `You cannot change "${text("setting")}". Look it up with finenotes_help and tell the user where it is.`,
        };
      }
      const raw = args.value;
      const value = settingValue(
        setting,
        typeof raw === "string" || typeof raw === "boolean" ? String(raw) : "",
      );
      if (value === null) {
        return { error: `"${setting.id}" takes one of: ${valuesOf(setting).join(", ")}.` };
      }
      return { tool: "change_setting", setting: setting.id, value };
    }
    default:
      return null;
  }
}

/** What the chat says while a call runs. */
export function appCallStatus(call: AskAppCall): string {
  switch (call.tool) {
    case "list_library":
      return t("ai.tool.listingLibrary");
    case "create_notebook":
      return t("ai.tool.makingNotebook", { title: call.title });
    case "list_papers":
      return t("ai.tool.lookingAtPapers");
    case "change_setting":
      return t("ai.tool.askingSetting");
  }
}
