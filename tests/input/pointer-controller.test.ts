/**
 * `src/input/pointer-controller.ts`, driven with stand-in events.
 *
 * The controller only runs for real on an iPad, where nothing can be
 * attached to it. These tests record, as one ordered log, every callback it
 * makes for a scenario, so a rewrite has to reproduce the same sequence. The
 * element is a stand-in with the five methods the controller uses; pointer
 * capture is only recorded (a real `setPointerCapture` throws for a
 * synthetic pointer id), and releasing a pointer that is not captured
 * throws, as it can on the device once WebKit has forgotten the pointer.
 */

import { describe, expect, it } from "vitest";
import { altitudeOf } from "../../src/ink/tilt";
import {
  isOnDevicePixel,
  isWholePixel,
  PointerController,
  type PointerControllerCallbacks,
  type PointerDebugRecord,
  type PointerSample,
  type PressRoute,
} from "../../src/input/pointer-controller";
import { FINGER_JOIN_MS } from "../../src/input/finger-draw";
import { MENU_AFTER_LIFT_MS } from "../../src/input/stylus-click";

type Listener = (event: unknown) => void;

class StandInElement {
  readonly listeners = new Map<string, Listener>();
  readonly captured = new Set<number>();

  addEventListener(type: string, listener: Listener): void {
    this.listeners.set(type, listener);
  }

  removeEventListener(type: string, listener: Listener): void {
    if (this.listeners.get(type) === listener) this.listeners.delete(type);
  }

  setPointerCapture(id: number): void {
    this.captured.add(id);
  }

  hasPointerCapture(id: number): boolean {
    return this.captured.has(id);
  }

  releasePointerCapture(id: number): void {
    if (!this.captured.delete(id)) throw new Error(`released pointer ${id}, never captured`);
  }
}

interface Contact {
  x: number;
  y: number;
  t?: number;
  pressure?: number;
  tiltX?: number;
  tiltY?: number;
  /** The contact's size, CSS px; left out, the event has none (as WebKit reports 1). */
  width?: number;
  height?: number;
  /** The mouse button pressed (2 is the right one); left out, the main one. */
  button?: number;
  /** Every button held, as a bit set (1 contact, 2 a pen's barrel); left out, none. */
  buttons?: number;
  /** Samples `getCoalescedEvents()` returns; `undefined` leaves the method out. */
  coalesced?: Contact[];
  /** Samples `getPredictedEvents()` returns; `undefined` leaves the method out. */
  predicted?: Contact[];
}

interface StandInEvent {
  pointerId: number;
  pointerType: string;
  clientX: number;
  clientY: number;
  pressure: number;
  tiltX: number;
  tiltY: number;
  timeStamp: number;
  width: number;
  height: number;
  button: number;
  buttons: number;
  prevented: boolean;
  preventDefault(): void;
  getCoalescedEvents?: () => StandInEvent[];
  getPredictedEvents?: () => StandInEvent[];
}

function eventFor(id: number, pointerType: string, c: Contact): StandInEvent {
  const event: StandInEvent = {
    pointerId: id,
    pointerType,
    clientX: c.x,
    clientY: c.y,
    pressure: c.pressure ?? 0.5,
    tiltX: c.tiltX ?? 0,
    tiltY: c.tiltY ?? 0,
    timeStamp: c.t ?? 0,
    width: c.width ?? 1,
    height: c.height ?? 1,
    button: c.button ?? 0,
    buttons: c.buttons ?? 0,
    prevented: false,
    preventDefault() {
      event.prevented = true;
    },
  };
  const { coalesced, predicted } = c;
  if (coalesced)
    event.getCoalescedEvents = () => coalesced.map((s) => eventFor(id, pointerType, s));
  if (predicted)
    event.getPredictedEvents = () => predicted.map((s) => eventFor(id, pointerType, s));
  return event;
}

/** Client px to the surface's own space: an offset, so a mapped value is recognisable. */
const toSurface = (x: number, y: number): { x: number; y: number } => ({
  x: x + 1000,
  y: y + 2000,
});

const show = (s: PointerSample): string =>
  `${s.x},${s.y} p=${s.pressure} tilt=${s.tiltX},${s.tiltY}`;

type Phase = "pointerdown" | "pointermove" | "pointerup" | "pointercancel";

class Rig {
  readonly el = new StandInElement();
  readonly log: string[] = [];
  readonly records: PointerDebugRecord[] = [];
  readonly samples: PointerSample[] = [];
  readonly controller: PointerController;
  /** Space held down (FineNotes#7). */
  readonly hand = { held: false };
  /** Stylus-only mode on (the toolbar's switch). */
  readonly onlyStylus = { on: false };
  /** Fingers draw (the Pencil is away); a pen event turns it off, as the plugin does. */
  readonly fingerDraw = { on: false };
  /** "Draw ahead of the pen" on (FineNotes#287). */
  readonly predictInk = { on: false };

  /** `pixelRatio`: the screen's, handed to the controller; absent, it reads the element's window. */
  constructor(only?: "required", pixelRatio?: number) {
    const log = this.log;
    const required: PointerControllerCallbacks = {
      onStart: (s) => {
        this.samples.push(s);
        log.push(`start ${show(s)}`);
      },
      onMove: (c) => log.push(`move [${c.map(show).join(" | ")}]`),
      onEnd: (s) => {
        this.samples.push(s);
        log.push(`end ${show(s)}`);
      },
      onCancel: () => log.push("cancel"),
    };
    const callbacks: PointerControllerCallbacks =
      only === "required"
        ? required
        : {
            ...required,
            onPanStart: (x, y, t) => log.push(`panStart ${x},${y} t=${t}`),
            onPanMove: (x, y, t) => log.push(`panMove ${x},${y} t=${t}`),
            onPanEnd: (t) => log.push(`panEnd t=${t}`),
            onPanCancel: () => log.push("panCancel"),
            onPinchStart: (x, y) => log.push(`pinchStart ${x},${y}`),
            onPinch: (i) => log.push(`pinch x${i.scaleFactor} at ${i.centerX},${i.centerY}`),
            onPinchEnd: () => log.push("pinchEnd"),
            onMultiTap: (fingers) => log.push(`doubleTap ${fingers}`),
            onPredict: (p, t) => log.push(`predict [${p.map(show).join(" | ")}] t=${t}`),
            onPenReturned: () => {
              log.push("penReturned");
              this.fingerDraw.on = false;
            },
            onDebug: (r) => {
              this.records.push(r);
              log.push(
                `debug ${r.type} ${r.pointerType}#${r.pointerId} p=${r.pressure} c=${r.coalesced} t=${r.timeStamp}`,
              );
            },
          };
    this.controller = new PointerController(
      this.el as unknown as HTMLElement,
      toSurface,
      callbacks,
      {
        handHeld: () => this.hand.held,
        route: () => "draw",
        onlyStylus: () => this.onlyStylus.on,
        fingerDraws: () => this.fingerDraw.on,
        predictInk: () => this.predictInk.on,
        ...(pixelRatio === undefined ? {} : { pixelRatio: () => pixelRatio }),
      },
    );
    this.controller.attach();
  }

  fire(phase: Phase, id: number, pointerType: string, c: Contact): StandInEvent {
    const event = eventFor(id, pointerType, c);
    this.el.listeners.get(phase)?.(event);
    return event;
  }

  pen(phase: Phase, id: number, c: Contact): StandInEvent {
    return this.fire(phase, id, "pen", c);
  }

  finger(phase: Phase, id: number, x: number, y: number, t: number): StandInEvent {
    return this.fire(phase, id, "touch", { x, y, t });
  }

  /** The callbacks made since the last call. */
  take(): string[] {
    return this.log.splice(0);
  }

  get captured(): number[] {
    return [...this.el.captured].sort((a, b) => a - b);
  }
}

describe("attaching", () => {
  it("listens for the pointer events, a pen leaving included, and detach stops listening", () => {
    const rig = new Rig();
    expect([...rig.el.listeners.keys()].sort()).toEqual([
      "pointercancel",
      "pointerdown",
      "pointerleave",
      "pointermove",
      "pointerup",
    ]);
    rig.controller.detach();
    expect(rig.el.listeners.size).toBe(0);
    rig.pen("pointerdown", 1, { x: 1, y: 1 });
    expect(rig.take()).toEqual([]);
  });
});

