import { describe, expect, it } from "vitest";
import { pageCallStatus, parsePageCall } from "../../src/recognition/ask-page-calls";

const wrong = (match: RegExp) => ({ error: expect.stringMatching(match) });

describe("Ask AI's page calls", () => {
  it("reads a page's objects, also of a notebook made in the chat", () => {
    expect(parsePageCall("read_objects", { page: 2 }, 3)).toEqual({
      tool: "read_objects",
      page: 2,
      from: 0,
    });
    expect(parsePageCall("read_objects", { page: 4 }, 3)).toMatchObject(wrong(/no page 4/));
    expect(parsePageCall("read_objects", { page: "x" }, 3)).toMatchObject(wrong(/page number/));
    // How many pages another notebook has is seen when the call runs.
    expect(
      parsePageCall("read_objects", { page: 9, from: 150, notebook: " A/B.notebook.md " }, 3),
    ).toEqual({ tool: "read_objects", page: 9, from: 150, notebook: "A/B.notebook.md" });
    expect(parsePageCall("nothing", {}, 3)).toBeNull();
  });

  it("points by id, underlined unless asked otherwise, and by place without one", () => {
    const spots = [
      { id: "ink:s1/2", comment: " No " },
      { x: 0.1, y: 0.2, comment: "There" },
      { x: 0.9, y: -0.02, width: 0.5, height: 0.1, mark: "circle" },
    ];
    expect(parsePageCall("point_out", { page: 1, spots }, 1)).toEqual({
      tool: "point_out",
      page: 1,
      spots: [
        { id: "ink:s1/2", mark: "underline", comment: "No" },
        { x: 0.1, y: 0.2, width: 0, height: 0, mark: "none", comment: "There" },
        { x: 0.9, y: 0, width: expect.closeTo(0.1, 6), height: 0.1, mark: "circle", comment: "" },
      ],
    });
  });

  it("says every spot that is wrong at once, and marks nothing", () => {
    const call = (spots: unknown) => parsePageCall("point_out", { page: 1, spots }, 1);
    expect(
      call([{ id: "ink:s1" }, {}, { id: "a", mark: "star" }, { x: 0, y: 0, mark: "box" }]),
    ).toEqual({
      error: [
        'Spot 2: give a "comment" or a "mark".',
        'Spot 3: "mark" must be one of none, underline, circle, box, highlight.',
        'Spot 4: a mark without an id needs "width" and "height".',
        "Nothing was marked.",
      ].join("\n"),
    });
    expect(call([{ comment: "x" }])).toMatchObject(wrong(/give an "id"/));
    expect(call([{ id: "a", comment: "x".repeat(601) }])).toMatchObject(wrong(/too long/));
    expect(call([])).toMatchObject(wrong(/1 to 20/));
    expect(call(Array.from({ length: 21 }, () => ({ id: "a" })))).toMatchObject(wrong(/1 to 20/));
    expect(parsePageCall("point_out", { page: 2, spots: [] }, 1)).toMatchObject(wrong(/no page/));
  });

  it("adds pages on the paper asked for", () => {
    const pages = [{ paper: "Ruled narrow", color: "Yellow", orientation: "landscape" }, {}];
    expect(parsePageCall("add_pages", { pages }, 4)).toEqual({
      tool: "add_pages",
      after: null,
      pages: [{ paper: "ruled-narrow", color: "yellow", landscape: true }, {}],
    });
    expect(parsePageCall("add_pages", { after: 0, pages: [{}] }, 4)).toMatchObject({ after: 0 });
    expect(parsePageCall("add_pages", { after: 5, pages: [{}] }, 4)).toMatchObject(wrong(/after/));
    expect(
      parsePageCall("add_pages", { after: 5, pages: [{}], notebook: "N.notebook.md" }, 4),
    ).toMatchObject({ after: 5, notebook: "N.notebook.md" });
    expect(parsePageCall("add_pages", { pages: [{}, { size: "huge" }] }, 4)).toMatchObject(
      wrong(/Page 2 of the list: "size".*Nothing was added/),
    );
    expect(parsePageCall("add_pages", { pages: [] }, 4)).toMatchObject(wrong(/1 to 60/));
  });

  it("changes the paper of pages, each once, and needs to know to what", () => {
    expect(parsePageCall("set_paper", { pages: [2, 2, 1, 9], paper: "own:Lab book" }, 3)).toEqual({
      tool: "set_paper",
      pages: [2, 1],
      wish: { own: "Lab book" },
    });
    expect(parsePageCall("set_paper", { pages: [1] }, 3)).toMatchObject(wrong(/Give a paper/));
    expect(parsePageCall("set_paper", { pages: [9], size: "a5" }, 3)).toMatchObject(wrong(/pages/));
    expect(parsePageCall("set_paper", { pages: [1], orientation: "up" }, 3)).toMatchObject(
      wrong(/orientation/),
    );
  });

  it("says what is happening", () => {
    const pages = [{}, {}];
    expect(pageCallStatus({ tool: "add_pages", after: null, pages })).toBe("Adding 2 pages…");
    expect(pageCallStatus({ tool: "point_out", page: 3, spots: [] })).toBe("Marking page 3…");
    expect(pageCallStatus({ tool: "read_objects", page: 3, from: 0 })).toMatch(/on page 3/);
    expect(pageCallStatus({ tool: "set_paper", pages: [1], wish: {} })).toMatch(/paper/);
  });
});
