import { describe, expect, it, vi } from "vitest";
import type { Page } from "../../src/model/document";
import {
  collectPageText,
  holdsPhrase,
  matchText,
  fold,
  hasTranscripts,
  pageFromSubpath,
  pageInThisNotebook,
  queryTerms,
  searchPages,
  folderNotebookSidecarPath,
  transcriptSidecarPath,
  transcriptsByKey,
} from "../../src/search/notebook-search";
import { updatePageTranscripts } from "../../src/recognition/page-transcripts";

function page(id: string, boxes: string[] = []): Page {
  return {
    id,
    kind: "page",
    geometry: { width: 1024, height: 1448 },
    backdrop: { kind: "blank" },
    strokes: [],
    images: [],
    textBoxes: boxes.map((text, i) => ({
      id: `${id}-t${i}`,
      x: 0,
      y: 0,
      w: 400,
      h: 40,
      text,
      fontSize: 20,
      color: "#000",
    })),
  } as unknown as Page;
}

/** The transcript server's file, as `buildTranscript` in GoodObsidian-transcripts writes it. */
const SIDECAR = [
  "---",
  "goodobsidian-transcript: true",
  'source: "[[Test.ink]]"',
  "---",
  "# Test — transcript",
  "",
  "_Written by the GoodObsidian transcript server from your handwriting. A page's entry is replaced when that page changes._",
  "",
  "## Page 1 · [[Test.ink|open]]",
  "<!--goodobsidian-page p1 abc-->",
  "Test",
  "",
  "## Page 2 · [[Test.ink|open]]",
  "<!--goodobsidian-page p2 def-->",
  "[sketch: a rectangle outline]",
  "",
  "What is the best way to transcribe my handwriting. It's pretty ugly, so I guess it can be hard to decypher.",
  "",
].join("\n");

describe("transcriptsByKey", () => {
  it("reads the sidecar without leaking the next page's heading into a page", () => {
    const map = transcriptsByKey(SIDECAR);
    expect(map.get("p1")).toBe("Test");
    expect(map.get("p2")).toMatch(/^\[sketch: a rectangle outline\]\n\nWhat is the best way/);
    expect(map.get("p2")).not.toContain("## Page");
  });

  it("reads the note's own text layer", () => {
    const section = updatePageTranscripts(
      null,
      ["a", "b"],
      [{ key: "b", text: "mitochondria is the powerhouse", hash: "h" }],
    );
    expect(transcriptsByKey(section).get("b")).toBe("mitochondria is the powerhouse");
  });

  it("is empty for nothing", () => {
    expect(transcriptsByKey(null).size).toBe(0);
    expect(transcriptsByKey("just prose, no markers").size).toBe(0);
  });
});