describe("a drawing pointer", () => {
  it("reports a stroke in surface space, with the HUD record before each callback", () => {
    const rig = new Rig();
    const down = rig.pen("pointerdown", 1, { x: 10, y: 20, t: 5, tiltX: 3, tiltY: 4 });
    expect(rig.take()).toEqual([
      "debug down pen#1 p=0.5 c=0 t=5",
      "start 1010,2020 p=0.5 tilt=3,4",
    ]);
    expect(down.prevented).toBe(true);
    expect(rig.captured).toEqual([1]);

    const move = rig.pen("pointermove", 1, {
      x: 30,
      y: 40,
      t: 6,
      pressure: 0.6,
      coalesced: [
        { x: 12, y: 22, pressure: 0.51 },
        { x: 20, y: 30, pressure: 0.55 },
        { x: 30, y: 40, pressure: 0.6 },
      ],
      predicted: [
        { x: 40, y: 50, pressure: 0.6 },
        { x: 50, y: 60, pressure: 0.6 },
      ],
    });
    expect(rig.take()).toEqual([
      "debug move pen#1 p=0.6 c=3 t=6",
      // The predicted samples are left out: drawn, they made the ink swing
      // (unless "Draw ahead of the pen" is on, "predicted samples" below).
      "move [1012,2022 p=0.51 tilt=0,0 | 1020,2030 p=0.55 tilt=0,0 | 1030,2040 p=0.6 tilt=0,0]",
    ]);
    expect(move.prevented).toBe(true);

    // The pen-up's own sample ends the stroke.
    const up = rig.pen("pointerup", 1, { x: 31, y: 41, t: 7, pressure: 0 });
    expect(rig.take()).toEqual(["debug up pen#1 p=0 c=0 t=7", "end 1031,2041 p=0 tilt=0,0"]);
    expect(up.prevented).toBe(true);
    expect(rig.captured).toEqual([]);
  });

  it("hands over predicted samples apart from the stroke, only with Draw ahead of the pen on", () => {
    const rig = new Rig();
    const moveWith = (t: number, predicted?: Contact[]) =>
      rig.pen("pointermove", 1, {
        x: 20 + t,
        y: 40,
        t,
        coalesced: [{ x: 20 + t, y: 40, t }],
        predicted,
      });
    rig.pen("pointerdown", 1, { x: 10, y: 20, t: 5 });
    rig.take();
    // Off (the default): nothing changes, guesses or not.
    moveWith(6, [{ x: 40, y: 50 }]);
    expect(rig.take().filter((l) => l.startsWith("predict"))).toEqual([]);
    rig.predictInk.on = true;
    moveWith(7, [{ x: 40, y: 50, t: 15 }]);
    expect(rig.take()).toEqual([
      "debug move pen#1 p=0.5 c=1 t=7",
      "predict [1040,2050 p=0.5 tilt=0,0] t=7",
      "move [1027,2040 p=0.5 tilt=0,0]",
    ]);
    // An empty list clears the tail; a browser without the method sends nothing.
    moveWith(8, []);
    expect(rig.take()).toContain("predict [] t=8");
    moveWith(9);
    expect(rig.take().filter((l) => l.startsWith("predict"))).toEqual([]);
    // A mouse is never predicted.
    rig.fire("pointerup", 1, "pen", { x: 30, y: 40, t: 10 });
    rig.fire("pointerdown", 2, "mouse", { x: 0, y: 0, t: 11 });
    rig.fire("pointermove", 2, "mouse", { x: 5, y: 5, t: 12, predicted: [{ x: 9, y: 9 }] });
    expect(rig.take().filter((l) => l.startsWith("predict"))).toEqual([]);
  });

  it("hands over samples and HUD records with exactly these fields", () => {
    const rig = new Rig();
    rig.pen("pointerdown", 7, { x: 1, y: 2, t: 3, pressure: 0.25, tiltX: -5, tiltY: 6 });
    rig.pen("pointermove", 7, { x: 2, y: 3, t: 4, coalesced: [{ x: 2, y: 3 }] });
    expect(rig.samples[0]).toEqual({
      x: 1001,
      y: 2002,
      pressure: 0.25,
      tiltX: -5,
      tiltY: 6,
      altitude: altitudeOf({ tiltX: -5, tiltY: 6 }),
      // The event's time and pointer kind: a practice file records both.
      t: 3,
      pointerType: "pen",
    });
    expect(rig.records).toEqual([
      {
        type: "down",
        pointerType: "pen",
        pointerId: 7,
        pressure: 0.25,
        coalesced: 0,
        timeStamp: 3,
        wholePixel: true,
        altitude: altitudeOf({ tiltX: -5, tiltY: 6 }),
        azimuth: Number.NaN,
        tiltSource: "tilt",
        ownTilts: 0,
      },
      {
        type: "move",
        pointerType: "pen",
        pointerId: 7,
        pressure: 0.5,
        coalesced: 1,
        timeStamp: 4,
        wholePixel: true,
        altitude: 90,
        azimuth: Number.NaN,
        tiltSource: "tilt",
        // Its one coalesced sample carried one altitude.
        ownTilts: 1,
      },
    ]);
  });

  describe("a pen whose positions arrive rounded (WebKit before iPadOS 26.2)", () => {
    it("is rounded from its first pen-down while every position is whole px", () => {
      const rig = new Rig();
      rig.pen("pointerdown", 1, { x: 10, y: 20 });
      expect(rig.controller.strokeRounded).toBe(true);
      rig.pen("pointermove", 1, {
        x: 12,
        y: 21,
        coalesced: [
          { x: 11, y: 20 },
          { x: 12, y: 21 },
        ],
      });
      rig.pen("pointerup", 1, { x: 12, y: 21 });
      rig.pen("pointerdown", 2, { x: 40, y: 50 });
      expect(rig.controller.strokeRounded).toBe(true);
    });

    it("is precise from the pen-down that first has a fraction, and stays so", () => {
      const rig = new Rig();
      rig.pen("pointerdown", 1, { x: 10.37, y: 20 });
      expect(rig.controller.strokeRounded).toBe(false);
      rig.pen("pointerup", 1, { x: 11, y: 21 });
      rig.pen("pointerdown", 2, { x: 40, y: 50 });
      expect(rig.controller.strokeRounded).toBe(false);
    });

    it("keeps a stroke's decision when a fraction turns up mid-stroke; the next stroke is precise", () => {
      const rig = new Rig();
      rig.pen("pointerdown", 1, { x: 10, y: 20 });
      rig.pen("pointermove", 1, { x: 12, y: 21, coalesced: [{ x: 11.5, y: 20.25 }] });
      expect(rig.controller.strokeRounded).toBe(true);
      rig.pen("pointerup", 1, { x: 12, y: 21 });
      rig.pen("pointerdown", 2, { x: 40, y: 50 });
      expect(rig.controller.strokeRounded).toBe(false);
    });

    it("never counts a mouse, which reports whole px on the desktop", () => {
      const rig = new Rig();
      rig.fire("pointerdown", 1, "mouse", { x: 10, y: 20 });
      expect(rig.controller.strokeRounded).toBe(false);
    });

    it("marks each HUD record whole px or not", () => {
      const rig = new Rig();
      rig.pen("pointerdown", 1, { x: 10, y: 20.5 });
      expect(rig.records.map((r) => r.wholePixel)).toEqual([false]);
      expect(isWholePixel({ clientX: 3, clientY: -4 })).toBe(true);
      expect(isWholePixel({ clientX: 3, clientY: 4.01 })).toBe(false);
    });
  });

  describe("a pen whose positions arrive rounded to device px (FineNotes#179, iPadOS 27)", () => {
    it("is rounded while every position is a whole device px at the screen's ratio", () => {
      const rig = new Rig(undefined, 2);
      rig.pen("pointerdown", 1, { x: 10.5, y: 20 });
      expect(rig.controller.strokeRounded).toBe(true);
      rig.pen("pointermove", 1, {
        x: 12,
        y: 21.5,
        coalesced: [
          { x: 11.5, y: 20.5 },
          { x: 12, y: 21.5 },
        ],
      });
      rig.pen("pointerup", 1, { x: 12, y: 21.5 });
      rig.pen("pointerdown", 2, { x: 40.5, y: 50.5 });
      expect(rig.controller.strokeRounded).toBe(true);
    });

    it("is precise once a position lies between device px, and stays so", () => {
      const rig = new Rig(undefined, 2);
      rig.pen("pointerdown", 1, { x: 10.5, y: 20 });
      rig.pen("pointermove", 1, { x: 11.25, y: 20.5 });
      rig.pen("pointerup", 1, { x: 11.5, y: 21 });
      rig.pen("pointerdown", 2, { x: 40.5, y: 50.5 });
      expect(rig.controller.strokeRounded).toBe(false);
    });

    it("treats half px as a fraction at a ratio of 1, as before", () => {
      const rig = new Rig(undefined, 1);
      rig.pen("pointerdown", 1, { x: 10.5, y: 20 });
      expect(rig.controller.strokeRounded).toBe(false);
    });

    it("keeps whole px rounded at a ratio whose device grid misses them (old iPads, zoomed)", () => {
      const rig = new Rig(undefined, 2.2);
      rig.pen("pointerdown", 1, { x: 11, y: 21 });
      rig.pen("pointerup", 1, { x: 12, y: 23 });
      rig.pen("pointerdown", 2, { x: 13, y: 27 });
      expect(rig.controller.strokeRounded).toBe(true);
    });

    it("reads the ratio from the element's window when none is given", () => {
      const rig = new Rig();
      Object.assign(rig.el, { ownerDocument: { defaultView: { devicePixelRatio: 3 } } });
      rig.pen("pointerdown", 1, { x: 10 + 1 / 3, y: 20 + 2 / 3 });
      expect(rig.controller.strokeRounded).toBe(true);
      // Half a px is between device px at a ratio of 3.
      rig.pen("pointermove", 1, { x: 10.5, y: 21 });
      rig.pen("pointerup", 1, { x: 10.5, y: 21 });
      rig.pen("pointerdown", 2, { x: 11, y: 21 });
      expect(rig.controller.strokeRounded).toBe(false);
    });

    it("names the grid it rounds to: one whole px, then one device px once one is seen (FineNotes#275)", () => {
      const rig = new Rig(undefined, 2);
      rig.pen("pointerdown", 1, { x: 10, y: 20 });
      expect(rig.controller.strokeGrid).toBe(1);
      rig.pen("pointermove", 1, { x: 11.5, y: 20 });
      rig.pen("pointerup", 1, { x: 11.5, y: 20 });
      rig.pen("pointerdown", 2, { x: 40, y: 50 });
      expect(rig.controller.strokeGrid).toBe(0.5);
    });

    it("names no grid for a precise pen or a mouse", () => {
      const pen = new Rig(undefined, 2);
      pen.pen("pointerdown", 1, { x: 10.3, y: 20 });
      expect(pen.controller.strokeGrid).toBeNull();
      const mouse = new Rig(undefined, 2);
      mouse.fire("pointerdown", 1, "mouse", { x: 10, y: 20 });
      expect(mouse.controller.strokeGrid).toBeNull();
    });

    it("tells device px from fractions between them, allowing float error", () => {
      expect(isOnDevicePixel({ clientX: 455.5, clientY: 911 }, 2)).toBe(true);
      expect(isOnDevicePixel({ clientX: 455.913, clientY: 911.1 }, 2)).toBe(false);
      expect(isOnDevicePixel({ clientX: 455.5, clientY: 911.25 }, 2)).toBe(false);
      expect(isOnDevicePixel({ clientX: 3.5, clientY: 4.0000004 }, 2)).toBe(true);
      expect(isOnDevicePixel({ clientX: 3.5, clientY: 4 }, Number.NaN)).toBe(false);
    });
  });

  it("is any pointer that is not a finger: a mouse, or an unknown type", () => {
    for (const type of ["mouse", "", "stylus"]) {
      const rig = new Rig();
      rig.fire("pointerdown", 1, type, { x: 0, y: 0 });
      rig.fire("pointerup", 1, type, { x: 0, y: 0 });
      expect(rig.take()).toEqual([
        `debug down ${type}#1 p=0.5 c=0 t=0`,
        "start 1000,2000 p=0.5 tilt=0,0",
        `debug up ${type}#1 p=0.5 c=0 t=0`,
        "end 1000,2000 p=0.5 tilt=0,0",
      ]);
    }
  });

  it("falls back to the event itself when there are no coalesced samples", () => {
    const rig = new Rig();
    rig.pen("pointerdown", 1, { x: 0, y: 0 });
    rig.take();
    // No getCoalescedEvents / getPredictedEvents at all (older WebKit).
    rig.pen("pointermove", 1, { x: 5, y: 6, t: 1 });
    // Both present but empty.
    rig.pen("pointermove", 1, { x: 7, y: 8, t: 2, coalesced: [], predicted: [] });
    expect(rig.take()).toEqual([
      "debug move pen#1 p=0.5 c=1 t=1",
      "move [1005,2006 p=0.5 tilt=0,0]",
      "debug move pen#1 p=0.5 c=1 t=2",
      "move [1007,2008 p=0.5 tilt=0,0]",
    ]);
  });

  it("does not add the event's own position to coalesced samples that exist", () => {
    const rig = new Rig();
    rig.pen("pointerdown", 1, { x: 0, y: 0 });
    rig.take();
    rig.pen("pointermove", 1, { x: 99, y: 99, coalesced: [{ x: 1, y: 1 }] });
    expect(rig.take()).toEqual([
      "debug move pen#1 p=0.5 c=1 t=0",
      "move [1001,2001 p=0.5 tilt=0,0]",
    ]);
  });

  it("drops coalesced samples the last move already handed over (FineNotes#85)", () => {
    const rig = new Rig("required");
    rig.pen("pointerdown", 1, { x: 0, y: 0, t: 1 });
    const a = [
      { x: 1, y: 1, t: 2 },
      { x: 2, y: 2, t: 3 },
    ];
    const b = [
      { x: 3, y: 3, t: 4 },
      { x: 4, y: 4, t: 5 },
    ];
    for (const batch of [a, a, b, b]) {
      rig.pen("pointermove", 1, { ...batch[batch.length - 1], coalesced: batch });
    }
    expect(rig.take()).toEqual([
      "start 1000,2000 p=0.5 tilt=0,0",
      "move [1001,2001 p=0.5 tilt=0,0 | 1002,2002 p=0.5 tilt=0,0]",
      "move [1003,2003 p=0.5 tilt=0,0 | 1004,2004 p=0.5 tilt=0,0]",
    ]);
    // A new stroke starts afresh: the same samples count again.
    rig.pen("pointerup", 1, { x: 4, y: 4, t: 6 });
    rig.pen("pointerdown", 1, { x: 0, y: 0, t: 7 });
    rig.take();
    rig.pen("pointermove", 1, { x: 4, y: 4, t: 8, coalesced: [{ x: 4, y: 4, t: 8 }] });
    expect(rig.take()).toEqual(["move [1004,2004 p=0.5 tilt=0,0]"]);
  });

  it("reports a cancel, not an end, when WebKit cancels it", () => {
    const rig = new Rig();
    rig.pen("pointerdown", 1, { x: 0, y: 0, t: 1 });
    rig.pen("pointermove", 1, { x: 5, y: 5, t: 2 });
    rig.take();
    const cancel = rig.pen("pointercancel", 1, { x: 5, y: 5, t: 3, pressure: 0 });
    expect(rig.take()).toEqual(["debug cancel pen#1 p=0 c=0 t=3", "cancel"]);
    expect(cancel.prevented).toBe(false);
    expect(rig.captured).toEqual([]);
    // A late pointerup for it is nothing, and fingers work again.
    rig.pen("pointerup", 1, { x: 5, y: 5, t: 4 });
    rig.finger("pointerdown", 10, 100, 100, 5);
    expect(rig.take()).toEqual(["panStart 100,100 t=5"]);
  });

  it("ignores a hovering pen, and a pen that is not the one drawing", () => {
    const rig = new Rig();
    const hover = rig.pen("pointermove", 1, { x: 1, y: 1 });
    rig.pen("pointerup", 1, { x: 1, y: 1 });
    rig.pen("pointercancel", 1, { x: 1, y: 1 });
    expect(rig.take()).toEqual([]);
    expect(hover.prevented).toBe(false);
  });
});

