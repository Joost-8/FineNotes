import { describe, expect, it } from "vitest";
import { recentNotebooks } from "../../src/model/recent-notebooks";

const at = (time: number) => ({ page: "p1", index: 0, at: time });
const books = [
  { path: "Maths/Algebra.notebook.md", edited: 10 },
  { path: "Physics.notebook.md", edited: 30 },
  { path: "Old.notebook.md", edited: 1 },
];
const names = (list: { name: string }[]) => list.map(({ name }) => name);

describe("recentNotebooks", () => {
  it("goes by the later of edited and read", () => {
    expect(names(recentNotebooks(books, {}, new Set()))).toEqual(["Physics", "Algebra", "Old"]);
    const read = { "Old.notebook.md": at(50) };
    expect(names(recentNotebooks(books, read, new Set()))).toEqual(["Old", "Physics", "Algebra"]);
  });

  it("marks one that has a tab", () => {
    const open = new Set(["Maths/Algebra.notebook.md"]);
    expect(recentNotebooks(books, {}, open).map((b) => b.open)).toEqual([false, true, false]);
  });

  it("leaves out what is hidden on Home, a folder with all in it", () => {
    expect(names(recentNotebooks(books, {}, new Set(), ["Maths"]))).toEqual(["Physics", "Old"]);
  });

  it("leaves out practice sheets and the inbox, as Home does", () => {
    const more = [
      { path: "My sheet.practice.md", edited: 90 },
      { path: "FineNotes inbox/New.notebook.md", edited: 80 },
    ];
    expect(names(recentNotebooks([...books, ...more], {}, new Set()))[0]).toBe("Physics");
  });

  it("stops at the count, and ties go by name", () => {
    const same = ["c", "a", "b"].map((n) => ({ path: `${n}.notebook.md`, edited: 5 }));
    expect(names(recentNotebooks(same, {}, new Set(), [], 2))).toEqual(["a", "b"]);
  });
});
