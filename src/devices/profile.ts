/**
 * Device profiles: how FineNotes draws and moves for the screen in hand.
 * PURE: no DOM, no Obsidian.
 *
 * The rest of the plugin never names a device. It reads a {@link DeviceTraits}
 * (still pages, no drawing ahead of the pen, the panel's greys), and this
 * folder decides which traits a device gets. A new device is one file beside
 * this one, with its tests, listed in `index.ts`: see CONTRIBUTING.md,
 * "Device support and extensions".
 */

/** What FineNotes does differently for a kind of screen. */
export interface DeviceTraits {
  /**
   * Nothing moves the page but a finger: no fling after a lift, and a snap,
   * glide, spring back or zoom lands at once (`canvas/scroll-physics.ts`,
   * `KineticScroller.still`). Each frame of a movement is a slow redraw that
   * leaves ghosts on an e-ink panel.
   */
  stillMotion: boolean;
  /**
   * The pen's predicted samples may be drawn ahead of the stroke, where the
   * Draw ahead of the pen setting asks for it. Off on e-ink: the tail drawn
   * and taken away every frame ghosts there.
   */
  drawAhead: boolean;
  /**
   * The renderer draws for a panel: the wet layer stays shown between
   * strokes, the desk is one of the panel's 16 greys and each page has a
   * crisp line instead of a soft shadow (`canvas/eink-paper.ts`).
   */
  panelPaper: boolean;
  /** A scribble about to erase is warned in grey or black, not red (`ink/scribble-preview.ts`). */
  greyWarnings: boolean;
}

/** Every screen that is not e-ink: FineNotes as it always was. */
export const NORMAL_TRAITS: Readonly<DeviceTraits> = Object.freeze({
  stillMotion: false,
  drawAhead: true,
  panelPaper: false,
  greyWarnings: false,
});

/** Any e-ink screen, known by its model or switched on by hand (Settings › Writing › E-ink screen). */
export const EINK_TRAITS: Readonly<DeviceTraits> = Object.freeze({
  stillMotion: true,
  drawAhead: false,
  panelPaper: true,
  greyWarnings: true,
});

/** One family of devices FineNotes knows by its model name. */
export interface DeviceProfile {
  /** Stable id, reported in Copy shape diagnostics. */
  readonly id: string;
  /** The family's name as people know it. */
  readonly name: string;
  /**
   * The GitHub login of who keeps this profile right, on a device they own:
   * a change to the file is checked with them before it is merged.
   */
  readonly maintainer: string;
  /** The kind of screen: "eink" turns Auto of the E-ink screen setting on. */
  readonly screen: "eink" | "lcd";
  /** Whether `model` (Android's `Build.MODEL`, trimmed and in lower case) is this family. */
  matches(model: string): boolean;
  /**
   * Where this family differs from its screen's traits. Applied only while
   * FineNotes draws for that kind of screen, so switching E-ink screen off
   * on an e-ink device gives the normal traits.
   */
  readonly traits?: Partial<DeviceTraits>;
}

/** A model name as the profiles compare it: trimmed, in lower case; "" for none. */
export function modelKey(model: string | null | undefined): string {
  return (model ?? "").trim().toLowerCase();
}

/** The first of `profiles` that `model` belongs to, or null. */
export function findProfile(
  profiles: readonly DeviceProfile[],
  model: string | null | undefined,
): DeviceProfile | null {
  const key = modelKey(model);
  if (key === "") return null;
  return profiles.find((profile) => profile.matches(key)) ?? null;
}

/**
 * The traits FineNotes draws with: the e-ink ones while it draws for e-ink,
 * the normal ones otherwise, and on top the device's own, where its screen
 * is the kind being drawn for. Always a fresh, frozen object.
 */
export function traitsFor(eink: boolean, profile: DeviceProfile | null): Readonly<DeviceTraits> {
  const base = eink ? EINK_TRAITS : NORMAL_TRAITS;
  const own = profile !== null && (profile.screen === "eink") === eink ? profile.traits : undefined;
  return Object.freeze({ ...base, ...own });
}