describe("a new pen-down while a stroke is still open", () => {
  it("cancels the open stroke first (iOS can drop the pointerup of a quick T)", () => {
    const rig = new Rig();
    rig.pen("pointerdown", 1, { x: 0, y: 0, t: 1 });
    rig.pen("pointermove", 1, { x: 0, y: 50, t: 2 });
    rig.take();
    rig.pen("pointerdown", 2, { x: -20, y: 0, t: 3 });
    expect(rig.take()).toEqual([
      "cancel",
      "debug down pen#2 p=0.5 c=0 t=3",
      "start 980,2000 p=0.5 tilt=0,0",
    ]);
    expect(rig.captured).toEqual([2]);

    // The first pen's late events belong to no stroke.
    rig.pen("pointermove", 1, { x: 0, y: 60, t: 4 });
    rig.pen("pointerup", 1, { x: 0, y: 60, t: 5 });
    expect(rig.take()).toEqual([]);

    rig.pen("pointermove", 2, { x: 20, y: 0, t: 6 });
    rig.pen("pointerup", 2, { x: 20, y: 0, t: 7 });
    expect(rig.take()).toEqual([
      "debug move pen#2 p=0.5 c=1 t=6",
      "move [1020,2000 p=0.5 tilt=0,0]",
      "debug up pen#2 p=0.5 c=0 t=7",
      "end 1020,2000 p=0.5 tilt=0,0",
    ]);
  });

  it("does the same when the new pen-down reuses the old pointer id", () => {
    const rig = new Rig();
    rig.pen("pointerdown", 1, { x: 0, y: 0, t: 1 });
    rig.take();
    rig.pen("pointerdown", 1, { x: 9, y: 9, t: 2 });
    expect(rig.take()).toEqual([
      "cancel",
      "debug down pen#1 p=0.5 c=0 t=2",
      "start 1009,2009 p=0.5 tilt=0,0",
    ]);
    expect(rig.captured).toEqual([1]);
  });

  it("does not release a capture WebKit has already dropped", () => {
    const rig = new Rig();
    rig.pen("pointerdown", 1, { x: 0, y: 0 });
    rig.el.captured.delete(1);
    rig.take();
    rig.pen("pointerdown", 2, { x: 0, y: 0 });
    expect(rig.take()).toEqual([
      "cancel",
      "debug down pen#2 p=0.5 c=0 t=0",
      "start 1000,2000 p=0.5 tilt=0,0",
    ]);
  });

  it("keeps fingers ignored until then, since the open stroke still owns the page", () => {
    const rig = new Rig();
    rig.pen("pointerdown", 1, { x: 0, y: 0 });
    rig.take();
    rig.finger("pointerdown", 10, 100, 100, 1);
    rig.finger("pointermove", 10, 120, 100, 2);
    expect(rig.take()).toEqual([]);
  });
});

describe("fingers", () => {
  it("one finger pans, in client px, with timestamps", () => {
    const rig = new Rig();
    const down = rig.finger("pointerdown", 10, 100, 200, 1);
    expect(rig.take()).toEqual(["panStart 100,200 t=1"]);
    expect(rig.captured).toEqual([10]);
    const move = rig.finger("pointermove", 10, 90, 150, 2);
    expect(rig.take()).toEqual(["panMove 90,150 t=2"]);
    const up = rig.finger("pointerup", 10, 90, 150, 3);
    expect(rig.take()).toEqual(["panEnd t=3"]);
    expect(rig.captured).toEqual([]);
    // Fingers are left to the browser's defaults and never reach the HUD.
    expect([down.prevented, move.prevented, up.prevented]).toEqual([false, false, false]);
    expect(rig.records).toEqual([]);
  });

  it("two pinch about their midpoint, and one left carries on as a pan", () => {
    const rig = new Rig();
    rig.finger("pointerdown", 10, 0, 0, 1);
    expect(rig.take()).toEqual(["panStart 0,0 t=1"]);
    rig.finger("pointerdown", 11, 100, 0, 2);
    expect(rig.take()).toEqual(["pinchStart 50,0", "panStart 50,0 t=2"]);
    expect(rig.captured).toEqual([10, 11]);
    rig.finger("pointermove", 11, 200, 0, 3);
    expect(rig.take()).toEqual(["pinch x2 at 100,0", "panMove 100,0 t=3"]);
    rig.finger("pointermove", 10, -100, 0, 4);
    expect(rig.take()).toEqual(["pinch x1.5 at 50,0", "panMove 50,0 t=4"]);
    rig.finger("pointerup", 11, 200, 0, 5);
    expect(rig.take()).toEqual(["pinchEnd", "panStart -100,0 t=5"]);
    expect(rig.captured).toEqual([10]);
    rig.finger("pointermove", 10, -90, 0, 6);
    expect(rig.take()).toEqual(["panMove -90,0 t=6"]);
    rig.finger("pointerup", 10, -90, 0, 7);
    expect(rig.take()).toEqual(["panEnd t=7"]);
  });

  it("measures each pinch step against the previous one", () => {
    const rig = new Rig();
    rig.finger("pointerdown", 10, 0, 0, 1);
    rig.finger("pointerdown", 11, 10, 0, 2);
    rig.take();
    rig.finger("pointermove", 11, 20, 0, 3);
    rig.finger("pointermove", 11, 40, 0, 4);
    rig.finger("pointermove", 10, 20, 0, 5);
    expect(rig.take()).toEqual([
      "pinch x2 at 10,0",
      "panMove 10,0 t=3",
      "pinch x2 at 20,0",
      "panMove 20,0 t=4",
      "pinch x0.5 at 30,0",
      "panMove 30,0 t=5",
    ]);
  });

  it("keeps large touch pinch steps proportional, independent of the wheel zoom cap", () => {
    const rig = new Rig();
    rig.finger("pointerdown", 10, 0, 0, 1);
    rig.finger("pointerdown", 11, 120, 0, 2);
    rig.take();
    // The same 120 px distance as a coarse wheel delta is a finger spread,
    // not a wheel event: doubling it must still produce a full 2x pinch.
    rig.finger("pointermove", 11, 240, 0, 3);
    rig.finger("pointermove", 11, 120, 0, 4);
    rig.finger("pointerup", 11, 120, 0, 5);
    expect(rig.take()).toEqual([
      "pinch x2 at 120,0",
      "panMove 120,0 t=3",
      "pinch x0.5 at 60,0",
      "panMove 60,0 t=4",
      "pinchEnd",
      "panStart 0,0 t=5",
    ]);
    expect(rig.captured).toEqual([10]);
  });

  it("the pair lifting in the other order pans from the finger that stays", () => {
    const rig = new Rig();
    rig.finger("pointerdown", 10, 0, 0, 1);
    rig.finger("pointerdown", 11, 100, 40, 2);
    rig.take();
    rig.finger("pointerup", 10, 0, 0, 3);
    expect(rig.take()).toEqual(["pinchEnd", "panStart 100,40 t=3"]);
    rig.finger("pointerdown", 12, 0, 40, 4);
    expect(rig.take()).toEqual(["pinchStart 50,40", "panStart 50,40 t=4"]);
  });

  it("ignores a third finger, for as long as it stays down", () => {
    const rig = new Rig();
    rig.finger("pointerdown", 10, 0, 0, 1);
    rig.finger("pointerdown", 11, 100, 0, 2);
    rig.take();
    rig.finger("pointerdown", 12, 50, 50, 3);
    rig.finger("pointermove", 12, 60, 60, 4);
    expect(rig.take()).toEqual([]);
    expect(rig.captured).toEqual([10, 11]);
    rig.finger("pointerup", 10, 0, 0, 5);
    expect(rig.take()).toEqual(["pinchEnd", "panStart 100,0 t=5"]);
    // Still not part of the gesture, although a place is free now.
    rig.finger("pointermove", 12, 70, 70, 6);
    expect(rig.take()).toEqual([]);
    rig.finger("pointerdown", 13, 100, 100, 7);
    expect(rig.take()).toEqual(["pinchStart 100,50", "panStart 100,50 t=7"]);
    rig.finger("pointerup", 12, 70, 70, 8);
    expect(rig.take()).toEqual([]);
  });

  it("a finger reported down twice is re-anchored where it is now", () => {
    const rig = new Rig();
    rig.finger("pointerdown", 10, 0, 0, 1);
    rig.finger("pointerdown", 10, 10, 10, 2);
    expect(rig.take()).toEqual(["panStart 0,0 t=1", "panStart 10,10 t=2"]);

    rig.finger("pointerdown", 11, 100, 0, 3);
    rig.take();
    // Down again at 210,10: the spread is measured afresh, and the pinch
    // that is already running does not start a second time.
    rig.finger("pointerdown", 11, 210, 10, 4);
    expect(rig.take()).toEqual(["panStart 110,10 t=4"]);
    rig.finger("pointermove", 10, -190, 10, 5);
    expect(rig.take()).toEqual(["pinch x2 at 10,10", "panMove 10,10 t=5"]);
  });

  it("a cancelled finger ends the pan the same way a lift does", () => {
    const rig = new Rig();
    rig.finger("pointerdown", 10, 0, 0, 1);
    rig.finger("pointerdown", 11, 100, 0, 2);
    rig.take();
    rig.finger("pointercancel", 11, 100, 0, 3);
    expect(rig.take()).toEqual(["pinchEnd", "panStart 0,0 t=3"]);
    rig.finger("pointercancel", 10, 0, 0, 4);
    expect(rig.take()).toEqual(["panEnd t=4"]);
    expect(rig.captured).toEqual([]);
  });

  it("two fingers on one spot wait for a spread before reporting a pinch", () => {
    const rig = new Rig();
    rig.finger("pointerdown", 10, 50, 50, 1);
    rig.finger("pointerdown", 11, 50, 50, 2);
    expect(rig.take()).toEqual(["panStart 50,50 t=1", "pinchStart 50,50", "panStart 50,50 t=2"]);
    rig.finger("pointermove", 11, 60, 50, 3);
    expect(rig.take()).toEqual(["panMove 55,50 t=3"]);
    rig.finger("pointermove", 11, 70, 50, 4);
    expect(rig.take()).toEqual(["pinch x2 at 60,50", "panMove 60,50 t=4"]);
  });

  it("are tracked while a gesture is in progress", () => {
    const rig = new Rig();
    expect(rig.controller.isTouching).toBe(false);
    rig.finger("pointerdown", 10, 0, 0, 1);
    expect(rig.controller.isTouching).toBe(true);
    rig.finger("pointerup", 10, 0, 0, 2);
    expect(rig.controller.isTouching).toBe(false);
    rig.finger("pointerdown", 10, 0, 0, 3);
    rig.pen("pointerdown", 1, { x: 0, y: 0 });
    expect(rig.controller.isTouching).toBe(false);
  });
});