describe("searchPages", () => {
  const pages = [page("p1"), page("p2"), page("p3", ["Lab report: Éclair ﬁgures", "second box"])];
  const index = collectPageText(pages, null, SIDECAR);

  it("finds a word in the sidecar transcript and names its page", () => {
    const hits = searchPages(index, "decypher");
    expect(hits.map((h) => h.pageIndex)).toEqual([1]);
    expect(hits[0].snippets[0]).toMatchObject({ kind: "handwriting", match: "decypher" });
    expect(hits[0].snippets[0].before).toMatch(/hard to $/);
  });

  it("finds typed text boxes, ignoring case, accents and ligatures", () => {
    const hits = searchPages(index, "eclair FIGURES");
    expect(hits.map((h) => h.pageIndex)).toEqual([2]);
    // Snippets show the original spelling; typed in order, the words are one phrase.
    expect(hits[0].snippets.map((s) => s.match)).toEqual(["Éclair ﬁgures"]);
    expect(searchPages(index, "figures eclair")[0].snippets.map((s) => s.match)).toEqual([
      "Éclair",
      "ﬁgures",
    ]);
    expect(hits[0].snippets[0].kind).toBe("text");
  });

  it("needs every word on the page, in any order", () => {
    expect(searchPages(index, "ugly handwriting").map((h) => h.pageIndex)).toEqual([1]);
    expect(searchPages(index, "ugly eclair")).toEqual([]);
  });

  it("lists pages in order and counts every occurrence", () => {
    const hits = searchPages(index, "test");
    expect(hits.map((h) => h.pageIndex)).toEqual([0]);
    expect(searchPages(index, "the")[0].count).toBeGreaterThanOrEqual(1);
  });

  it("caps snippets but not the count", () => {
    const busy = collectPageText([page("x", ["a a a a a"])], null, null);
    const [hit] = searchPages(busy, "a");
    expect(hit.count).toBe(5);
    expect(hit.snippets).toHaveLength(3);
  });

  it("folds each page's text once, not again at every keystroke (research/SCALE.md)", () => {
    const fresh = collectPageText(pages, null, SIDECAR);
    const first = searchPages(fresh, "dec");
    const normalize = vi.spyOn(String.prototype, "normalize");
    try {
      expect(searchPages(fresh, "decy")).toEqual(searchPages(index, "decy"));
      expect(searchPages(fresh, "dec")).toEqual(first);
      // No page text is folded again, and the ASCII queries fold without
      // normalising at all (#353).
      expect(normalize.mock.calls.length).toBe(0);
    } finally {
      normalize.mockRestore();
    }
  });

  it("searches a PDF page's printed text, after the page's own (#112)", () => {
    const pages = [page("p1", ["typed note"]), page("p2")];
    const printed = new Map([[pages[1], ["Fourier transform", "of a Gaussian"].join("\n")]]);
    const withPdf = collectPageText(pages, null, null, (p) => printed.get(p));
    const [hit] = searchPages(withPdf, "gaussian");
    expect(hit.pageIndex).toBe(1);
    expect(hit.snippets[0]).toMatchObject({ kind: "pdf", match: "Gaussian" });
    // Words on the page may come from the PDF and a text box together.
    printed.set(pages[0], "Lecture 4");
    const both = collectPageText(pages, null, null, (p) => printed.get(p));
    expect(searchPages(both, "lecture typed").map((h) => h.pageIndex)).toEqual([0]);
    expect(both[0].sources.map((s) => s.kind)).toEqual(["text", "pdf"]);
  });

  it("puts pages holding the words as typed first, and matches the phrase there", () => {
    const pages = [
      page("p1", ["defining a recipe for cake"]),
      page("p2", ["Recipe for\ndefining subnets: detach each interface"]),
    ];
    const phrased = collectPageText(pages, null, null);
    const hits = searchPages(phrased, "recipe for definin");
    expect(hits.map((h) => [h.pageIndex, h.phrase, h.count])).toEqual([
      [1, true, 1],
      [0, false, 3],
    ]);
    // One snippet for the phrase, the line break read as a space.
    expect(hits[0].snippets.map((s) => s.match)).toEqual(["Recipe for definin"]);
  });

  it("finds a phrase across punctuation, and names where it is in the original", () => {
    expect(matchText("Skin-signs, and SKIN signs", "skin signs", true)).toEqual([
      { start: 0, end: 10 },
      { start: 16, end: 26 },
    ]);
    expect(
      holdsPhrase(collectPageText([page("x", ["signs skin"])], null, null)[0], "skin signs"),
    ).toBe(false);
    // One word is never a phrase.
    expect(holdsPhrase(collectPageText([page("x", ["skin"])], null, null)[0], "skin")).toBe(false);
  });

  it("searches a source's new text if it changes", () => {
    const changing = collectPageText([page("x", ["first draft"])], null, null);
    expect(searchPages(changing, "draft")).toHaveLength(1);
    changing[0].sources[0].text = "final copy";
    expect(searchPages(changing, "draft")).toEqual([]);
    expect(searchPages(changing, "copy")[0].snippets[0].match).toBe("copy");
  });

  it("returns nothing for a blank query", () => {
    expect(searchPages(index, "   ")).toEqual([]);
  });

  it("trims long context at word boundaries and marks the cut", () => {
    const long =
      "alpha bravo charlie delta echo foxtrot golf hotel india juliet kilo lima mike november oscar papa quebec romeo";
    const [hit] = searchPages(collectPageText([page("x", [long])], null, null), "hotel");
    const s = hit.snippets[0];
    expect(s.before.startsWith("…")).toBe(true);
    expect(s.after.endsWith("…")).toBe(true);
    expect(s.before).not.toMatch(/…\S*[a-z]$/); // no half word at the cut
    expect(`${s.before}${s.match}${s.after}`).toContain("golf hotel india");
  });
});

