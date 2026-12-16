import { describe, expect, it } from "vitest";
import {
  SHARED_PDF_FRESH_MS,
  hasRecentMatchingNotebook,
  isCandidateSharedPdfPath,
  isExcludedSharedPdfPath,
  isFreshSharedPdf,
  sharedPdfFolders,
  shouldOfferSharedPdf,
  type SharedPdfFacts,
} from "../../src/model/pdf-share-import";

const NOW = 1_700_000_000_000;
const CONFIG = ".obsidian";

function facts(over: Partial<SharedPdfFacts> = {}): SharedPdfFacts {
  return {
    enabled: true,
    path: "Lecture 4.pdf",
    attachmentFolder: "",
    configDir: CONFIG,
    ctime: NOW - 2_000,
    mtime: NOW - 2_000,
    now: NOW,
    handled: false,
    notebooks: [],
    ...over,
  };
}

describe("which folders never get the offer", () => {
  it("excludes Obsidian's config and FineNotes' inbox, whatever the case", () => {
    expect(isExcludedSharedPdfPath(".obsidian/temp.pdf", CONFIG)).toBe(true);
    expect(isExcludedSharedPdfPath(".OBSIDIAN/cache.pdf", CONFIG)).toBe(true);
    expect(isExcludedSharedPdfPath("FineNotes inbox/Lecture.pdf", CONFIG)).toBe(true);
    expect(isExcludedSharedPdfPath("finenotes inbox/Lecture.pdf", CONFIG)).toBe(true);
    expect(isExcludedSharedPdfPath("Courses/Neurology/Lecture.pdf", CONFIG)).toBe(false);
  });

  it("follows the configuration folder the vault names, not a fixed one", () => {
    expect(isExcludedSharedPdfPath("_config/temp.pdf", "_config")).toBe(true);
    expect(isExcludedSharedPdfPath(".obsidian/temp.pdf", "_config")).toBe(false);
    expect(isExcludedSharedPdfPath("Lecture.pdf", "")).toBe(false);
  });
});

describe("sharedPdfFolders", () => {
  it("checks the root and direct attachment destinations beside the active note at startup", () => {
    expect(sharedPdfFolders("./", "Notes/A.md")).toEqual([""]);
    expect(sharedPdfFolders("Attachments", "Notes/A.md")).toEqual(["", "Attachments"]);
    expect(sharedPdfFolders("./attachments", "Notes/A.md")).toEqual([
      "",
      "attachments",
      "Notes/attachments",
    ]);
    expect(sharedPdfFolders("./attachments", "A.md")).toEqual(["", "attachments"]);
  });
});

describe("isCandidateSharedPdfPath", () => {
  it("takes PDFs at the root and inside the attachment folder only", () => {
    expect(isCandidateSharedPdfPath("Lecture 4.pdf", "", CONFIG)).toBe(true);
    expect(isCandidateSharedPdfPath("Lecture 4.PDF", "Attachments", CONFIG)).toBe(true);
    expect(isCandidateSharedPdfPath("Attachments/Lecture 4.pdf", "Attachments", CONFIG)).toBe(true);
    expect(isCandidateSharedPdfPath("Attachments/Sub/Lecture 4.pdf", "/Attachments/", CONFIG)).toBe(
      true,
    );
    expect(isCandidateSharedPdfPath("Courses/Lecture 4.pdf", "Attachments", CONFIG)).toBe(false);
    expect(isCandidateSharedPdfPath("Courses/Lecture 4.pdf", "./", CONFIG)).toBe(false);
    expect(isCandidateSharedPdfPath("Courses/Lecture 4.pdf", "", CONFIG)).toBe(false);
  });

  it("matches whole relative attachment folders without broadening absolute ones", () => {
    expect(isCandidateSharedPdfPath("Courses/attachments/A.pdf", "./attachments", CONFIG)).toBe(
      true,
    );
    expect(isCandidateSharedPdfPath("attachments/A.pdf", "./attachments", CONFIG)).toBe(true);
    expect(isCandidateSharedPdfPath("Courses/attachments/A.pdf", "attachments", CONFIG)).toBe(
      false,
    );
    expect(isCandidateSharedPdfPath("Courses/attachments2/A.pdf", "./attachments", CONFIG)).toBe(
      false,
    );
    expect(isCandidateSharedPdfPath(".obsidian/attachments/A.pdf", "./attachments", CONFIG)).toBe(
      false,
    );
  });

  it("leaves out other files, the inbox and the config folder", () => {
    expect(isCandidateSharedPdfPath("Notes.md", "", CONFIG)).toBe(false);
    expect(isCandidateSharedPdfPath("FineNotes inbox/Lecture 4.pdf", "", CONFIG)).toBe(false);
    expect(isCandidateSharedPdfPath(".obsidian/Lecture 4.pdf", "", CONFIG)).toBe(false);
  });
});

