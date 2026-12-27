/**
 * The yes that Ask AI on Home needs before it reads the whole vault. "Ask AI
 * can read" is about the notebook that is open and keeps to its folder unless
 * the user chose the whole vault, and the plugin's one-time consent is about
 * what one sends oneself: neither says that all notebooks may be read. So
 * Home asks once itself, for the cloud services and for a server of the
 * user's own apart, as that consent does. A yes here counts for Home alone.
 */

import type { App } from "obsidian";
import { t } from "../i18n/translate";
import { type AiVendorConfig, targetLabel } from "../recognition/ai-client";
import { VENDORS } from "../recognition/llm-request";
import type { GoodObsidianSettings } from "../settings-data";
import { ConfirmModal } from "../ui/confirm-modal";

type HomeConsents = Pick<GoodObsidianSettings, "homeCloudConsentGiven" | "homeCustomConsentGiven">;

const keyFor = (vendor: AiVendorConfig["vendor"]): keyof HomeConsents =>
  VENDORS[vendor].userEndpoint ? "homeCustomConsentGiven" : "homeCloudConsentGiven";

/** Whether the user agreed that Home reads the whole vault for `vendor`'s kind of service. */
export function homeReadAgreed(settings: HomeConsents, vendor: AiVendorConfig["vendor"]): boolean {
  return settings[keyFor(vendor)] === true;
}

/** Asks for that yes unless it was given; false: nothing may be read or sent. */
export async function agreeHomeRead(
  plugin: { app: App; settings: HomeConsents; saveSettings: () => Promise<void> },
  config: AiVendorConfig,
): Promise<boolean> {
  if (homeReadAgreed(plugin.settings, config.vendor)) return true;
  const key = keyFor(config.vendor);
  const yes = await ConfirmModal.confirm(plugin.app, {
    title: t("ai.ask.homeReadTitle"),
    message: t(
      key === "homeCustomConsentGiven" ? "ai.ask.homeReadCustom" : "ai.ask.homeReadCloud",
      { target: targetLabel(config) },
    ),
    cta: t("ai.ask.homeReadYes"),
  });
  if (!yes) return false;
  plugin.settings[key] = true;
  await plugin.saveSettings();
  return true;
}
