/**
 * Ctrl+F (⌘F) searches the notebook (discussion #400), unless the user gave
 * that key to one of Obsidian's commands under Settings › Hotkeys: the
 * notebook's keys come before Obsidian's, so it would never be reached.
 *
 * PURE: no DOM, no Obsidian.
 */

/** A hotkey as Obsidian keeps it. */
interface HostHotkey {
  modifiers?: readonly string[];
  key?: string;
}

/** What the user changed under Hotkeys, by command: Obsidian's typed API leaves it out. */
export function customHotkeys(app: object): unknown {
  return (app as { hotkeyManager?: { customKeys?: unknown } }).hotkeyManager?.customKeys;
}

/** Obsidian's own find, which finds nothing in a notebook. */
const HOST_FIND = "editor:open-search";

/**
 * Whether the press is Ctrl+F or ⌘F and the user put that key on a command.
 * `custom` is Obsidian's `hotkeyManager.customKeys`: what the user changed
 * under Hotkeys, by command; anything else there means no.
 */
export function findKeyIsHosts(
  press: { key: string; ctrlKey: boolean; metaKey: boolean; altKey: boolean; shiftKey: boolean },
  custom: unknown,
): boolean {
  if (press.key.toLowerCase() !== "f" || press.altKey || press.shiftKey) return false;
  if (!press.ctrlKey && !press.metaKey) return false;
  if (typeof custom !== "object" || custom === null) return false;
  const held = ["Mod", press.metaKey ? "Meta" : "Ctrl"];
  return Object.entries(custom as Record<string, unknown>).some(
    ([id, keys]) =>
      id !== HOST_FIND &&
      Array.isArray(keys) &&
      (keys as (HostHotkey | null)[]).some(
        (hotkey) =>
          hotkey?.key?.toLowerCase() === "f" &&
          hotkey.modifiers?.length === 1 &&
          held.includes(hotkey.modifiers[0]),
      ),
  );
}
