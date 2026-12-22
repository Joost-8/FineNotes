/**
 * What Home's one card holds, and what closing it settles. PURE.
 *
 * One card at a time: an update's news, then a word from us (an
 * announcement), then the Simple look offer. Closing one lets the next in.
 *
 * Announcements are built into the release and never fetched: the directory's
 * policies forbid "dynamic ads that are loaded over the internet", and allow
 * a static one only inside the plugin's own interface and named in the README
 * ("Privacy and network use"). Keep both true when adding one.
 */

import type { TextKey } from "../i18n/translate";
import { type SponsorThanks, sponsorThanks } from "./sponsors";
import {
  type HomeCardKind,
  type Tip,
  highlightsSince,
  homeCardKind,
  latestHighlighted,
  simpleOfferDue,
} from "./tips";

export interface Announcement {
  /** Kept in the settings once closed, so it never comes back: never reuse one. */
  id: string;
  icon: string;
  title: TextKey;
  body: TextKey;
  action: TextKey;
  url: string;
  /** Left out where it is of no use: an iPad app, on an Android device. */
  onAndroid: boolean;
}

/** Newest first; the first one not closed yet shows. */
export const ANNOUNCEMENTS: readonly Announcement[] = [
  {
    id: "notesome-beta",
    icon: "tablet",
    title: "notebooks.home.notesome.title",
    body: "notebooks.home.notesome.body",
    action: "notebooks.home.notesome.action",
    url: "https://finenotes.app/notesome/?from=obsidian&campaign=home-card",
    onAndroid: false,
  },
];

export type HomeCard =
  | { kind: "news"; version: string; tips: readonly Tip[]; sponsors: SponsorThanks | null }
  | { kind: "announcement"; announcement: Announcement }
  | { kind: "simple" };

/** The settings the card reads and closing it writes. */
export interface HomeCardSettings {
  newsSince: string;
  sponsorsSince: string;
  announcementsClosed: string[];
  simpleLook: boolean;
  simpleLookHinted: boolean;
}

/** The announcement still to be shown on this device, or null. */
export function pendingAnnouncement(
  closed: readonly string[],
  android: boolean,
  all: readonly Announcement[] = ANNOUNCEMENTS,
): Announcement | null {
  return all.find((a) => !closed.includes(a.id) && (a.onAndroid || !android)) ?? null;
}

/** What Home's one card shows now, or null. */
export function homeCardOf(
  settings: HomeCardSettings,
  version: string,
  android: boolean,
): HomeCard | null {
  const tips = highlightsSince(settings.newsSince, version);
  // New sponsors are news too: thanked on the card even in a release with no pictures.
  const sponsors = sponsorThanks(settings.sponsorsSince, version);
  const announcement = pendingAnnouncement(settings.announcementsClosed, android);
  const hasNews = tips.length > 0 || sponsors !== null;
  const kind = homeCardKind(hasNews, announcement !== null, simpleOfferDue(settings));
  if (kind === "news") {
    const shown = tips.length > 0 ? latestHighlighted(settings.newsSince, version) : null;
    return { kind, tips, sponsors, version: shown ?? version };
  }
  if (kind === "announcement" && announcement) return { kind, announcement };
  return kind === "simple" ? { kind } : null;
}

/** The card was closed, or its button used: it is settled, on every device. */
export function closeHomeCard(settings: HomeCardSettings, kind: HomeCardKind): void {
  if (kind === "news") {
    settings.newsSince = "";
    settings.sponsorsSince = "";
  } else if (kind === "announcement") {
    settings.announcementsClosed = ANNOUNCEMENTS.map((a) => a.id);
  } else settings.simpleLookHinted = true;
}