describe("pen and fingers together", () => {
  it("a pen landing voids a finger pan, and the finger stays out of it", () => {
    const rig = new Rig();
    rig.finger("pointerdown", 10, 100, 200, 1);
    rig.finger("pointermove", 10, 110, 190, 2);
    rig.take();
    rig.pen("pointerdown", 1, { x: 5, y: 5, t: 3 });
    expect(rig.take()).toEqual([
      "panCancel",
      "debug down pen#1 p=0.5 c=0 t=3",
      "start 1005,2005 p=0.5 tilt=0,0",
    ]);
    expect(rig.captured).toEqual([1]);
    rig.finger("pointermove", 10, 120, 180, 4);
    rig.finger("pointerup", 10, 120, 180, 5);
    expect(rig.take()).toEqual([]);
    rig.pen("pointerup", 1, { x: 5, y: 5, t: 6 });
    expect(rig.take()).toEqual(["debug up pen#1 p=0.5 c=0 t=6", "end 1005,2005 p=0.5 tilt=0,0"]);
  });

  it("a pen landing mid-pinch voids it with a pan cancel and no pinch end", () => {
    const rig = new Rig();
    rig.finger("pointerdown", 10, 0, 0, 1);
    rig.finger("pointerdown", 11, 100, 0, 2);
    rig.take();
    rig.pen("pointerdown", 1, { x: 0, y: 0, t: 3 });
    expect(rig.take()).toEqual([
      "panCancel",
      "debug down pen#1 p=0.5 c=0 t=3",
      "start 1000,2000 p=0.5 tilt=0,0",
    ]);
    expect(rig.captured).toEqual([1]);
  });

  it("a palm on the glass while the pen writes does nothing, before or after the lift", () => {
    const rig = new Rig();
    rig.pen("pointerdown", 1, { x: 0, y: 0, t: 1 });
    rig.take();
    const palm = rig.finger("pointerdown", 20, 300, 300, 2);
    rig.finger("pointermove", 20, 310, 305, 3);
    rig.finger("pointerdown", 21, 320, 320, 4);
    rig.finger("pointercancel", 21, 320, 320, 5);
    expect(rig.take()).toEqual([]);
    expect(palm.prevented).toBe(false);
    expect(rig.captured).toEqual([1]);
    rig.pen("pointerup", 1, { x: 9, y: 9, t: 6 });
    rig.take();
    // The palm is still resting: its moves and lift stay ignored.
    rig.finger("pointermove", 20, 315, 310, 7);
    rig.finger("pointerup", 20, 315, 310, 8);
    expect(rig.take()).toEqual([]);
    // A new finger after the lift scrolls again, at once: a touch left out
    // stays out until it lifts, and that made pinches die (2026-09-30).
    rig.finger("pointerdown", 22, 0, 0, 9);
    expect(rig.take()).toEqual(["panStart 0,0 t=9"]);
  });

  it("fingers scroll again once the pen lifts", () => {
    const rig = new Rig();
    rig.pen("pointerdown", 1, { x: 0, y: 0 });
    rig.pen("pointerup", 1, { x: 0, y: 0 });
    rig.take();
    rig.finger("pointerdown", 10, 1, 2, 3);
    expect(rig.take()).toEqual(["panStart 1,2 t=3"]);
  });

  it("Stylus-only mode lets the pen draw and ignores every other pointer, live", () => {
    const rig = new Rig();
    rig.onlyStylus.on = true;
    const finger = rig.finger("pointerdown", 10, 1, 2, 3);
    const mouse = rig.fire("pointerdown", 11, "mouse", { x: 5, y: 6, t: 4 });
    rig.finger("pointermove", 10, 20, 30, 5);
    rig.fire("pointermove", 11, "mouse", { x: 25, y: 35, t: 6 });
    rig.finger("pointerup", 10, 20, 30, 7);
    rig.fire("pointerup", 11, "mouse", { x: 25, y: 35, t: 8 });
    expect(rig.take()).toEqual([]);
    expect(finger.prevented).toBe(true);
    expect(mouse.prevented).toBe(true);
    expect(rig.captured).toEqual([]);

    const pen = rig.pen("pointerdown", 1, { x: 0, y: 0, t: 9 });
    expect(rig.take()).toEqual([
      "debug down pen#1 p=0.5 c=0 t=9",
      "start 1000,2000 p=0.5 tilt=0,0",
    ]);
    expect(pen.prevented).toBe(true);
    // A hand on the glass while the pen writes stays ignored too.
    rig.finger("pointerdown", 12, 300, 300, 10);
    rig.finger("pointermove", 12, 310, 305, 11);
    expect(rig.take()).toEqual([]);
    rig.pen("pointerup", 1, { x: 9, y: 9, t: 12 });
    rig.take();
    rig.finger("pointerup", 12, 310, 305, 13);
    expect(rig.take()).toEqual([]);

    // The switch is read for every press: off again, the same finger pans.
    rig.onlyStylus.on = false;
    rig.finger("pointerdown", 13, 1, 2, 14);
    expect(rig.take()).toEqual(["panStart 1,2 t=14"]);
  });

  it("Stylus-only mode hears one gesture of a finger, where it is wanted: the double tap that ends it", () => {
    const tapTwice = (wanted: boolean, penAt?: number): string[] => {
      const el = new StandInElement();
      const log: string[] = [];
      const heard = (name: string) => () => log.push(name);
      const controller = new PointerController(
        el as unknown as HTMLElement,
        toSurface,
        {
          onStart: heard("start"),
          onMove: heard("move"),
          onEnd: heard("end"),
          onCancel: heard("cancel"),
          onPanStart: heard("panStart"),
          onPanEnd: heard("panEnd"),
          onMultiTap: heard("multiTap"),
          onStylusOnlyTap: (x, y) => log.push(`stylusTap ${x},${y}`),
        },
        { onlyStylus: () => true, stylusOnlyTap: () => wanted },
      );
      controller.attach();
      const fire = (phase: Phase, id: number, type: string, x: number, t: number): void =>
        el.listeners.get(phase)?.(eventFor(id, type, { x, y: 7, t }));
      if (penAt !== undefined) fire("pointermove", 1, "pen", 0, penAt);
      for (const [id, t] of [
        [10, 3000],
        [11, 3200],
      ]) {
        fire("pointerdown", id, "touch", 5, t);
        fire("pointermove", id, "touch", 6, t + 20);
        fire("pointerup", id, "touch", 6, t + 50);
      }
      return log;
    };
    expect(tapTwice(true)).toEqual(["stylusTap 5,7"]);
    expect(tapTwice(false)).toEqual([]);
    // A pen that hovered just before is in the hand that touched.
    expect(tapTwice(true, 2500)).toEqual([]);
  });

  it("lets a touch on an allowed page target reach the finger handler in Stylus-only mode", () => {
    const el = new StandInElement();
    const log: string[] = [];
    const controller = new PointerController(
      el as unknown as HTMLElement,
      toSurface,
      {
        onStart: () => log.push("start"),
        onMove: () => log.push("move"),
        onEnd: () => log.push("end"),
        onCancel: () => log.push("cancel"),
        onPanStart: (x, y) => log.push(`panStart ${x},${y}`),
      },
      {
        onlyStylus: () => true,
        touchTarget: () => true,
      },
    );
    controller.attach();
    const down = eventFor(10, "touch", { x: 1, y: 2, t: 3 });
    el.listeners.get("pointerdown")?.(down);
    expect(log).toEqual(["panStart 1,2"]);
    expect(down.prevented).toBe(false);
  });

  it("a hovering pen and a wide contact do not keep a finger out", () => {
    const rig = new Rig();
    rig.pen("pointermove", 1, { x: 0, y: 0, t: 1000 });
    rig.fire("pointerdown", 10, "touch", { x: 1, y: 2, t: 1001, width: 30, height: 120 });
    expect(rig.take()).toEqual(["panStart 1,2 t=1001"]);
  });
});

