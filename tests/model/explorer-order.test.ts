import { describe, expect, it } from "vitest";
import { type ExplorerRow, explorerOrder } from "../../src/model/explorer-order";

const row = (kind: ExplorerRow["kind"], name: string, mtime = 0, ctime = 0): ExplorerRow => ({
  kind,
  name,
  mtime,
  ctime,
});

function order(rows: ExplorerRow[], sortOrder: unknown): string[] | null {
  return explorerOrder(rows, sortOrder)?.map((i) => rows[i].name) ?? null;
}

// As Obsidian hands them over: folders by name, whatever the order is.
const FOLDERS = [
  row("folder", "Archive"),
  row("notebook", "Biology", 30, 3),
  row("notebook", "Physics 10", 10, 6),
  row("notebook", "physics 2", 50, 1),
  row("folder", "Work"),
];
const APPLE = row("file", "Apple", 20, 5);
const MATHS = row("file", "Maths", 40, 2);
const ZOO = row("file", "Zoo", 5, 4);

describe("explorerOrder", () => {
  it.each([
    ["alphabetical", [APPLE, MATHS, ZOO]],
    ["alphabeticalReverse", [ZOO, MATHS, APPLE]],
    ["byModifiedTime", [MATHS, APPLE, ZOO]],
    ["byModifiedTimeReverse", [ZOO, APPLE, MATHS]],
    ["byCreatedTime", [APPLE, ZOO, MATHS]],
    ["byCreatedTimeReverse", [MATHS, ZOO, APPLE]],
  ])("sorts notebooks among the files: %s", (sortOrder, files) => {
    const expected: Record<string, string[]> = {
      alphabetical: ["Apple", "Biology", "Maths", "physics 2", "Physics 10", "Zoo"],
      alphabeticalReverse: ["Zoo", "Physics 10", "physics 2", "Maths", "Biology", "Apple"],
      byModifiedTime: ["physics 2", "Maths", "Biology", "Apple", "Physics 10", "Zoo"],
      byModifiedTimeReverse: ["Zoo", "Physics 10", "Apple", "Biology", "Maths", "physics 2"],
      byCreatedTime: ["Physics 10", "Apple", "Zoo", "Biology", "Maths", "physics 2"],
      byCreatedTimeReverse: ["physics 2", "Maths", "Biology", "Zoo", "Apple", "Physics 10"],
    };
    // Ordinary folders stay in front, in Obsidian's order.
    expect(order([...FOLDERS, ...files], sortOrder)).toEqual([
      "Archive",
      "Work",
      ...expected[sortOrder],
    ]);
  });

  it("sorts notebooks where there are no files", () => {
    expect(order(FOLDERS, "alphabeticalReverse")).toEqual([
      "Archive",
      "Work",
      "Physics 10",
      "physics 2",
      "Biology",
    ]);
  });

  it("puts a notebook before a file of its name, in both directions", () => {
    const rows = [row("notebook", "Maths"), row("file", "Maths")];
    expect(explorerOrder(rows, "alphabetical")).toEqual([0, 1]);
    expect(explorerOrder(rows, "alphabeticalReverse")).toEqual([0, 1]);
  });

  it("leaves a list without notebooks alone", () => {
    expect(explorerOrder([row("folder", "Work"), APPLE], "alphabetical")).toBeNull();
    expect(explorerOrder([], "alphabetical")).toBeNull();
  });

  it("leaves an order it does not know alone", () => {
    for (const unknown of [undefined, null, 3, "manual", "toString"]) {
      expect(explorerOrder([...FOLDERS, APPLE, MATHS], unknown)).toBeNull();
    }
  });

  it("leaves a list that is not in Obsidian's order alone", () => {
    const biology = FOLDERS[1];
    // A folder after a file: another plugin mixed them already.
    expect(explorerOrder([APPLE, biology, ZOO], "alphabetical")).toBeNull();
    // Files in an order of someone's own.
    expect(explorerOrder([biology, ZOO, APPLE], "alphabetical")).toBeNull();
  });

  it("leaves a list with a missing time alone, but only when sorting by it", () => {
    const timeless: ExplorerRow = { kind: "notebook", name: "New" };
    expect(explorerOrder([timeless, MATHS, APPLE], "byModifiedTime")).toBeNull();
    const file: ExplorerRow = { kind: "file", name: "New" };
    expect(explorerOrder([FOLDERS[1], file], "byCreatedTime")).toBeNull();
    expect(order([timeless, APPLE, ZOO], "alphabetical")).toEqual(["Apple", "New", "Zoo"]);
  });
});
