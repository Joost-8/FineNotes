/**
 * Ctrl+F (⌘F) searches the notebook (discussion #400), unless the user gave
 * that key to one of Obsidian's commands under Settings › Hotkeys that can
 * run here: the notebook's keys come before Obsidian's, so it would never be
 * reached.
 *
 * No DOM; Obsidian's app is read only through the shapes below.
 */

import type { ShortcutTable } from "../model/shortcut-bindings";

/** A hotkey as Obsidian keeps it: `key`, or `code` ("KeyF") for some layouts. */
interface HostHotkey {
  modifiers?: readonly string[];
  key?: string;
  code?: string;
}

/** What the decision needs to know of Obsidian and of this device's shortcuts. */
export interface FindKeyHost {
  /** Obsidian's `hotkeyManager.customKeys`: what the user changed under Hotkeys, by command. */
  custom: unknown;
  /** Whether the command exists and would run with a notebook open. */
  runs(id: string): boolean;
  /** The user recorded Ctrl/⌘+F for a row under Settings › Shortcuts: FineNotes keeps it. */
  keptHere: boolean;
}

/** Obsidian's own find, which finds nothing in a notebook. */
const HOST_FIND = "editor:open-search";

interface HostCommand {
  callback?: unknown;
  checkCallback?: (checking: boolean) => unknown;
  editorCallback?: unknown;
  editorCheckCallback?: unknown;
}

/** Obsidian's side, read through what its typed API leaves out. */
export function findKeyHost(app: object, table: ShortcutTable): FindKeyHost {
  const host = app as {
    hotkeyManager?: { customKeys?: unknown };
    commands?: { findCommand?: (id: string) => HostCommand | undefined };
  };
  return {
    custom: host.hotkeyManager?.customKeys,
    runs: (id) => {
      const command = host.commands?.findCommand?.(id);
      if (!command) return false;
      // A notebook is no markdown editor: an editor command does nothing here.
      if (command.checkCallback) {
        try {
          return command.checkCallback(true) === true;
        } catch {
          return false;
        }
      }
      return typeof command.callback === "function";
    },
    keptHere: table.rows.some(
      (row) =>
        row.customized &&
        row.inputs.some(
          (input) =>
            input.type === "key" &&
            input.key.toLowerCase() === "f" &&
            input.mods.length === 1 &&
            input.mods[0] === "Mod",
        ),
    ),
  };
}

function isF(hotkey: HostHotkey): boolean {
  return hotkey.key?.toLowerCase() === "f" || hotkey.code === "KeyF";
}

/** Whether the press is Ctrl+F or ⌘F and the user put that key on a command that runs here. */
export function findKeyIsHosts(
  press: { key: string; ctrlKey: boolean; metaKey: boolean; altKey: boolean; shiftKey: boolean },
  host: FindKeyHost,
): boolean {
  if (press.key.toLowerCase() !== "f" || press.altKey || press.shiftKey) return false;
  if (!press.ctrlKey && !press.metaKey) return false;
  if (host.keptHere) return false;
  const custom = host.custom;
  if (typeof custom !== "object" || custom === null) return false;
  const held = ["Mod", press.metaKey ? "Meta" : "Ctrl"];
  return Object.entries(custom as Record<string, unknown>).some(
    ([id, keys]) =>
      id !== HOST_FIND &&
      Array.isArray(keys) &&
      (keys as (HostHotkey | null)[]).some(
        (hotkey) =>
          hotkey !== null &&
          typeof hotkey === "object" &&
          isF(hotkey) &&
          hotkey.modifiers?.length === 1 &&
          held.includes(hotkey.modifiers[0]),
      ) &&
      host.runs(id),
  );
}
