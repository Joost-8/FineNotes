/** The settings Ask AI may change (`ask-app-settings.ts`), read and written through the plugin. */

import { t } from "../i18n/translate";
import type GoodObsidianPlugin from "../main";
import { lookPaletteNames, lookPaletteOf, lookStyleNames, lookStyleOf } from "../model/look";
import type { AskSetting } from "../recognition/ask-app-settings";
import { fingerTapNames } from "./finger-tap-names";

/** What `setting` is on now, as one of its values. */
export function settingNow(plugin: GoodObsidianPlugin, setting: AskSetting): string {
  const { settings } = plugin;
  switch (setting.id) {
    case "lookStyle":
      return lookStyleOf(settings.lookStyle);
    case "lookPalette":
      return lookPaletteOf(settings.lookPalette);
    case "pageAppearance":
    case "twoFingerTap":
    case "twoFingerDoubleTap":
      return settings[setting.id];
    default:
      return plugin.featureHost().settingOn(setting.id) ? "on" : "off";
  }
}

/** Change it, as its own row in the settings tab does. */
export async function changeSetting(
  plugin: GoodObsidianPlugin,
  setting: AskSetting,
  value: string,
): Promise<void> {
  if (setting.id === "lookStyle") await plugin.setLook(value, undefined, false);
  else if (setting.id === "lookPalette") await plugin.setLook(undefined, value, false);
  else await plugin.featureHost().setSetting(setting.id, setting.values ? value : value === "on");
}

/** A value as the settings tab names it. */
export function settingValueName(setting: AskSetting, value: string): string {
  const names = (): Partial<Record<string, string>> => {
    switch (setting.id) {
      case "lookStyle":
        return lookStyleNames();
      case "lookPalette":
        return lookPaletteNames();
      case "pageAppearance":
        return {
          light: t("settings.pageAppearance.light"),
          dark: t("settings.pageAppearance.dark"),
          system: t("settings.pageAppearance.system"),
        };
      case "twoFingerTap":
      case "twoFingerDoubleTap":
        return fingerTapNames();
      default:
        return { on: t("common.on"), off: t("common.off") };
    }
  };
  return names()[value] ?? value;
}
