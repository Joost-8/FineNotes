/**
 * The extension API's events (`extension-api.ts`): who listens, and
 * delivering to them safely. PURE: the host says when to deliver and where
 * errors go.
 *
 * - Delivery is never inside the call that emits: `later` (after the frame
 *   is drawn, in the view) runs it, so a listener never runs inside
 *   FineNotes' own work on an event.
 * - Every payload is frozen before any listener sees it.
 * - A listener that throws is reported once to `onError` and the others
 *   still hear the event.
 * - A listener removed before delivery is not called.
 * - A merged event (`emitLatest`) emitted again before its delivery is
 *   delivered once, with the latest payload: a scroll is one event, not one
 *   per frame.
 */

import type { ApiEvent, ApiEventMap, Unsubscribe } from "./extension-api";

type Listener<E extends ApiEvent> = (payload: ApiEventMap[E]) => void;

export interface ApiEventsHost {
  /** Run `deliver` soon, after the frame being drawn now. */
  later(deliver: () => void): void;
  /** A listener threw; reported once per listener. */
  onError(event: ApiEvent, error: unknown): void;
}

/** Freeze `value` and every plain object and array inside it. */
export function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === "object" && !Object.isFrozen(value)) {
    for (const inner of Object.values(value as object)) deepFreeze(inner);
    Object.freeze(value);
  }
  return value;
}

interface Entry {
  listener: (payload: unknown) => void;
  live: boolean;
  reported: boolean;
}

export class ApiEvents {
  private readonly listeners = new Map<ApiEvent, Entry[]>();
  private stopped = false;
  /** Merged events waiting for delivery, with their latest payload. */
  private readonly pending = new Map<ApiEvent, unknown>();

  constructor(private readonly host: ApiEventsHost) {}

  /** Listen for `event` until the returned function is called. */
  on<E extends ApiEvent>(event: E, listener: Listener<E>): Unsubscribe {
    const entry: Entry = {
      listener: listener as (payload: unknown) => void,
      live: !this.stopped,
      reported: false,
    };
    if (!entry.live) return () => undefined;
    const list = this.listeners.get(event) ?? [];
    list.push(entry);
    this.listeners.set(event, list);
    return () => {
      entry.live = false;
      const now = this.listeners.get(event);
      const at = now?.indexOf(entry) ?? -1;
      if (now && at >= 0) now.splice(at, 1);
    };
  }

  /** How many listen for `event`: nothing is scheduled where none do. */
  count(event: ApiEvent): number {
    return this.listeners.get(event)?.length ?? 0;
  }

  /** Deliver `payload` to `event`'s listeners, later. */
  emit<E extends ApiEvent>(event: E, payload: ApiEventMap[E]): void {
    if (this.stopped || this.count(event) === 0) return;
    const frozen = deepFreeze(payload);
    const entries = [...(this.listeners.get(event) ?? [])];
    this.host.later(() => this.deliver(event, entries, frozen));
  }

  /**
   * As {@link emit}, with the payload built at delivery by `build` (null: not
   * delivered), so the emitter does no work for it.
   */
  emitBuilt<E extends ApiEvent>(event: E, build: () => ApiEventMap[E] | null): void {
    if (this.stopped || this.count(event) === 0) return;
    const entries = [...(this.listeners.get(event) ?? [])];
    this.host.later(() => {
      if (this.stopped) return;
      const payload = build();
      if (payload !== null) this.deliver(event, entries, deepFreeze(payload));
    });
  }

  /** As {@link emit}, but one delivery for every emit before it, with the latest payload. */
  emitLatest<E extends ApiEvent>(event: E, payload: ApiEventMap[E]): void {
    if (this.stopped || this.count(event) === 0) return;
    const waiting = this.pending.has(event);
    this.pending.set(event, deepFreeze(payload));
    if (waiting) return;
    this.host.later(() => {
      const latest = this.pending.get(event);
      this.pending.delete(event);
      if (this.stopped) return;
      this.deliver(event, [...(this.listeners.get(event) ?? [])], latest);
    });
  }

  /** Deliver `payload` now, and stop: no event is delivered after it ("unload"). */
  emitNowAndStop<E extends ApiEvent>(event: E, payload: ApiEventMap[E]): void {
    if (this.stopped) return;
    const entries = [...(this.listeners.get(event) ?? [])];
    this.stopped = true;
    this.pending.clear();
    this.deliver(event, entries, deepFreeze(payload));
    for (const list of this.listeners.values()) for (const entry of list) entry.live = false;
    this.listeners.clear();
  }

  private deliver(event: ApiEvent, entries: Entry[], payload: unknown): void {
    for (const entry of entries) {
      if (!entry.live) continue;
      try {
        entry.listener(payload);
      } catch (error) {
        if (!entry.reported) {
          entry.reported = true;
          this.host.onError(event, error);
        }
      }
    }
  }
}
