/** A pen's ink that waits for no frame (src/input/frameless.ts, FineNotes#427). */
import { describe, expect, it } from "vitest";
import { FrameWait, LATE_FRAME_MS, writesFrameless } from "../../src/input/frameless";
import { PointerController } from "../../src/input/pointer-controller";

type Sample = { x: number; y: number; t: number };

/** A controller on a stand-in element, its strokes written down. */
function rig(rawMoves: boolean) {
  const heard = new Map<string, (event: unknown) => void>();
  const strokes: string[][] = [];
  const element = {
    addEventListener: (type: string, fn: (event: unknown) => void) => heard.set(type, fn),
    removeEventListener: (type: string) => heard.delete(type),
    setPointerCapture: () => undefined,
    hasPointerCapture: () => false,
    releasePointerCapture: () => undefined,
  };
  const at = (s: { x: number; y: number }): string => `${s.x},${s.y}`;
  const controller = new PointerController(
    element as unknown as HTMLElement,
    (x, y) => ({ x, y }),
    {
      onStart: (s) => strokes.push([at(s)]),
      onMove: (list) => strokes.at(-1)?.push(...list.map(at)),
      onEnd: () => strokes.at(-1)?.push("end"),
      onCancel: () => strokes.at(-1)?.push("cancel"),
    },
    { rawMoves },
  );
  controller.attach();
  const event = (s: Sample, pointerType: string, taken: Sample[] = []): unknown => ({
    pointerId: pointerType === "pen" ? 1 : 2,
    pointerType,
    clientX: s.x,
    clientY: s.y,
    timeStamp: s.t,
    pressure: 0.5,
    tiltX: 0,
    tiltY: 0,
    button: 0,
    buttons: 1,
    preventDefault: () => undefined,
    getCoalescedEvents: () => taken.map((each) => event(each, pointerType)),
  });
  const fire = (type: string, s: Sample, taken: Sample[] = [], pointerType = "pen"): void =>
    heard.get(type)?.(event(s, pointerType, taken));
  return { heard, strokes, controller, fire };
}

const P = (n: number): Sample => ({ x: n, y: 0, t: n });

describe("a pen's stroke from its raw moves", () => {
  it("has every sample before any frame, and none twice when the held moves come", () => {
    const { strokes, fire } = rig(true);
    fire("pointerdown", P(0));
    for (let i = 1; i <= 4; i++) fire("pointerrawupdate", P(i), [P(i)]);
    expect(strokes).toEqual([["0,0", "1,0", "2,0", "3,0", "4,0"]]);
    // At the lift the browser lets go of the one move it held, the whole stroke in it.
    fire("pointermove", P(4), [P(1), P(2), P(3), P(4)]);
    fire("pointerup", P(5));
    expect(strokes).toEqual([["0,0", "1,0", "2,0", "3,0", "4,0", "end"]]);
  });

  it("keeps to the moves where no raw ones come, in each stroke anew", () => {
    const { strokes, fire } = rig(true);
    fire("pointerdown", P(0));
    fire("pointerrawupdate", P(1), [P(1)]);
    fire("pointerup", P(2));
    fire("pointerdown", P(10));
    fire("pointermove", P(12), [P(11), P(12)]);
    fire("pointerup", P(13));
    expect(strokes[1]).toEqual(["10,0", "11,0", "12,0", "end"]);
  });

  it("leaves a mouse, and a pen in the air, to the moves", () => {
    const { strokes, fire } = rig(true);
    fire("pointerrawupdate", P(1), [P(1)]);
    expect(strokes).toEqual([]);
    fire("pointerdown", P(0), [], "mouse");
    fire("pointerrawupdate", P(1), [P(1)], "mouse");
    fire("pointermove", P(1), [P(1)], "mouse");
    expect(strokes).toEqual([["0,0", "1,0"]]);
  });

  it("is not listened to elsewhere, nor after the controller let go", () => {
    expect(rig(false).heard.has("pointerrawupdate")).toBe(false);
    const { heard, controller } = rig(true);
    expect(heard.has("pointerrawupdate")).toBe(true);
    controller.detach();
    expect(heard.has("pointerrawupdate")).toBe(false);
  });
});

describe("a late frame", () => {
  it("is not waited for, where that is watched", () => {
    const wait = new FrameWait(true);
    wait.asked(1000);
    expect(wait.late(1000 + LATE_FRAME_MS - 1)).toBe(false);
    expect(wait.late(1000 + LATE_FRAME_MS)).toBe(true);
    expect(new FrameWait(false).late(1e6)).toBe(false);
  });

  it("is watched on Linux computers only", () => {
    expect(writesFrameless({ isLinux: true, isMobile: false })).toBe(true);
    expect(writesFrameless({ isLinux: true, isMobile: true })).toBe(false);
    expect(writesFrameless({ isLinux: false, isMobile: false })).toBe(false);
  });
});
