import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("obsidian", () => import("../fakes/obsidian"));

import type { Stroke } from "../../src/model/document";
import type { Written } from "../../src/recognition/writer/sampler";
import { type Line, writerLine } from "../recognition/writer/fixture";

/**
 * Beautify and writing known text, with a writer that writes zig-zags and a
 * Grape that says what the test wants: it reads every line's curves right, and
 * in the finished strokes what `finished` holds (then the text).
 */

/** Rows for `text`, as the model gives them: per letter a move, a stroke down and one up. */
function rowsFor(text: string): Written {
  const rows: number[][] = [];
  const char: number[] = [];
  const row = (dx: number, dy: number, up: boolean, i: number): void => {
    rows.push([dx, dy, dx / 3, dy / 3, -dx / 3, -dy / 3, 0, 0, 0, up ? 1 : 0]);
    char.push(i);
  };
  Array.from(text).forEach((ch, i) => {
    if (ch === " ") return row(0.3, 0, true, i);
    row(0.08, 0.389, true, i);
    row(0.15, -0.389, false, i);
    row(0.15, 0.389, false, i);
    row(0, -0.389, true, i);
  });
  return { x: Float32Array.from(rows.flat()), n: rows.length, char: Int32Array.from(char) };
}

/** Every text the writer was asked for, in order. */
let wrote: string[] = [];

vi.mock("../../src/recognition/writer/client", () => ({
  WriterClient: class {
    ensureModel = (): Promise<void> => Promise.resolve();
    write(text: string): Promise<Written> {
      wrote.push(text);
      return Promise.resolve(rowsFor(text));
    }
  },
}));
vi.mock("../../src/recognition/writer/manifest", async (original) => ({
  ...(await original<object>()),
  manifestFormat: () => 1,
  parseManifest: () => ({
    manifest: {
      kind: "fake",
      graphs: {},
      rows: { tol: 0.01, norm: "core" },
      reference: { lines: 1 },
      sampling: { guidance: 1, tries: 1 },
      chars: ["", ..." abcdefghijklmnopqrstuvwxyz0123456789+"],
    },
  }),
}));
vi.mock("../../src/recognition/writer/kinds", () => ({
  WRITER_KINDS: new Map(),
  kindFor: () => ({
    kind: {
      graphs: {},
      pick: (_: string, pool: unknown[]) => pool.slice(0, 1),
      reference: () => 1,
    },
  }),
}));
vi.mock("../../src/view/handwriting-learning", () => ({
  readAllPracticeLines: () =>
    Promise.resolve({
      lines: Array.from({ length: 12 }, () => ({ text: "the quick brown fox", strokes: [] })),
      sources: [{ path: "a", lines: 12 }],
    }),
  writePracticePage: () => Promise.resolve(),
}));

const { NeatenService } = await import("../../src/view/neaten");
const { neatenCommandFor } = await import("../../src/model/neaten-commands");

const TEXT = "good warm food here";

function serviceWith(line: Line, finished: string[]) {
  /** What was read as finished ink: its strokes' start times. */
  const read: (number | null | undefined)[][] = [];
  const letters = Array.from(TEXT);
  const handwriting = {
    readForNeaten: () => {
      let at = -1;
      return Promise.resolve([
        {
          text: TEXT,
          greedy: TEXT,
          chars: letters.map((char) => ({
            char,
            strokes: char === " " ? [] : [++at],
            confidence: 1,
            alternatives: [],
          })),
          wordStrokes: line.words.map((_, w) => [0, 1, 2, 3].map((i) => w * 4 + i)),
        },
      ]);
    },
    tagLines: (lines: unknown[]) =>
      Promise.resolve({ rowsMatch: true, lines: lines.map(() => ({ text: "", n: 0 })) }),
    readRows: () => Promise.resolve(wrote.at(-1)),
    readRowsSure: () => {
      const text = wrote.at(-1) ?? "";
      return Promise.resolve({ text, sure: Array.from(text, () => 1) });
    },
    readFinished: (strokes: { t0?: number | null }[]) => {
      read.push(strokes.map((s) => s.t0));
      return Promise.resolve(finished.shift() ?? "");
    },
  };
  const service = new NeatenService({
    app: { vault: { getFileByPath: () => null } },
    models: {
      register: () => ({
        state: { kind: "ready" },
        check: () => Promise.resolve(),
        bytes: () => Promise.resolve(new TextEncoder().encode("{}").buffer),
      }),
    },
    handwriting,
    lexicon: () => null,
    answers: () => Promise.resolve([]),
    learningHost: () => ({}),
    pauseOcr: () => Promise.resolve(() => {}),
    neatness: () => 0.5,
  } as unknown as ConstructorParameters<typeof NeatenService>[0]);
  return { service, read };
}

const request = (line: Line, word?: string) => ({
  pageId: "p1",
  strokes: line.strokes as unknown as Stroke[],
  selected: new Set(line.strokes.map((s) => s.id)),
  rules: null,
  stop: () => false,
  word,
});

beforeEach(() => {
  wrote = [];
});