describe("fingers drawing while the Pencil is away (finger-draw.ts)", () => {
  /** The log without the HUD's lines. */
  const said = (rig: Rig): string[] => rig.take().filter((line) => !line.startsWith("debug"));

  function drawing(): Rig {
    const rig = new Rig();
    rig.fingerDraw.on = true;
    return rig;
  }

  it("one finger writes after the wait, with every sample it made meanwhile", () => {
    const rig = drawing();
    const down = rig.finger("pointerdown", 10, 0, 0, 1000);
    rig.finger("pointermove", 10, 5, 0, 1030);
    rig.finger("pointermove", 10, 10, 0, 1060);
    // Waiting for a second finger: nothing drawn, nothing panned yet.
    expect(said(rig)).toEqual([]);
    expect(down.prevented).toBe(true);
    expect(rig.captured).toEqual([10]);
    rig.finger("pointermove", 10, 20, 0, 1000 + FINGER_JOIN_MS);
    expect(said(rig)).toEqual([
      "start 1000,2000 p=0.5 tilt=0,0",
      "move [1005,2000 p=0.5 tilt=0,0]",
      "move [1010,2000 p=0.5 tilt=0,0]",
      "move [1020,2000 p=0.5 tilt=0,0]",
    ]);
    rig.finger("pointermove", 10, 30, 0, 1120);
    rig.finger("pointerup", 10, 30, 0, 1130);
    expect(said(rig)).toEqual(["move [1030,2000 p=0.5 tilt=0,0]", "end 1030,2000 p=0.5 tilt=0,0"]);
    expect(rig.captured).toEqual([]);
  });

  it("a finger that lifts within the wait taps as the pen would", () => {
    const rig = drawing();
    rig.finger("pointerdown", 10, 4, 4, 1000);
    rig.finger("pointerup", 10, 4, 4, 1040);
    expect(said(rig)).toEqual(["start 1004,2004 p=0.5 tilt=0,0", "end 1004,2004 p=0.5 tilt=0,0"]);
    expect(rig.captured).toEqual([]);
  });

  it("two fingers landing together pan and pinch, from where the first one is", () => {
    const rig = drawing();
    rig.finger("pointerdown", 10, 0, 0, 1000);
    rig.finger("pointermove", 10, 2, 0, 1020);
    rig.finger("pointerdown", 11, 100, 0, 1040);
    expect(said(rig)).toEqual(["panStart 2,0 t=1020", "pinchStart 51,0", "panStart 51,0 t=1040"]);
    expect(rig.captured).toEqual([10, 11]);
    rig.finger("pointermove", 11, 198, 0, 1200);
    expect(said(rig)).toEqual(["pinch x2 at 100,0", "panMove 100,0 t=1200"]);
    // One lifted, the other carries on panning: it never starts to write.
    rig.finger("pointerup", 11, 198, 0, 1300);
    rig.finger("pointermove", 10, 12, 0, 1400);
    rig.finger("pointerup", 10, 12, 0, 1500);
    expect(said(rig)).toEqual([
      "pinchEnd",
      "panStart 2,0 t=1300",
      "panMove 12,0 t=1400",
      "panEnd t=1500",
    ]);
    expect(rig.captured).toEqual([]);
  });

  it("a two-finger double tap still undoes", () => {
    const rig = drawing();
    for (const [first, t] of [
      [1, 1000],
      [3, 1250],
    ]) {
      rig.finger("pointerdown", first, 200, 300, t);
      rig.finger("pointerdown", first + 1, 260, 300, t + 5);
      rig.finger("pointerup", first, 200, 300, t + 100);
      rig.finger("pointerup", first + 1, 260, 300, t + 105);
    }
    expect(rig.take().filter((line) => line.startsWith("doubleTap"))).toEqual(["doubleTap 2"]);
  });

  it("a touch beside a finger that writes is the hand, palm or not: it plays no part", () => {
    const rig = drawing();
    rig.finger("pointerdown", 10, 0, 0, 1000);
    rig.finger("pointermove", 10, 10, 0, 1000 + FINGER_JOIN_MS);
    rig.take();
    rig.fire("pointerdown", 11, "touch", { x: 300, y: 300, t: 1200, width: 90, height: 120 });
    rig.finger("pointermove", 11, 320, 320, 1210);
    rig.finger("pointerup", 11, 320, 320, 1220);
    rig.finger("pointermove", 10, 20, 0, 1230);
    expect(said(rig)).toEqual(["move [1020,2000 p=0.5 tilt=0,0]"]);
    expect(rig.captured).toEqual([10]);
  });

  it("a palm landing on its own writes, as any finger would: palm rejection is off", () => {
    const rig = drawing();
    rig.fire("pointerdown", 10, "touch", { x: 0, y: 0, t: 1000, width: 90, height: 120 });
    rig.finger("pointermove", 10, 3, 3, 1000 + FINGER_JOIN_MS);
    expect(said(rig)[0]).toBe("start 1000,2000 p=0.5 tilt=0,0");
  });

  it("the first pen event ends it, and the pen writes as always", () => {
    const rig = drawing();
    rig.pen("pointerdown", 1, { x: 0, y: 0, t: 1000 });
    expect(said(rig)).toEqual(["penReturned", "start 1000,2000 p=0.5 tilt=0,0"]);
    expect(rig.fingerDraw.on).toBe(false);
    rig.pen("pointerup", 1, { x: 0, y: 0, t: 1010 });
    rig.take();
    // Fingers scroll again.
    rig.finger("pointerdown", 10, 1, 2, 2000);
    expect(said(rig)).toEqual(["panStart 1,2 t=2000"]);
  });

  it("a hovering pen ends it too, and so does a pen over the tool bar", () => {
    const rig = drawing();
    rig.pen("pointermove", 1, { x: 0, y: 0, t: 1000 });
    expect(said(rig)).toEqual(["penReturned"]);
    rig.fingerDraw.on = true;
    rig.controller.penElsewhere(eventFor(1, "pen", { x: 0, y: 0 }) as unknown as PointerEvent);
    expect(said(rig)).toEqual(["penReturned"]);
  });

  it("a pen landing on a finger still waiting takes it for the hand", () => {
    const rig = drawing();
    rig.finger("pointerdown", 10, 300, 300, 1000);
    rig.pen("pointerdown", 1, { x: 0, y: 0, t: 1020 });
    expect(said(rig)).toEqual(["penReturned", "start 1000,2000 p=0.5 tilt=0,0"]);
    rig.finger("pointermove", 10, 320, 320, 1200);
    rig.finger("pointerup", 10, 320, 320, 1300);
    expect(said(rig)).toEqual([]);
    expect(rig.captured).toEqual([1]);
  });

  it("a waiting finger the browser cancels never wrote", () => {
    const rig = drawing();
    rig.finger("pointerdown", 10, 0, 0, 1000);
    rig.finger("pointercancel", 10, 0, 0, 1030);
    expect(said(rig)).toEqual([]);
    expect(rig.captured).toEqual([]);
  });

  it("wins over Stylus-only mode while it is on", () => {
    const rig = drawing();
    rig.onlyStylus.on = true;
    rig.finger("pointerdown", 10, 0, 0, 1000);
    rig.finger("pointerup", 10, 0, 0, 1020);
    expect(said(rig)).toEqual(["start 1000,2000 p=0.5 tilt=0,0", "end 1000,2000 p=0.5 tilt=0,0"]);
  });

  it("leaves a mouse drawing as it always does, and never ends the mode", () => {
    const rig = drawing();
    rig.fire("pointerdown", 2, "mouse", { x: 0, y: 0, t: 1000 });
    expect(said(rig)).toEqual(["start 1000,2000 p=0.5 tilt=0,0"]);
    expect(rig.fingerDraw.on).toBe(true);
  });
});

describe("a listener without the optional callbacks", () => {
  it("still gets strokes, and fingers do nothing", () => {
    const rig = new Rig("required");
    rig.finger("pointerdown", 10, 0, 0, 1);
    rig.finger("pointerdown", 11, 100, 0, 2);
    rig.finger("pointermove", 11, 200, 0, 3);
    rig.finger("pointerup", 11, 200, 0, 4);
    rig.finger("pointerup", 10, 0, 0, 5);
    expect(rig.take()).toEqual([]);
    rig.finger("pointerdown", 10, 0, 0, 6);
    rig.pen("pointerdown", 1, { x: 0, y: 0 });
    rig.pen("pointerdown", 2, { x: 0, y: 0 });
    rig.pen("pointermove", 2, { x: 1, y: 1 });
    rig.pen("pointercancel", 2, { x: 1, y: 1 });
    expect(rig.take()).toEqual([
      "start 1000,2000 p=0.5 tilt=0,0",
      "cancel",
      "start 1000,2000 p=0.5 tilt=0,0",
      "move [1001,2001 p=0.5 tilt=0,0]",
      "cancel",
    ]);
  });
});

describe("space held: the hand (FineNotes#7)", () => {
  it("a pen coming down pans like a finger, and draws nothing", () => {
    const rig = new Rig();
    rig.hand.held = true;
    const down = rig.pen("pointerdown", 1, { x: 10, y: 20, t: 1 });
    rig.pen("pointermove", 1, { x: 15, y: 60, t: 2 });
    rig.pen("pointerup", 1, { x: 15, y: 60, t: 3 });
    expect(rig.take()).toEqual(["panStart 10,20 t=1", "panMove 15,60 t=2", "panEnd t=3"]);
    expect(down.prevented).toBe(true);
    expect(rig.captured).toEqual([]);
  });

  it("so does a mouse", () => {
    const rig = new Rig();
    rig.hand.held = true;
    rig.fire("pointerdown", 1, "mouse", { x: 0, y: 0, t: 1 });
    expect(rig.captured).toEqual([1]);
    rig.fire("pointerup", 1, "mouse", { x: 0, y: 30, t: 2 });
    expect(rig.take()).toEqual(["panStart 0,0 t=1", "panEnd t=2"]);
  });

  it("leaves a stroke already under way to finish", () => {
    const rig = new Rig();
    rig.pen("pointerdown", 1, { x: 10, y: 20 });
    rig.hand.held = true;
    rig.pen("pointermove", 1, { x: 12, y: 22 });
    rig.pen("pointerup", 1, { x: 12, y: 22 });
    expect(rig.take().filter((line) => !line.startsWith("debug"))).toEqual([
      "start 1010,2020 p=0.5 tilt=0,0",
      "move [1012,2022 p=0.5 tilt=0,0]",
      "end 1012,2022 p=0.5 tilt=0,0",
    ]);
  });

  it("draws again once space is let go", () => {
    const rig = new Rig();
    rig.hand.held = true;
    rig.pen("pointerdown", 1, { x: 1, y: 1, t: 1 });
    rig.pen("pointerup", 1, { x: 1, y: 1, t: 2 });
    rig.hand.held = false;
    rig.take();
    rig.pen("pointerdown", 2, { x: 5, y: 5 });
    expect(rig.take()).toContain("start 1005,2005 p=0.5 tilt=0,0");
  });
});

describe("finger double taps", () => {
  /** Fingers `ids` land together about (200, 300) at `t`, and lift 100 ms later. */
  function tap(rig: Rig, ids: number[], t: number): void {
    ids.forEach((id, i) => rig.finger("pointerdown", id, 200 + i * 60, 300, t + i * 5));
    ids.forEach((id, i) => rig.finger("pointerup", id, 200 + i * 60, 300, t + 100 + i * 5));
  }
  const taps = (rig: Rig): string[] => rig.take().filter((line) => line.startsWith("doubleTap"));

  it("reports a two-finger double tap", () => {
    const rig = new Rig();
    tap(rig, [1, 2], 1000);
    tap(rig, [3, 4], 1250);
    expect(taps(rig)).toEqual(["doubleTap 2"]);
  });

  it("reports a three-finger double tap, though the scroll gesture takes only two", () => {
    const rig = new Rig();
    tap(rig, [1, 2, 3], 1000);
    tap(rig, [4, 5, 6], 1250);
    expect(taps(rig)).toEqual(["doubleTap 3"]);
    // The third finger was never captured, so releasing it threw nothing.
    expect(rig.captured).toEqual([]);
  });

  it("is voided by a pen landing in between", () => {
    const rig = new Rig();
    tap(rig, [1, 2], 1000);
    rig.pen("pointerdown", 9, { x: 50, y: 50, t: 1150 });
    rig.pen("pointerup", 9, { x: 50, y: 50, t: 1160 });
    tap(rig, [3, 4], 1250);
    expect(taps(rig)).toEqual([]);
  });

  it("counts a finger the browser cancels at once as lifted (Android system gestures)", () => {
    const rig = new Rig();
    tap(rig, [1, 2], 1000);
    rig.finger("pointerdown", 3, 200, 300, 1250);
    rig.finger("pointerdown", 4, 260, 300, 1255);
    rig.finger("pointercancel", 3, 200, 300, 1300);
    rig.finger("pointerup", 4, 260, 300, 1305);
    expect(taps(rig)).toEqual(["doubleTap 2"]);
  });

  it("ignores a touch while a stroke is open (the writing hand)", () => {
    const rig = new Rig();
    rig.pen("pointerdown", 9, { x: 50, y: 50, t: 990 });
    tap(rig, [1, 2], 1000);
    tap(rig, [3, 4], 1250);
    expect(taps(rig)).toEqual([]);
  });
});