describe("isFreshSharedPdf", () => {
  it("counts the newer of created and written, up to the limit", () => {
    expect(isFreshSharedPdf(NOW - 5_000, NOW - 5_000, NOW)).toBe(true);
    expect(isFreshSharedPdf(NOW - 5 * SHARED_PDF_FRESH_MS, NOW - 1_000, NOW)).toBe(true);
    expect(isFreshSharedPdf(NOW - SHARED_PDF_FRESH_MS, 0, NOW)).toBe(true);
    expect(isFreshSharedPdf(NOW - SHARED_PDF_FRESH_MS - 1, 0, NOW)).toBe(false);
  });

  it("does not count a file with no times", () => {
    expect(isFreshSharedPdf(0, 0, NOW)).toBe(false);
  });
});

describe("hasRecentMatchingNotebook", () => {
  it("sees a notebook of the same name made around the same time", () => {
    const notebooks = [{ name: "Lecture 4.notebook.md", mtime: NOW - 400 }];
    expect(hasRecentMatchingNotebook("Lecture 4", NOW - 1_000, notebooks, NOW)).toBe(true);
    expect(hasRecentMatchingNotebook("lecture 4", NOW - 1_000, notebooks, NOW)).toBe(true);
  });

  it("ignores an old notebook, another name and a note that is not a notebook", () => {
    const old = [{ name: "Lecture 4.notebook.md", mtime: NOW - 120_000 }];
    expect(hasRecentMatchingNotebook("Lecture 4", NOW - 1_000, old, NOW)).toBe(false);
    const other = [{ name: "Lecture 5.notebook.md", mtime: NOW - 400 }];
    expect(hasRecentMatchingNotebook("Lecture 4", NOW - 1_000, other, NOW)).toBe(false);
    const plain = [{ name: "Lecture 4.md", mtime: NOW - 400 }];
    expect(hasRecentMatchingNotebook("Lecture 4", NOW - 1_000, plain, NOW)).toBe(false);
    expect(hasRecentMatchingNotebook("", NOW, other, NOW)).toBe(false);
  });
});

describe("shouldOfferSharedPdf", () => {
  it("offers a fresh PDF at the root", () => {
    expect(shouldOfferSharedPdf(facts())).toBe(true);
  });

  it("uses the time the share was seen for freshness and the current time for notebooks", () => {
    const now = NOW + 90_000;
    const name = "Lecture 4.notebook.md";
    expect(
      shouldOfferSharedPdf(facts({ now, notebooks: [{ name, mtime: now - 30_000 }] }), NOW),
    ).toBe(true);
    expect(shouldOfferSharedPdf(facts({ now, notebooks: [{ name, mtime: now }] }), NOW)).toBe(
      false,
    );
  });

  it("offers a fresh PDF in the attachment folder", () => {
    expect(
      shouldOfferSharedPdf(
        facts({ path: "Attachments/Lecture 4.pdf", attachmentFolder: "Attachments" }),
      ),
    ).toBe(true);
  });

  it("stays quiet when the setting is off or the PDF was handled", () => {
    expect(shouldOfferSharedPdf(facts({ enabled: false }))).toBe(false);
    expect(shouldOfferSharedPdf(facts({ handled: true }))).toBe(false);
  });

  it("stays quiet for an old PDF, which opening alone does not make a share", () => {
    expect(shouldOfferSharedPdf(facts({ ctime: NOW - 86_400_000, mtime: NOW - 86_400_000 }))).toBe(
      false,
    );
  });

  it("stays quiet for a PDF somewhere else in the vault", () => {
    expect(shouldOfferSharedPdf(facts({ path: "Courses/Lecture 4.pdf" }))).toBe(false);
  });

  it("stays quiet when FineNotes already made the notebook", () => {
    expect(
      shouldOfferSharedPdf(
        facts({ notebooks: [{ name: "Lecture 4.notebook.md", mtime: NOW - 500 }] }),
      ),
    ).toBe(false);
  });
});
