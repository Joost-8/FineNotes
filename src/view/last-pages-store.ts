/** This device's map of where each notebook was left (`model/last-page`), in vault-scoped local storage. */

import type { App } from "obsidian";
import { LAST_PAGES_KEY, type LastPages, parseLastPages } from "../model/last-page";

export function loadLastPages(app: App): LastPages {
  const raw: unknown = app.loadLocalStorage(LAST_PAGES_KEY);
  if (typeof raw !== "string") return parseLastPages(null);
  try {
    return parseLastPages(JSON.parse(raw));
  } catch {
    return parseLastPages(null);
  }
}

export function saveLastPages(app: App, map: LastPages): void {
  app.saveLocalStorage(LAST_PAGES_KEY, JSON.stringify(map));
}