describe("what the press menu's hold reads (finger-hold.ts)", () => {
  function holdRig(): { el: StandInElement; controller: PointerController; log: string[] } {
    const el = new StandInElement();
    const log: string[] = [];
    const controller = new PointerController(el as unknown as HTMLElement, toSurface, {
      onStart: (s) => log.push(`start ${show(s)}`),
      onMove: () => log.push("move"),
      onEnd: () => log.push("end"),
      onCancel: () => log.push("cancel"),
      onPanStart: () => log.push("panStart"),
      onPanEnd: (t) => log.push(`panEnd t=${t}`),
      onFingerContact: (w, h) => log.push(`contact ${w}x${h}`),
      onFingerCancel: (t) => log.push(`fingerCancel t=${t}`),
    });
    controller.attach();
    return { el, controller, log };
  }
  const fire = (el: StandInElement, phase: Phase, id: number, type: string, c: Contact): void =>
    el.listeners.get(phase)?.(eventFor(id, type, c));

  it("remembers when a pen last did anything, hovering included", () => {
    const { el, controller } = holdRig();
    expect(controller.lastPenAt).toBeNull();
    fire(el, "pointermove", 1, "pen", { x: 1, y: 1, t: 40 });
    expect(controller.lastPenAt).toBe(40);
    fire(el, "pointerdown", 1, "pen", { x: 1, y: 1, t: 50 });
    fire(el, "pointerup", 1, "pen", { x: 1, y: 1, t: 90 });
    expect(controller.lastPenAt).toBe(90);
    // Fingers and the mouse are no pen.
    fire(el, "pointerdown", 2, "touch", { x: 1, y: 1, t: 200 });
    fire(el, "pointerdown", 3, "mouse", { x: 1, y: 1, t: 300 });
    expect(controller.lastPenAt).toBe(90);
  });

  it("reports a finger's contact size once the pan has started, and as it moves", () => {
    const { el, log } = holdRig();
    fire(el, "pointerdown", 2, "touch", { x: 5, y: 5, t: 1, width: 30, height: 40 });
    fire(el, "pointermove", 2, "touch", { x: 6, y: 5, t: 2, width: 90, height: 80 });
    expect(log).toEqual(["panStart", "contact 30x40", "contact 90x80"]);
  });

  it("tells a cancelled finger from a lifted one, just before the pan ends", () => {
    const { el, log } = holdRig();
    fire(el, "pointerdown", 2, "touch", { x: 5, y: 5, t: 1 });
    fire(el, "pointercancel", 2, "touch", { x: 5, y: 5, t: 600 });
    fire(el, "pointerdown", 3, "touch", { x: 5, y: 5, t: 700 });
    fire(el, "pointerup", 3, "touch", { x: 5, y: 5, t: 800 });
    expect(log.filter((line) => !line.startsWith("contact"))).toEqual([
      "panStart",
      "fingerCancel t=600",
      "panEnd t=600",
      "panStart",
      "panEnd t=800",
    ]);
  });

  it("never draws with the right mouse button: it opens the page's menu", () => {
    const { el, log } = holdRig();
    fire(el, "pointerdown", 1, "mouse", { x: 5, y: 5, button: 2 });
    fire(el, "pointermove", 1, "mouse", { x: 9, y: 9 });
    fire(el, "pointerup", 1, "mouse", { x: 9, y: 9, button: 2 });
    expect(log).toEqual([]);
    expect(el.captured.size).toBe(0);
    fire(el, "pointerdown", 1, "mouse", { x: 5, y: 5, button: 0 });
    expect(log).toEqual(["start 1005,2005 p=0.5 tilt=0,0"]);
  });

  it("lets a pen draw whatever button it reports (a barrel button is no right-click)", () => {
    const { el, log } = holdRig();
    fire(el, "pointerdown", 1, "pen", { x: 5, y: 5, button: 2 });
    expect(log).toEqual(["start 1005,2005 p=0.5 tilt=0,0"]);
  });
});

describe("the pen's side button clicked in the air (stylus-click.ts)", () => {
  /** A controller whose presses route as `route` says, with clicks wanted while `wanted.on`. */
  function clickRig(route: PressRoute = "draw") {
    const el = new StandInElement();
    const log: string[] = [];
    const wanted = { on: true };
    const controller = new PointerController(
      el as unknown as HTMLElement,
      toSurface,
      {
        onStart: (s) => log.push(`start ${show(s)}`),
        onMove: (c) => log.push(`move ${c.length}`),
        onEnd: () => log.push("end"),
        onCancel: () => log.push("cancel"),
        onPanStart: (x, y) => log.push(`panStart ${x},${y}`),
        onPanMove: (x, y) => log.push(`panMove ${x},${y}`),
        onPanEnd: () => log.push("panEnd"),
        onStylusClick: (x, y) => log.push(`click ${x},${y}`),
      },
      { route: () => route, stylusClicks: () => wanted.on },
    );
    controller.attach();
    const fire = (phase: Phase, c: Contact, type = "pen"): StandInEvent => {
      const event = eventFor(1, type, c);
      el.listeners.get(phase)?.(event);
      return event;
    };
    return { el, controller, log, wanted, fire };
  }

  it("holds the press back, and a quick let-go near where it began is the click", () => {
    const { el, log, fire } = clickRig();
    const down = fire("pointerdown", { x: 10, y: 10, t: 0, button: 2, buttons: 2, pressure: 0 });
    expect(down.prevented).toBe(true);
    expect([...el.captured]).toEqual([1]);
    fire("pointermove", { x: 12, y: 11, t: 40, buttons: 2, pressure: 0 });
    fire("pointerup", { x: 12, y: 11, t: 200, button: 2, buttons: 0, pressure: 0 });
    expect(log).toEqual(["click 12,11"]);
    expect(el.captured.size).toBe(0);
  });

  it("writes as the barrel says once the held press touches down: the press, then the move", () => {
    const { log, fire } = clickRig();
    fire("pointerdown", { x: 10, y: 10, t: 0, button: 2, buttons: 2, pressure: 0 });
    fire("pointermove", { x: 11, y: 10, t: 900, buttons: 3, pressure: 0.4 });
    fire("pointermove", { x: 30, y: 10, t: 920, buttons: 3, pressure: 0.5 });
    fire("pointerup", { x: 30, y: 10, t: 950, buttons: 0, pressure: 0 });
    expect(log).toEqual(["start 1010,2010 p=0 tilt=0,0", "move 1", "move 1", "end"]);
  });

  it("is a hovering stroke once it travels, and a pan when the barrel moves the page", () => {
    const drawn = clickRig();
    drawn.fire("pointerdown", { x: 10, y: 10, t: 0, button: 2, buttons: 2, pressure: 0 });
    drawn.fire("pointermove", { x: 40, y: 10, t: 50, buttons: 2, pressure: 0 });
    drawn.fire("pointerup", { x: 40, y: 10, t: 80, button: 2, buttons: 0, pressure: 0 });
    expect(drawn.log).toEqual(["start 1010,2010 p=0 tilt=0,0", "move 1", "end"]);

    const panned = clickRig("pan");
    panned.fire("pointerdown", { x: 10, y: 10, t: 0, button: 2, buttons: 2, pressure: 0 });
    panned.fire("pointermove", { x: 40, y: 10, t: 50, buttons: 2, pressure: 0 });
    panned.fire("pointerup", { x: 40, y: 10, t: 80, button: 2, buttons: 0, pressure: 0 });
    expect(panned.log).toEqual(["panStart 10,10", "panMove 40,10", "panEnd"]);
  });

  it("lets a second press of the held pointer, touching down, write in its place", () => {
    const { el, log, fire } = clickRig();
    fire("pointerdown", { x: 10, y: 10, t: 0, button: 2, buttons: 2, pressure: 0 });
    fire("pointerdown", { x: 11, y: 10, t: 300, button: 0, buttons: 3, pressure: 0.4 });
    fire("pointermove", { x: 20, y: 10, t: 320, buttons: 3, pressure: 0.5 });
    fire("pointerup", { x: 20, y: 10, t: 350, buttons: 0, pressure: 0 });
    expect(log).toEqual(["start 1011,2010 p=0.4 tilt=0,0", "move 1", "end"]);
    expect(el.captured.size).toBe(0);
  });

  it("is nothing held too long without moving", () => {
    const { log, fire } = clickRig();
    fire("pointerdown", { x: 10, y: 10, t: 0, button: 2, buttons: 2, pressure: 0 });
    fire("pointerup", { x: 10, y: 10, t: 4000, button: 2, buttons: 0, pressure: 0 });
    expect(log).toEqual([]);
  });

  it("draws as before when no click is wanted, or the pen comes down to write", () => {
    const { log, wanted, fire } = clickRig();
    wanted.on = false;
    fire("pointerdown", { x: 10, y: 10, t: 0, button: 2, buttons: 2, pressure: 0 });
    expect(log).toEqual(["start 1010,2010 p=0 tilt=0,0"]);
    fire("pointerup", { x: 10, y: 10, t: 50, button: 2, buttons: 0 });
    log.length = 0;
    wanted.on = true;
    fire("pointerdown", { x: 10, y: 10, t: 100, button: 0, buttons: 3 });
    expect(log).toEqual(["start 1010,2010 p=0.5 tilt=0,0"]);
  });

  it("hears the click in hovering moves when no press comes, once", () => {
    const { log, fire } = clickRig();
    fire("pointermove", { x: 10, y: 10, t: 0, buttons: 0, pressure: 0 });
    fire("pointermove", { x: 10, y: 10, t: 20, buttons: 2, pressure: 0 });
    fire("pointermove", { x: 11, y: 10, t: 120, buttons: 0, pressure: 0 });
    fire("pointermove", { x: 12, y: 10, t: 140, buttons: 0, pressure: 0 });
    expect(log).toEqual(["click 11,10"]);
  });

  it("hears the click as Android's WebView reports it: the contact bit, no pressure, no press", () => {
    const { log, fire } = clickRig();
    fire("pointermove", { x: 10, y: 10, t: 0, buttons: 0, pressure: 0 });
    fire("pointermove", { x: 10, y: 10, t: 20, buttons: 1, pressure: 0 });
    fire("pointermove", { x: 11, y: 10, t: 120, buttons: 1, pressure: 0 });
    fire("pointermove", { x: 11, y: 10, t: 160, buttons: 0, pressure: 0 });
    expect(log).toEqual(["click 11,10"]);
  });

  /** A pen event over the rest of the view, off the controller's element. */
  function elsewhere(controller: PointerController, type: Phase, c: Contact): void {
    controller.penElsewhere({ ...eventFor(1, "pen", c), type } as unknown as PointerEvent);
  }

  it("hears the click over the rest of the view, off its element (the popover the click opened)", () => {
    const { controller, log, wanted } = clickRig();
    const over = (c: Contact) => elsewhere(controller, "pointermove", c);
    over({ x: 10, y: 10, t: 0, buttons: 1, pressure: 0 });
    over({ x: 10, y: 10, t: 150, buttons: 0, pressure: 0 });
    expect(log).toEqual(["click 10,10"]);
    // Not when no click is wanted.
    wanted.on = false;
    over({ x: 10, y: 10, t: 900, buttons: 1, pressure: 0 });
    over({ x: 10, y: 10, t: 1000, buttons: 0, pressure: 0 });
    expect(log).toEqual(["click 10,10"]);
  });

  it("hears no click from a pen down on the tool bar, though its moves have no pressure", () => {
    const { controller, log } = clickRig();
    elsewhere(controller, "pointerdown", { x: 10, y: 10, t: 0, buttons: 1, pressure: 0 });
    elsewhere(controller, "pointermove", { x: 10, y: 10, t: 20, buttons: 1, pressure: 0 });
    elsewhere(controller, "pointerup", { x: 10, y: 10, t: 80, buttons: 0, pressure: 0 });
    elsewhere(controller, "pointermove", { x: 10, y: 10, t: 120, buttons: 0, pressure: 0 });
    // Its pointerup never came: the first move with no button is the pen in the air.
    elsewhere(controller, "pointerdown", { x: 10, y: 10, t: 500, buttons: 1, pressure: 0 });
    elsewhere(controller, "pointermove", { x: 10, y: 10, t: 520, buttons: 1, pressure: 0 });
    elsewhere(controller, "pointermove", { x: 10, y: 10, t: 600, buttons: 0, pressure: 0 });
    expect(log).toEqual([]);
  });

  /** A pen event over the page, as the view hears it before the page's own controls can stop it. */
  function overPage(controller: PointerController, type: Phase, c: Contact): void {
    controller.penOverPage({ ...eventFor(1, "pen", c), type } as unknown as PointerEvent);
  }

  it("hears no click from a pen without pressure on a control that keeps its presses (FineNotes#567)", () => {
    const { controller, log, fire } = clickRig();
    // The selection bar's three dots: only the moves reach the page.
    fire("pointermove", { x: 10, y: 10, t: 0, buttons: 0, pressure: 0 });
    overPage(controller, "pointerdown", { x: 10, y: 10, t: 20, buttons: 1, pressure: 0 });
    fire("pointermove", { x: 10, y: 10, t: 40, buttons: 1, pressure: 0 });
    overPage(controller, "pointerup", { x: 10, y: 10, t: 100, buttons: 0, pressure: 0 });
    fire("pointermove", { x: 10, y: 10, t: 120, buttons: 0, pressure: 0 });
    expect(log).toEqual([]);
    // The side button itself, clicked there in the air, still is one.
    fire("pointermove", { x: 10, y: 10, t: 2000, buttons: 1, pressure: 0 });
    fire("pointermove", { x: 10, y: 10, t: 2100, buttons: 0, pressure: 0 });
    expect(log).toEqual(["click 10,10"]);
  });

  it("leaves a press the page does hear as it was: the held side button, and the stroke", () => {
    const { controller, log, fire } = clickRig();
    const both = (type: Phase, c: Contact) => {
      overPage(controller, type, c);
      fire(type, c);
    };
    both("pointerdown", { x: 10, y: 10, t: 0, button: 2, buttons: 2, pressure: 0 });
    both("pointermove", { x: 10, y: 10, t: 40, buttons: 2, pressure: 0 });
    both("pointerup", { x: 10, y: 10, t: 100, button: 2, buttons: 0, pressure: 0 });
    expect(log).toEqual(["click 10,10"]);
    log.length = 0;
    both("pointerdown", { x: 10, y: 10, t: 3000, buttons: 1, pressure: 0 });
    both("pointermove", { x: 20, y: 10, t: 3020, buttons: 1, pressure: 0 });
    both("pointerup", { x: 20, y: 10, t: 3050, buttons: 0, pressure: 0 });
    both("pointermove", { x: 20, y: 10, t: 3070, buttons: 0, pressure: 0 });
    expect(log).toEqual(["start 1010,2010 p=0 tilt=0,0", "move 1", "end"]);
  });

  it("hears no click from a pen down on the page that writes nothing (the margin)", () => {
    const { log, fire } = clickRig("ignore");
    fire("pointerdown", { x: 10, y: 10, t: 0, buttons: 1, pressure: 0.3 });
    fire("pointermove", { x: 10, y: 10, t: 20, buttons: 1, pressure: 0 });
    fire("pointermove", { x: 10, y: 10, t: 60, buttons: 0, pressure: 0 });
    expect(log).toEqual([]);
  });

  it("hears no click after a press it never had: its pointerup ends the watch", () => {
    const { log, fire } = clickRig();
    // A popover took the pointerdown (popover-dismiss.ts); its moves still come.
    fire("pointermove", { x: 10, y: 10, t: 20, buttons: 2, pressure: 0 });
    fire("pointerup", { x: 10, y: 10, t: 100, button: 2, buttons: 0, pressure: 0 });
    fire("pointermove", { x: 10, y: 10, t: 120, buttons: 0, pressure: 0 });
    expect(log).toEqual([]);
  });

  it("takes a pen's contextmenu for the click only when the pointer events had none", () => {
    const { controller, log, wanted, fire } = clickRig();
    expect(controller.stylusMenu(10)).toBe(true);
    // The same click again through the press: one click.
    fire("pointerdown", { x: 10, y: 10, t: 30, button: 2, buttons: 2, pressure: 0 });
    fire("pointerup", { x: 10, y: 10, t: 90, button: 2, buttons: 0, pressure: 0 });
    expect(log).toEqual([]);
    // Never while the pen writes (Chromium's long press), nor when no click is wanted.
    fire("pointerdown", { x: 10, y: 10, t: 5000, buttons: 1 });
    expect(controller.stylusMenu(5600)).toBe(false);
    fire("pointerup", { x: 10, y: 10, t: 5700 });
    wanted.on = false;
    expect(controller.stylusMenu(9000)).toBe(false);
  });

  it("takes no contextmenu for the click just after a stroke (Windows' press-and-hold)", () => {
    const { controller, fire } = clickRig();
    fire("pointerdown", { x: 10, y: 10, t: 0, buttons: 1 });
    fire("pointerup", { x: 40, y: 10, t: 2000 });
    expect(controller.stylusMenu(2050)).toBe(false);
    expect(controller.stylusMenu(2000 + MENU_AFTER_LIFT_MS + 1)).toBe(true);
  });
});