describe("Beautify reads the strokes it puts on the page", () => {
  it("writes a word that reads wrong there again on its own, and no other", async () => {
    const line = writerLine(40, 100);
    const { service } = serviceWith(line, ["good warm foad here", TEXT, TEXT]);
    const outcome = await service.run(request(line));
    expect(wrote).toEqual([TEXT, "food"]);
    expect(outcome.kind).toBe("done");
    if (outcome.kind !== "done") return;
    expect(new Set(outcome.edit.removed)).toEqual(new Set(line.words.flat()));
  });

  it("keeps the writer's own ink for a word that still reads wrong after three tries", async () => {
    const line = writerLine(40, 100);
    const { service } = serviceWith(line, Array(5).fill("good warm foad here"));
    const outcome = await service.run(request(line));
    expect(wrote).toEqual([TEXT, "food", "food", "food"]);
    expect(outcome.kind).toBe("done");
    if (outcome.kind !== "done") return;
    for (const id of line.words[2]) expect(outcome.edit.removed).not.toContain(id);
    for (const id of line.words[1]) expect(outcome.edit.removed).toContain(id);
  });

  it("puts a word back that reads wrong once it stands on the page", async () => {
    const line = writerLine(40, 100);
    const { service, read } = serviceWith(line, [TEXT, "good worm food here", TEXT]);
    const outcome = await service.run(request(line));
    expect(wrote).toEqual([TEXT]);
    expect(read).toHaveLength(3);
    if (outcome.kind !== "done") throw new Error(outcome.kind);
    for (const id of line.words[1]) expect(outcome.edit.removed).not.toContain(id);
    for (const id of line.words[2]) expect(outcome.edit.removed).toContain(id);
    const all = serviceWith(line, [TEXT, "x"]);
    expect((await all.service.run(request(line))).kind).toBe("tidy");
  });

  it("gives the new strokes the time of the ink they replace, so the line reads in order", async () => {
    const line = writerLine(40, 100);
    const { service } = serviceWith(line, Array(5).fill("good warm foad here"));
    const outcome = await service.run(request(line));
    if (outcome.kind !== "done") throw new Error(outcome.kind);
    let n = 0;
    const strokes = line.strokes as unknown as Stroke[];
    const page = { id: "p1", strokes: [...strokes] };
    neatenCommandFor("p1", strokes, outcome.edit, outcome.style, () => `x${++n}`)?.apply({
      pages: [page],
    } as never);
    const middle = (s: Stroke): number => s.pts[0];
    const inTime = [...page.strokes].sort((a, b) => (a.t0 ?? 0) - (b.t0 ?? 0));
    expect(inTime.map(middle)).toEqual(inTime.map(middle).sort((a, b) => a - b));
    // A pen's pauses, not the 1 ms that read as no way between the strokes at all.
    const gaps = inTime.slice(1).map((s, i) => (s.t0 ?? 0) - (inTime[i].t0 ?? 0));
    expect(Math.min(...gaps)).toBeGreaterThan(50);
  });

  it("writes a held word again, and leaves it as it was when it never reads right", async () => {
    const line = writerLine(40, 100);
    const held = line.words[2][0];
    const again = serviceWith(line, ["foad", "food"]);
    expect((await again.service.run(request(line, held))).kind).toBe("done");
    expect(wrote).toEqual(["food", "food"]);
    wrote = [];
    const never = serviceWith(line, ["foad", "foad", "foad"]);
    expect((await never.service.run(request(line, held))).kind).toBe("nothing");
    expect(wrote).toEqual(["food", "food", "food"]);
  });
});

describe("known text is read as the strokes it becomes", () => {
  const line = writerLine(40, 100);

  it("writes a misread word of typed text again, keeping the best try", async () => {
    const { service, read } = serviceWith(line, ["good foad", "good food"]);
    const known = await service.writeKnown(["good food"], { attempts: 3, fixWords: true });
    expect(wrote).toEqual(["good food", "food"]);
    expect([...(known?.rewritten[0].keys() ?? [])]).toEqual([1]);
    // A text box's strokes get no times, so they are read without.
    expect(read[0].every((t) => t === null)).toBe(true);
    wrote = [];
    const never = serviceWith(line, Array(4).fill("good foad"));
    const kept = await never.service.writeKnown(["good food"], { attempts: 3, fixWords: true });
    expect(wrote).toEqual(["good food", "food", "food", "food"]);
    expect(kept?.lines).toHaveLength(1);
    expect(kept?.rewritten[0].size).toBe(0);
  });

  it("leaves a mark it draws with the pen alone", async () => {
    const { service } = serviceWith(line, ["good t food"]);
    await service.writeKnown(["good + food"], { attempts: 3, fixWords: true });
    expect(wrote).toEqual(["good + food"]);
  });

  it("writes a corrected word again until its strokes read right, else keeps the best", async () => {
    const { service } = serviceWith(line, ["friena", "friend"]);
    expect(await service.writeKnown(["friend"], { attempts: 3 })).not.toBeNull();
    expect(wrote).toEqual(["friend", "friend"]);
    wrote = [];
    const never = serviceWith(line, ["xxxxxx", "friena", "xxxxxx"]);
    expect(await never.service.writeKnown(["friend"], { attempts: 3 })).not.toBeNull();
    expect(wrote).toHaveLength(3);
  });

  it("gives an answer up when its strokes never read as the number", async () => {
    const { service } = serviceWith(line, ["17", "17", "17"]);
    expect(await service.writeKnown(["12"], { exact: true })).toBeNull();
    const right = serviceWith(line, ["17", "12"]);
    expect(await right.service.writeKnown(["12"], { exact: true })).not.toBeNull();
  });
});
