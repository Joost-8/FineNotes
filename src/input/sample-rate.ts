/**
 * How often the pen is really sampled, learned from its strokes, and whether
 * that is too seldom for a stroke to be stored as it came.
 *
 * Where the browser hands over every sample the pen took between two events
 * (`getCoalescedEvents`), FineNotes stores them as they are. That assumes the
 * pen is sampled often: a Pencil at 240 Hz. A Viwoods AiPaper Mini's Wacom
 * pen reached Obsidian's WebView about 70 times a second, one sample an
 * event (its shape diagnostics, 2026-12-11), so fast writing kept points up
 * to ~33 page px apart and its curves were drawn as straight pieces. There the
 * stroke is filled in between its samples, as it is where no coalesced
 * samples come at all (`StrokeBuilderOptions.densify`).
 *
 * The rate is read from the gaps between a stroke's consecutive samples, not
 * from its length over its sample count: the pen held still mid-stroke sends
 * nothing, and that pause is not a slow pen.
 *
 * PURE: no DOM, no Obsidian.
 */

/** Below this many samples a second a pen is sparse, Hz. A Pencil sends 120 to 240. */
export const SPARSE_RATE_HZ = 100;

/** A gap longer than this is the pen pausing, not its sampling, ms. */
export const PAUSE_GAP_MS = 50;

/** A stroke with fewer gaps than this says too little to count. */
export const MIN_GAPS = 8;

/** How many strokes the rate is read over. */
export const STROKES_KEPT = 5;

/** How many strokes must have counted before the rate is believed. */
export const STROKES_NEEDED = 3;

function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

export class PenSampleRate {
  /** The median sample gap of each recent stroke that counted, ms, oldest first. */
  private readonly strokes: number[] = [];
  /** The open stroke's sample gaps, ms; null between strokes. */
  private gaps: number[] | null = null;
  private lastT: number | null = null;

  /** A pen stroke began with a sample at `t` (ms); any stroke still open is dropped. */
  start(t: number | undefined): void {
    this.gaps = [];
    this.lastT = Number.isFinite(t) ? (t as number) : null;
  }

  /** The open stroke's next samples, by time stamp (ms). */
  add(times: ReadonlyArray<number | undefined>): void {
    const gaps = this.gaps;
    if (!gaps) return;
    for (const t of times) {
      if (t === undefined || !Number.isFinite(t)) continue;
      const last = this.lastT;
      this.lastT = t;
      if (last === null) continue;
      const gap = t - last;
      // Two samples at one time stamp, or a pause: neither is the sampling.
      if (gap > 0 && gap <= PAUSE_GAP_MS) gaps.push(gap);
    }
  }

  /** The open stroke ended (lifted or cancelled): it counts if it said enough. */
  end(): void {
    const gaps = this.gaps;
    this.gaps = null;
    this.lastT = null;
    if (!gaps || gaps.length < MIN_GAPS) return;
    this.strokes.push(median(gaps));
    if (this.strokes.length > STROKES_KEPT) this.strokes.shift();
  }

  /** The pen's samples a second over the recent strokes, or null before enough have counted. */
  get hz(): number | null {
    if (this.strokes.length < STROKES_NEEDED) return null;
    return 1000 / median(this.strokes);
  }

  /** Whether the pen is sampled too seldom for its strokes to be kept as they came. */
  get sparse(): boolean {
    const hz = this.hz;
    return hz !== null && hz < SPARSE_RATE_HZ;
  }
}

/**
 * Whether a stroke is filled in between its samples: always where the
 * browser has no coalesced samples (one sample a frame), and on Android
 * where the pen has proved sparse. Never on the iPad by rate: its Pencil is
 * never that slow, and its strokes stay exactly as they were.
 */
export function densifiesStroke(coalesced: boolean, android: boolean, sparse: boolean): boolean {
  return !coalesced || (android && sparse);
}