describe("collectPageText", () => {
  it("takes the text layer and the sidecar, once each when they agree", () => {
    const layer = updatePageTranscripts(
      null,
      ["p1", "p2"],
      [
        { key: "p1", text: "Test", hash: "h" },
        { key: "p2", text: "only in the note", hash: "h" },
      ],
    );
    const index = collectPageText([page("p1"), page("p2")], layer, SIDECAR);
    expect(index[0].sources).toHaveLength(1);
    expect(index[1].sources.map((s) => s.text.slice(0, 10))).toEqual(["only in th", "[sketch: a"]);
    expect(hasTranscripts(index)).toBe(true);
    expect(hasTranscripts(collectPageText([page("p1", ["typed"])], null, null))).toBe(false);
  });
});

describe("transcriptSidecarPath", () => {
  it("sits beside the note, named after it", () => {
    expect(transcriptSidecarPath("Test.ink.md")).toBe("Test.transcript.md");
    expect(transcriptSidecarPath("School/Bio.notebook.md")).toBe("School/Bio.transcript.md");
    expect(transcriptSidecarPath("School/Q.page.md")).toBe("School/Q.transcript.md");
    expect(transcriptSidecarPath("Bio/_notebook.md")).toBe("Bio/_transcript.md");
  });

  it("is null for a file that is not a handwritten note", () => {
    expect(transcriptSidecarPath("notes/plain.md")).toBeNull();
  });
});

describe("folderNotebookSidecarPath", () => {
  it("sits in the Transcripts of the notebook's own folder", () => {
    expect(folderNotebookSidecarPath("School/Bio/Bio.notebook.md")).toBe(
      "School/Bio/Transcripts/Bio.transcript.md",
    );
    expect(folderNotebookSidecarPath("Q/Q.page.md")).toBe("Q/Transcripts/Q.transcript.md");
  });

  it("is null for a note without a folder of its own", () => {
    expect(folderNotebookSidecarPath("School/Bio.notebook.md")).toBeNull();
    expect(folderNotebookSidecarPath("Bio/_notebook.md")).toBeNull();
    expect(folderNotebookSidecarPath("notes/plain.md")).toBeNull();
  });
});

describe("pageFromSubpath", () => {
  it("reads the forms a link may use", () => {
    expect(pageFromSubpath("#Page 3", 5)).toBe(2);
    expect(pageFromSubpath("#page=3", 5)).toBe(2);
    expect(pageFromSubpath("#p3", 5)).toBe(2);
    expect(pageFromSubpath("Page 1", 5)).toBe(0);
  });

  it("refuses other headings and pages that do not exist", () => {
    expect(pageFromSubpath("#Introduction", 5)).toBeNull();
    expect(pageFromSubpath("#Page 6", 5)).toBeNull();
    expect(pageFromSubpath("#Page 0", 5)).toBeNull();
    expect(pageFromSubpath("", 5)).toBeNull();
  });
});

describe("pageInThisNotebook", () => {
  const here = (path: string) => path === "Lectures.notebook";

  it("reads a link inside the same note, and one naming this notebook", () => {
    expect(pageInThisNotebook("#page=3", 5, here)).toBe(2);
    expect(pageInThisNotebook("Lectures.notebook#page=3", 5, here)).toBe(2);
    expect(pageInThisNotebook("Lectures.notebook#Page 1", 5, here)).toBe(0);
  });

  it("leaves links elsewhere, without a page, or past the end to open as usual", () => {
    expect(pageInThisNotebook("Other#page=3", 5, here)).toBeNull();
    expect(pageInThisNotebook("Lectures.notebook", 5, here)).toBeNull();
    expect(pageInThisNotebook("#Introduction", 5, here)).toBeNull();
    expect(pageInThisNotebook("#page=9", 5, here)).toBeNull();
  });
});

describe("fold", () => {
  it("maps every folded character back to the original", () => {
    const { text, map } = fold("Aﬁé");
    expect(text).toBe("afie");
    expect(map).toEqual([0, 1, 1, 2]);
    expect(queryTerms("  Café  cafe ")).toEqual(["cafe"]);
  });
});

describe("collectPageText on a board with layers (FineNotes#440)", () => {
  it("leaves out text boxes on layers hidden on this device", () => {
    const board = page("b", ["seen", "hidden"]);
    board.layers = [
      { id: "l1", name: "", at: "i" },
      { id: "l2", name: "", at: "r" },
    ];
    board.textBoxes[1].layer = "l2";
    const texts = (hidden: Set<string>) =>
      collectPageText([board], null, null, undefined, () => hidden)[0].sources.map((s) => s.text);
    expect(texts(new Set())).toEqual(["seen", "hidden"]);
    expect(texts(new Set(["l2"]))).toEqual(["seen"]);
  });
});
