import { describe, expect, it } from "vitest";
import {
  ANNOUNCEMENTS,
  type HomeCardSettings,
  closeHomeCard,
  homeCardOf,
  pendingAnnouncement,
} from "../../src/model/home-card";
import { EARLIEST_NEWS, homeCardKind, homeCardShown } from "../../src/model/tips";

describe("where Home's card shows", () => {
  it("shows an update's news in whichever folder Home has open, as the rail reopens the last one", () => {
    // 3.0.0 on the iPad: Home reopened in a folder and the update's card never appeared.
    expect(homeCardShown("", "Miscellaneous", "news")).toBe(true);
    expect(homeCardShown("", "", "news")).toBe(true);
  });

  it("keeps the Simple look offer at the top level", () => {
    expect(homeCardShown("", "", "simple")).toBe(true);
    expect(homeCardShown("", "Miscellaneous", "simple")).toBe(false);
  });

  it("shows an announcement in any folder too", () => {
    expect(homeCardShown("", "Miscellaneous", "announcement")).toBe(true);
  });

  it("does not sit over search results, and shows nothing without a card", () => {
    expect(homeCardShown("mitosis", "", "news")).toBe(false);
    expect(homeCardShown("   ", "", "news")).toBe(true);
    expect(homeCardShown("", "", null)).toBe(false);
  });

  it("an update's news comes before the Simple look offer", () => {
    expect(homeCardKind(true, true, true)).toBe("news");
    expect(homeCardKind(false, false, true)).toBe("simple");
    expect(homeCardKind(false, false, false)).toBeNull();
  });
});

const settings = (over: Partial<HomeCardSettings> = {}): HomeCardSettings => ({
  newsSince: "",
  sponsorsSince: "",
  announcementsClosed: [],
  simpleLook: false,
  simpleLookHinted: true,
  ...over,
});

describe("announcements on Home", () => {
  it("wait for the update's news, and come before the Simple look offer", () => {
    const mine = settings({ newsSince: EARLIEST_NEWS, simpleLookHinted: false });
    expect(homeCardOf(mine, "99.0.0", false)?.kind).toBe("news");
    closeHomeCard(mine, "news");
    expect(homeCardOf(mine, "99.0.0", false)?.kind).toBe("announcement");
    closeHomeCard(mine, "announcement");
    expect(homeCardOf(mine, "99.0.0", false)?.kind).toBe("simple");
    closeHomeCard(mine, "simple");
    expect(homeCardOf(mine, "99.0.0", false)).toBeNull();
  });

  it("once closed, never come back, not even when the news is shown again", () => {
    const mine = settings();
    closeHomeCard(mine, "announcement");
    mine.newsSince = EARLIEST_NEWS;
    closeHomeCard(mine, "news");
    expect(homeCardOf(mine, "99.0.0", false)).toBeNull();
  });

  it("leave the iPad app out on Android", () => {
    expect(homeCardOf(settings(), "99.0.0", true)).toBeNull();
    expect(pendingAnnouncement([], false)?.id).toBe("notesome-beta");
  });

  it("each have an id of their own and a secure address", () => {
    const ids = ANNOUNCEMENTS.map((a) => a.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const a of ANNOUNCEMENTS) expect(a.url.startsWith("https://")).toBe(true);
  });
});
