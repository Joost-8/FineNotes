/** `src/input/stylus-only-tap.ts`: the double tap that ends Stylus only, and all that must not (discussion #522). */

import { describe, expect, it } from "vitest";
import { StylusOnlyTap, type StylusOnlyTouch } from "../../src/input/stylus-only-tap";

function rig(): {
  tap: StylusOnlyTap;
  fired: string[];
  pen: { at: number | null };
  down: (id: number, t: number, more?: Partial<StylusOnlyTouch>) => void;
  quick: (id: number, t: number, more?: Partial<StylusOnlyTouch>) => void;
} {
  const fired: string[] = [];
  const pen: { at: number | null } = { at: null };
  const tap = new StylusOnlyTap(
    (x, y) => fired.push(`${x},${y}`),
    () => pen.at,
  );
  const down = (id: number, t: number, more: Partial<StylusOnlyTouch> = {}): void =>
    tap.down({ id, x: 100, y: 100, t, contact: 30, primary: true, wanted: true, ...more });
  const quick = (id: number, t: number, more: Partial<StylusOnlyTouch> = {}): void => {
    down(id, t, more);
    tap.up(id, t + 60);
  };
  return { tap, fired, pen, down, quick };
}

describe("the double tap that ends Stylus only", () => {
  it("is two short taps of one finger, close together; a third starts afresh", () => {
    const r = rig();
    r.quick(1, 1000);
    expect(r.fired).toEqual([]);
    r.quick(2, 1200, { x: 120 });
    expect(r.fired).toEqual(["120,100"]);
    r.quick(3, 1400);
    expect(r.fired).toHaveLength(1);
  });

  it("is not two taps far apart in time or place", () => {
    const r = rig();
    r.quick(1, 1000);
    r.quick(2, 1500);
    r.quick(3, 1700, { x: 160 });
    expect(r.fired).toEqual([]);
  });

  it("is not a hand that rests, slides, is wide, grows wide or is taken by the system", () => {
    const spoil: Array<(r: ReturnType<typeof rig>) => void> = [
      (r) => {
        r.down(2, 1200);
        r.tap.up(2, 1600);
      },
      (r) => {
        r.down(2, 1200);
        r.tap.move(2, 112, 100);
        r.tap.up(2, 1260);
      },
      (r) => r.quick(2, 1200, { contact: 120 }),
      (r) => {
        r.down(2, 1200);
        r.tap.move(2, 100, 100, 120);
        r.tap.up(2, 1260);
      },
      (r) => {
        r.down(2, 1200);
        r.tap.cancel(2);
      },
      (r) => r.quick(2, 1200, { wanted: false }),
    ];
    for (const second of spoil) {
      const r = rig();
      r.quick(1, 1000);
      second(r);
      // Nor does the tap after it pair with the first.
      r.quick(9, 1300);
      expect(r.fired).toEqual([]);
    }
  });

  it("never comes while another touch is on the glass", () => {
    const r = rig();
    r.down(1, 1000);
    r.quick(2, 3000, { primary: false });
    r.quick(3, 3200, { primary: false });
    expect(r.fired).toEqual([]);
    // Where the browser does not say which touch is alone, the ones down are counted.
    const own = rig();
    own.down(1, 1000, { primary: undefined });
    own.quick(2, 3000, { primary: undefined });
    own.quick(3, 3200, { primary: undefined });
    expect(own.fired).toEqual([]);
    own.tap.up(1, 4000);
    own.quick(4, 4100, { primary: undefined });
    own.quick(5, 4300, { primary: undefined });
    expect(own.fired).toHaveLength(1);
  });

  it("a second finger landing spoils a tap under way", () => {
    const r = rig();
    r.quick(1, 1000);
    r.down(2, 1200);
    r.down(3, 1210, { primary: false });
    r.tap.up(2, 1260);
    r.tap.up(3, 1270);
    expect(r.fired).toEqual([]);
  });

  it("a touch whose lift was never heard does not block it for ever", () => {
    const r = rig();
    r.down(1, 1000);
    r.quick(2, 5000);
    r.quick(3, 5200);
    expect(r.fired).toHaveLength(1);
  });

  it("waits until the pen has been away a while, before the first tap and since", () => {
    const r = rig();
    r.pen.at = 1000;
    r.quick(1, 2400);
    r.quick(2, 2600);
    expect(r.fired).toEqual([]);
    r.quick(3, 4000);
    r.pen.at = 4100;
    r.quick(4, 4200);
    expect(r.fired).toEqual([]);
    r.quick(5, 5600);
    r.quick(6, 5800);
    expect(r.fired).toHaveLength(1);
  });
});