describe("the side button held as the pen touches down, as Android's WebView reports it (FineNotes#149)", () => {
  /** A controller that logs the buttons each press is routed and started with. */
  function barrelRig(clicks: boolean) {
    const el = new StandInElement();
    const log: string[] = [];
    const controller = new PointerController(
      el as unknown as HTMLElement,
      toSurface,
      {
        onStart: (_s, press) => log.push(`start buttons=${press.buttons}`),
        onMove: () => undefined,
        onEnd: () => log.push("end"),
        onCancel: () => undefined,
        onPanStart: () => undefined,
        onPanMove: () => undefined,
        onPanEnd: () => undefined,
        onStylusClick: () => log.push("click"),
      },
      {
        route: (_event, press) => {
          log.push(`route buttons=${press.buttons}`);
          return "draw";
        },
        stylusClicks: () => clicks,
      },
    );
    controller.attach();
    const fire = (phase: Phase, c: Contact): void => {
      el.listeners.get(phase)?.(eventFor(1, "pen", c));
    };
    return { log, fire };
  }

  for (const clicks of [true, false]) {
    it(`gives the press the barrel's bit${clicks ? "" : ", with no click wanted"}`, () => {
      const { log, fire } = barrelRig(clicks);
      // Hovering with the button down: the contact bit, no pressure, no press.
      fire("pointermove", { x: 10, y: 10, t: 0, buttons: 0, pressure: 0 });
      fire("pointermove", { x: 10, y: 10, t: 20, buttons: 1, pressure: 0 });
      // Touching down: a plain press, the button nowhere in it.
      fire("pointerdown", { x: 10, y: 10, t: 60, button: 0, buttons: 1, pressure: 0.4 });
      fire("pointermove", { x: 30, y: 10, t: 80, buttons: 1, pressure: 0.5 });
      fire("pointerup", { x: 30, y: 10, t: 100, buttons: 0, pressure: 0 });
      expect(log).toEqual(["route buttons=3", "start buttons=3", "end"]);
    });
  }

  it("leaves a press alone when the hovering moves had no button, and after a lift", () => {
    const { log, fire } = barrelRig(true);
    fire("pointermove", { x: 10, y: 10, t: 0, buttons: 0, pressure: 0 });
    fire("pointerdown", { x: 10, y: 10, t: 40, button: 0, buttons: 1, pressure: 0.4 });
    fire("pointerup", { x: 10, y: 10, t: 80, buttons: 0, pressure: 0 });
    // The button held, then let go in the air before the next press.
    fire("pointermove", { x: 10, y: 10, t: 2000, buttons: 1, pressure: 0 });
    fire("pointermove", { x: 10, y: 10, t: 4000, buttons: 0, pressure: 0 });
    fire("pointerdown", { x: 10, y: 10, t: 4040, button: 0, buttons: 1, pressure: 0.4 });
    expect(log).toEqual([
      "route buttons=1",
      "start buttons=1",
      "end",
      "route buttons=1",
      "start buttons=1",
    ]);
  });

  it("keeps the eraser end the eraser end", () => {
    const { log, fire } = barrelRig(true);
    fire("pointermove", { x: 10, y: 10, t: 0, buttons: 1, pressure: 0 });
    fire("pointerdown", { x: 10, y: 10, t: 40, button: 5, buttons: 33, pressure: 0.4 });
    expect(log).toEqual(["route buttons=33", "start buttons=33"]);
  });
});

