/**
 * FineNotes' line to FineNotes Viwoods Companion (`fast-ink.ts` says what
 * it is for): whether the companion is there, and keeping it told where
 * to draw preview ink, without a word more than needed.
 *
 * Protocol 1, HTTP on 127.0.0.1 (the companion's own README has it all):
 * `GET /v1/hello` says who is there; `POST /v1/state` says where and how
 * to draw, and must be said again within {@link STATE_TTL_MS} or the
 * companion stops by itself (Obsidian closed, crashed, or another app in
 * front); `POST /v1/clear` takes a stroke's preview off; `POST /v1/off`
 * stops it.
 *
 * Any failure counts the companion gone until the next {@link probe}: a
 * device without it costs one refused connection per probe, nothing more.
 *
 * PURE: the transport and the clock are given; no DOM, no Obsidian.
 */

import { PREVIEW_OFF, type PreviewState, type ScreenRect, samePreviewState } from "./fast-ink";

/** The companion's name in its hello. */
export const COMPANION_APP = "finenotes-viwoods-companion";

/** The protocol this FineNotes speaks. */
export const COMPANION_PROTOCOL = 1;

/** How long the companion keeps drawing on one state without hearing again, ms. */
export const STATE_TTL_MS = 4000;

/** How often an unchanged state is said again, ms: well within {@link STATE_TTL_MS}. */
export const STATE_REFRESH_MS = 1500;

/** How the link reaches the companion: JSON in and out; a rejection is a failure. */
export interface ViwoodsTransport {
  get(path: string): Promise<unknown>;
  post(path: string, body: unknown): Promise<unknown>;
}

/** Whether the companion was found: not asked yet, not there, or there. */
export type ViwoodsPresence = "unknown" | "absent" | "present";

/** The companion's version, when `hello` is from a companion this FineNotes can talk to. */
export function companionVersion(hello: unknown): string | null {
  if (typeof hello !== "object" || hello === null) return null;
  const h = hello as Record<string, unknown>;
  if (h.app !== COMPANION_APP || h.protocol !== COMPANION_PROTOCOL || h.ready !== true) return null;
  return typeof h.version === "string" ? h.version : "";
}

export class ViwoodsLink {
  private found: ViwoodsPresence = "unknown";
  private version: string | null = null;
  /** The state as last sent, and when. */
  private sent: PreviewState = PREVIEW_OFF;
  private sentAt = Number.NEGATIVE_INFINITY;
  private probing: Promise<boolean> | null = null;
  private readonly counts = { states: 0, clears: 0, failures: 0 };

  constructor(
    private readonly transport: ViwoodsTransport,
    private readonly now: () => number,
  ) {}

  /** Whether the companion was found, and has not failed since. */
  get present(): boolean {
    return this.found === "present";
  }

  /** Ask whether the companion is there; one question at a time. */
  probe(): Promise<boolean> {
    this.probing ??= this.transport
      .get("/v1/hello")
      .then(
        (hello) => companionVersion(hello),
        () => null,
      )
      .then((version) => {
        this.probing = null;
        this.version = version;
        this.found = version === null ? "absent" : "present";
        // Whatever it was told before is gone with it, or never was.
        this.sent = PREVIEW_OFF;
        this.sentAt = Number.NEGATIVE_INFINITY;
        return version !== null;
      });
    return this.probing;
  }

  /**
   * Tell the companion where and how to draw now: at once when that
   * changed, else again only as {@link STATE_REFRESH_MS} comes round, so
   * it does not run out. Off is said once.
   */
  update(state: PreviewState): void {
    if (!this.present) return;
    const same = samePreviewState(state, this.sent);
    const off = state.regions.length === 0;
    if (same && (off || this.now() - this.sentAt < STATE_REFRESH_MS)) return;
    this.sent = state;
    this.sentAt = this.now();
    this.counts.states++;
    if (off) {
      this.send("/v1/off", {});
      return;
    }
    this.send("/v1/state", {
      regions: state.regions,
      color: state.color,
      width: state.width,
      ttl: STATE_TTL_MS,
    });
  }

  /** Take the preview off within `rect` (screen px): its stroke is painted. */
  clear(rect: ScreenRect): void {
    if (!this.present) return;
    this.counts.clears++;
    this.send("/v1/clear", { rects: [rect] });
  }

  /** Stop the preview now. */
  off(): void {
    this.update(PREVIEW_OFF);
  }

  /** For the diagnostics export. */
  report(): {
    companion: ViwoodsPresence;
    version: string | null;
    drawing: boolean;
    states: number;
    clears: number;
    failures: number;
  } {
    return {
      companion: this.found,
      version: this.version,
      drawing: this.present && this.sent.regions.length > 0,
      ...this.counts,
    };
  }

  private send(path: string, body: unknown): void {
    this.transport.post(path, body).catch(() => {
      this.counts.failures++;
      this.found = "absent";
      this.sent = PREVIEW_OFF;
    });
  }
}
