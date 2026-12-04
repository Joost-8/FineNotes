import { describe, expect, it, vi } from "vitest";
import { NOTICE_MIN_MS, hideDelay, showWritingNotice } from "../../src/view/writing-notice";

/** A pill that records what it shows, and a clock run by hand. */
function rig(off = false) {
  const pill = {
    shown: null as null | {
      text: string;
      dismiss: () => void;
      action?: { label: string; run: () => void };
    },
    hidden: 0,
    showTextHint(
      text: string,
      dismiss: () => void,
      _onShow?: () => void,
      action?: { label: string; run: () => void },
    ) {
      this.shown = { text, dismiss, action };
    },
    hideTextHint(onlyFor?: () => void) {
      if (onlyFor && this.shown?.dismiss !== onlyFor) return;
      this.hidden++;
      this.shown = null;
    },
  };
  const host = { off: () => off, turnOff: vi.fn() };
  let now = 0;
  const due: { at: number; run: () => void }[] = [];
  const clock = {
    now: () => now,
    later: (run: () => void, ms: number) => void due.push({ at: now + ms, run }),
  };
  const advance = (ms: number) => {
    now += ms;
    for (const d of due.splice(0)) {
      if (d.at <= now) d.run();
      else due.push(d);
    }
  };
  return { pill, host, clock, advance };
}

describe("hideDelay", () => {
  it("keeps the notice up for its shortest time, then lets it go at once", () => {
    expect(hideDelay(100, 100)).toBe(NOTICE_MIN_MS);
    expect(hideDelay(100, 100 + NOTICE_MIN_MS + 5)).toBe(0);
  });
});

describe("the writing notice", () => {
  it("says it writes in the writer's style, with Don't show again", () => {
    const { pill, host, clock } = rig();
    showWritingNotice(pill, host, clock);
    expect(pill.shown?.text).toBe("Writing it in your style…");
    expect(pill.shown?.action?.label).toBe("Don't show again");
  });

  it("goes when the rewrite ends, but not before its shortest time", () => {
    const { pill, host, clock, advance } = rig();
    const hide = showWritingNotice(pill, host, clock);
    advance(300);
    hide();
    expect(pill.hidden).toBe(0);
    advance(NOTICE_MIN_MS);
    expect(pill.hidden).toBe(1);
  });

  it("Don't show again turns it off, and the end then hides nothing else", () => {
    const { pill, host, clock, advance } = rig();
    const hide = showWritingNotice(pill, host, clock);
    pill.shown?.action?.run();
    expect(host.turnOff).toHaveBeenCalledTimes(1);
    hide();
    advance(NOTICE_MIN_MS * 2);
    expect(pill.hidden).toBe(0);
  });

  it("takes away only itself: a hint that took the pill since stays", () => {
    const { pill, host, clock, advance } = rig();
    const hide = showWritingNotice(pill, host, clock);
    pill.showTextHint("Tap to type", () => {});
    hide();
    advance(NOTICE_MIN_MS * 2);
    expect(pill.hidden).toBe(0);
    expect(pill.shown?.text).toBe("Tap to type");
  });

  it("a second rewrite's notice outlives the first one's end", () => {
    const { pill, host, clock, advance } = rig();
    const hideA = showWritingNotice(pill, host, clock);
    const hideB = showWritingNotice(pill, host, clock);
    hideA();
    advance(NOTICE_MIN_MS * 2);
    expect(pill.shown).not.toBeNull();
    hideB();
    advance(NOTICE_MIN_MS * 2);
    expect(pill.shown).toBeNull();
  });

  it("shows nothing once turned off", () => {
    const { pill, host, clock } = rig(true);
    showWritingNotice(pill, host, clock)();
    expect(pill.shown).toBeNull();
  });
});