describe("erase on hover: the side button held with the pen in the air (discussion #209)", () => {
  /** A controller with erase on hover on or off, logging strokes, routes and passes. */
  function hoverRig(opts: { on?: boolean; route?: PressRoute; clicks?: boolean } = {}) {
    const el = new StandInElement();
    const log: string[] = [];
    const enabled = { on: opts.on ?? true };
    const at = (s: PointerSample): string => `${s.x - 1000},${s.y - 2000}`;
    const controller = new PointerController(
      el as unknown as HTMLElement,
      toSurface,
      {
        onStart: (s, press) => log.push(`start ${at(s)} buttons=${press.buttons}`),
        onMove: (c) => log.push(`move ${c.map(at).join(" ")}`),
        onEnd: (s) => log.push(`end ${at(s)}`),
        onCancel: () => log.push("cancel"),
        onStylusClick: () => log.push("click"),
        onHoverErase: (kind) => log.push(`pass ${kind}`),
      },
      {
        route: () => opts.route ?? "draw",
        stylusClicks: () => opts.clicks ?? true,
        hoverErase: () => enabled.on,
      },
    );
    controller.attach();
    const fire = (phase: Phase | "pointerleave", c: Contact): void => {
      el.listeners.get(phase)?.(eventFor(1, "pen", c));
    };
    /** A hovering move as Android's WebView sends it: the button as the contact bit, no pressure. */
    const hover = (x: number, t: number, button = true, more: Partial<Contact> = {}): void =>
      fire("pointermove", { x, y: 10, t, buttons: button ? 1 : 0, pressure: 0, ...more });
    return { log, fire, hover, enabled, controller };
  }

  it("erases what the hovering pen passes over, from where the button was seen, as one stroke", () => {
    const { log, hover } = hoverRig();
    hover(0, 0, false);
    hover(10, 16);
    hover(15, 32);
    hover(40, 48);
    hover(60, 64);
    hover(61, 80, false);
    expect(log).toEqual([
      "start 10,10 buttons=2",
      "pass start",
      "move 40,10",
      "move 60,10",
      "end 60,10",
      "pass end",
    ]);
  });

  it("hears the barrel bit too, as a desktop driver may report hovering moves", () => {
    const { log, fire } = hoverRig({ clicks: false });
    fire("pointermove", { x: 0, y: 10, t: 0, buttons: 2, pressure: 0 });
    fire("pointermove", { x: 30, y: 10, t: 16, buttons: 2, pressure: 0 });
    fire("pointermove", { x: 30, y: 10, t: 32, buttons: 0, pressure: 0 });
    expect(log).toEqual([
      "start 0,10 buttons=2",
      "pass start",
      "move 30,10",
      "end 30,10",
      "pass end",
    ]);
  });

  it("passes on every coalesced sample of a hovering move", () => {
    const { log, hover } = hoverRig();
    hover(0, 0);
    hover(30, 32, true, {
      coalesced: [
        { x: 20, y: 10, t: 24, buttons: 1, pressure: 0 },
        { x: 30, y: 10, t: 32, buttons: 1, pressure: 0 },
      ],
    });
    expect(log).toEqual(["start 0,10 buttons=2", "pass start", "move 20,10 30,10"]);
  });

  it("keeps a click a click: a press that hardly moves erases nothing", () => {
    const { log, hover } = hoverRig();
    hover(0, 0, false);
    hover(0, 100);
    hover(4, 200);
    hover(4, 300, false);
    expect(log).toEqual(["click"]);
  });

  it("does nothing with the setting off", () => {
    const { log, hover, enabled } = hoverRig({ on: false, clicks: false });
    hover(0, 0);
    hover(40, 16);
    hover(80, 32);
    expect(log).toEqual([]);
    // Turned on mid-hover, the pass counts its travel from there.
    enabled.on = true;
    hover(85, 48);
    hover(120, 64);
    expect(log).toEqual(["start 85,10 buttons=2", "pass start", "move 120,10"]);
  });

  it("opens no pass where the press would not draw", () => {
    const { log, hover } = hoverRig({ route: "ignore", clicks: false });
    hover(0, 0);
    hover(40, 16);
    hover(80, 32);
    expect(log).toEqual([]);
  });

  it("ends the pass when the pen touches down, before the press begins", () => {
    const { log, hover, fire } = hoverRig({ clicks: false });
    hover(0, 0);
    hover(30, 16);
    fire("pointerdown", { x: 32, y: 10, t: 40, button: 0, buttons: 1, pressure: 0.4 });
    expect(log).toEqual([
      "start 0,10 buttons=2",
      "pass start",
      "move 30,10",
      "end 30,10",
      "pass end",
      "start 32,10 buttons=3",
    ]);
  });

  it("ends the pass when the pen leaves the page", () => {
    const { log, hover, fire } = hoverRig({ clicks: false });
    hover(0, 0);
    hover(30, 16);
    fire("pointerleave", { x: 35, y: 10, t: 40, buttons: 1, pressure: 0 });
    hover(40, 400, false);
    expect(log.slice(-2)).toEqual(["end 30,10", "pass end"]);
  });

  it("starts afresh when the pen comes back elsewhere after a pause", () => {
    const { log, hover } = hoverRig({ clicks: false });
    hover(0, 0);
    hover(30, 16);
    hover(300, 600);
    hover(340, 616);
    expect(log).toEqual([
      "start 0,10 buttons=2",
      "pass start",
      "move 30,10",
      "end 30,10",
      "pass restart",
      "start 300,10 buttons=2",
      "pass start",
      "move 340,10",
    ]);
  });

  it("logs the pen's hover and button events for the diagnostics", () => {
    const { hover, fire, controller } = hoverRig({ clicks: false });
    hover(0, 0, false);
    hover(0, 16);
    hover(30, 32);
    fire("pointerdown", { x: 30, y: 10, t: 48, button: 0, buttons: 1, pressure: 0.4 });
    fire("pointerup", { x: 30, y: 10, t: 64, button: 0, buttons: 0, pressure: 0 });
    controller.logPen("contextmenu", { buttons: 2, button: 2, pressure: 0, timeStamp: 80 });
    expect(controller.penReport()).toEqual([
      { e: "move", bs: 0, b: 0, p: 0, t: 0, h: "idle" },
      { e: "move", bs: 1, b: 0, p: 0, t: 16, h: "wait" },
      { e: "move", bs: 1, b: 0, p: 0, t: 32, h: "start" },
      { e: "down", bs: 1, b: 0, p: 0.4, t: 48 },
      { e: "up", bs: 0, b: 0, p: 0, t: 64 },
      { e: "contextmenu", bs: 2, b: 2, p: 0, t: 80 },
    ]);
  });
});

describe("the side button in the air on a WebView with no hovering moves (discussion #209)", () => {
  function airRig(bridge = true) {
    const el = new StandInElement();
    const log: string[] = [];
    const controller = new PointerController(
      el as unknown as HTMLElement,
      toSurface,
      {
        onStart: () => log.push("start"),
        onMove: () => undefined,
        onEnd: () => log.push("end"),
        onCancel: () => undefined,
        onAirMenu: () => log.push("air"),
      },
      { route: () => "draw", stylusSelectBridge: () => bridge },
    );
    controller.attach();
    const fire = (phase: Phase, c: Contact): void => {
      el.listeners.get(phase)?.(eventFor(1, "pen", c));
    };
    const menu = (t: number, pointerType = "pen"): boolean =>
      controller.airMenu({ pointerType, clientX: 10, clientY: 10, timeStamp: t });
    return { controller, log, fire, menu };
  }

  it("arms the selection bridge at the lone contextmenu, as the tester's tablet sends it", () => {
    const { controller, log, fire, menu } = airRig();
    // Writing reaches the page; hovering never does.
    fire("pointerdown", { x: 10, y: 10, t: 0, button: 0, buttons: 1, pressure: 0.4 });
    fire("pointerup", { x: 30, y: 10, t: 200, button: 0, buttons: 0, pressure: 0 });
    log.length = 0;
    menu(45_000);
    expect(log).toEqual(["air"]);
    expect(controller.hoverSummary()).toMatchObject({
      hoverMoves: 0,
      penDowns: 1,
      airMenus: 1,
      hover: "none",
    });
  });

  it("leaves it to the hovering moves where they come, and to the stroke while one is down", () => {
    const { log, fire, menu } = airRig();
    fire("pointermove", { x: 10, y: 10, t: 0, buttons: 1, pressure: 0 });
    menu(40);
    fire("pointerdown", { x: 10, y: 10, t: 5000, button: 0, buttons: 1, pressure: 0.4 });
    menu(5600);
    expect(log).toEqual(["start"]);
  });

  it("says when it took the press, so the page opens no menu for it (the tester's popup)", () => {
    const el = new StandInElement();
    const controller = new PointerController(
      el as unknown as HTMLElement,
      toSurface,
      {
        onStart: () => undefined,
        onMove: () => undefined,
        onEnd: () => undefined,
        onCancel: () => undefined,
      },
      { route: () => "draw", stylusSelectBridge: () => true },
    );
    controller.attach();
    const fire = (phase: Phase, type: string, c: Contact): void => {
      el.listeners.get(phase)?.(eventFor(type === "mouse" ? 2 : 1, type, c));
    };
    const at = (t: number, pointerType: string): boolean =>
      controller.airMenu({ pointerType, clientX: 10, clientY: 10, timeStamp: t });
    // The pen pressed over the tool bar or elsewhere moves with pressure: no hover.
    fire("pointermove", "pen", { x: 10, y: 10, t: 0, buttons: 1, pressure: 0.5 });
    expect(at(100, "pen")).toBe(true);
    expect(controller.hoverSummary()).toMatchObject({ hover: "none", contactMoves: 1 });
    // A mouse's right-click keeps its menu.
    fire("pointerdown", "mouse", { x: 10, y: 10, t: 5000, button: 2, buttons: 2, pressure: 0.5 });
    expect(at(5010, "mouse")).toBe(false);
    // The pen log says which kind of pointer each contextmenu came as.
    expect(controller.penReport().map((e) => e.e)).toEqual([
      "move",
      "contextmenu",
      "down:mouse",
      "contextmenu:mouse",
    ]);
    controller.detach();
  });

  it("does nothing where there is no bridge (the iPad, desktop), nor for a finger", () => {
    const off = airRig(false);
    off.menu(5000);
    expect(off.log).toEqual([]);
    expect(off.controller.hoverSummary().menus).toBe(0);
    const on = airRig();
    on.menu(5000, "touch");
    expect(on.log).toEqual([]);
  });

  it("omits tilt and whole-pixel detail in onDebug when debugDetail returns false", () => {
    const el = new StandInElement();
    const records: Array<{
      type: string;
      coalesced: number;
      tiltSource: string;
      ownTilts: number;
    }> = [];
    const controller = new PointerController(
      el as unknown as HTMLElement,
      (x, y) => ({ x, y }),
      {
        onStart: () => undefined,
        onMove: () => undefined,
        onEnd: () => undefined,
        onCancel: () => undefined,
        onDebug: (r) => records.push(r),
      },
      { route: () => "draw", debugDetail: () => false },
    );
    controller.attach();
    el.listeners.get("pointerdown")?.(eventFor(1, "pen", { x: 10, y: 10, t: 0, pressure: 0.5 }));
    el.listeners.get("pointermove")?.(eventFor(1, "pen", { x: 20, y: 20, t: 8, pressure: 0.5 }));
    el.listeners.get("pointerup")?.(eventFor(1, "pen", { x: 20, y: 20, t: 16, pressure: 0 }));
    expect(records.map((r) => [r.type, r.coalesced, r.tiltSource, r.ownTilts])).toEqual([
      ["down", 0, "none", 0],
      ["move", 1, "none", 0],
      ["up", 0, "none", 0],
    ]);
    controller.detach();
  });
});

describe("how often the pen is sampled (sample-rate.ts)", () => {
  /** A pen stroke of `samples` samples `gapMs` apart, one an event, as the AiPaper Mini sends them. */
  function write(rig: Rig, id: number, t0: number, samples: number, gapMs: number): void {
    rig.pen("pointerdown", id, { x: 10, y: 10, t: t0 });
    for (let i = 1; i < samples; i++) {
      const at = { x: 10 + i * 3, y: 10, t: t0 + i * gapMs };
      rig.pen("pointermove", id, { ...at, coalesced: [at] });
    }
    rig.pen("pointerup", id, { x: 10 + samples * 3, y: 10, t: t0 + samples * gapMs });
  }

  it("learns a ~70 Hz pen as sparse from its strokes", () => {
    const rig = new Rig();
    expect(rig.controller.penSampleHz).toBeNull();
    expect(rig.controller.penSparse).toBe(false);
    for (let s = 0; s < 3; s++) write(rig, s + 1, s * 10_000, 40, 14);
    expect(rig.controller.penSampleHz).toBe(71);
    expect(rig.controller.penSparse).toBe(true);
  });

  it("does not take a 240 Hz pen for sparse", () => {
    const rig = new Rig();
    for (let s = 0; s < 3; s++) write(rig, s + 1, s * 10_000, 40, 1000 / 240);
    expect(rig.controller.penSampleHz).toBe(240);
    expect(rig.controller.penSparse).toBe(false);
  });

  it("learns nothing from a mouse", () => {
    const rig = new Rig();
    for (let s = 0; s < 3; s++) {
      const t0 = s * 10_000;
      rig.fire("pointerdown", 1, "mouse", { x: 0, y: 0, t: t0 });
      for (let i = 1; i < 40; i++)
        rig.fire("pointermove", 1, "mouse", { x: i, y: 0, t: t0 + i * 14 });
      rig.fire("pointerup", 1, "mouse", { x: 40, y: 0, t: t0 + 600 });
    }
    expect(rig.controller.penSampleHz).toBeNull();
  });
});
