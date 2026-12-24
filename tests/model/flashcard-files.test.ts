import { describe, expect, it } from "vitest";
import {
  carriedDeck,
  deckOf,
  deckTitle,
  isDeckFile,
  isReviewLog,
  notebookOf,
  reviewLogsOf,
} from "../../src/model/flashcard-files";
import { inScope } from "../../src/recognition/vault-context";
import { notebookOwnedFiles, trashPlan } from "../../src/model/library-files";

const isNotebook = (path: string): boolean => /\.(notebook|page)\.md$/.test(path);

describe("a notebook's card file", () => {
  it("is named after it", () => {
    expect(deckOf("Uni/Physics.notebook.md", [])).toBe("Uni/Physics flashcards.md");
    expect(deckOf("Physics.notebook.md", ["physics Flashcards.md"])).toBe("physics Flashcards.md");
    expect(isDeckFile("Uni/Physics flashcards.md")).toBe(true);
    expect(isDeckFile(" flashcards.md")).toBe(false);
    expect(deckTitle("Uni/Physics flashcards.md")).toBe("Physics");
  });

  it("is found under an old name only when it is the one in the notebook's own folder", () => {
    const own = "Physics/Physics.notebook.md";
    expect(deckOf(own, [own, "Physics/Old flashcards.md"])).toBe("Physics/Old flashcards.md");
    expect(deckOf(own, ["Physics/Old flashcards.md", "Physics/B flashcards.md"])).toBe(
      "Physics/Physics flashcards.md",
    );
    expect(deckOf("Uni/Physics.notebook.md", ["Uni/Old flashcards.md"])).toBe(
      "Uni/Physics flashcards.md",
    );
    expect(notebookOf("Physics/Old flashcards.md", [own])).toBe(own);
    expect(notebookOf("Uni/Old flashcards.md", ["Uni/Physics.notebook.md"])).toBeNull();
    expect(notebookOf("Uni/physics flashcards.md", ["Uni/Physics.notebook.md"])).toBe(
      "Uni/Physics.notebook.md",
    );
  });

  it("goes where the notebook goes, unless the name is taken", () => {
    const there =
      (...paths: string[]) =>
      (path: string) =>
        paths.includes(path);
    expect(carriedDeck("A.notebook.md", "U/B.notebook.md", there("A flashcards.md"))).toEqual({
      from: "A flashcards.md",
      to: "U/B flashcards.md",
    });
    expect(
      carriedDeck("A.notebook.md", "B.notebook.md", there("A flashcards.md", "B flashcards.md")),
    ).toBeNull();
    expect(carriedDeck("A.notebook.md", "B.notebook.md", there())).toBeNull();
    // Capitals only, where the file system does not tell them apart.
    expect(
      carriedDeck("a.notebook.md", "A.notebook.md", there("a flashcards.md", "A flashcards.md")),
    ).toEqual({ from: "a flashcards.md", to: "A flashcards.md" });
  });

  it("is the notebook on Home and in the trash, a card file without one is a file", () => {
    const files = [
      "Uni/Physics.notebook.md",
      "Uni/Physics flashcards.md",
      "Uni/Gone flashcards.md",
      "Bio/Bio.notebook.md",
      "Bio/Old flashcards.md",
    ];
    const decks = files.filter(isDeckFile);
    expect([...notebookOwnedFiles(files, isNotebook, decks)].sort()).toEqual([
      "Bio/Old flashcards.md",
      "Uni/Physics flashcards.md",
    ]);
    const plan = (path: string) =>
      trashPlan([{ path, folder: false }], files, isNotebook, decks).trash;
    expect(plan("Uni/Physics.notebook.md").sort()).toEqual([
      "Uni/Physics flashcards.md",
      "Uni/Physics.notebook.md",
    ]);
    expect(plan("Bio/Bio.notebook.md")).toEqual(["Bio"]);
  });

  it("has its answers in a log for each device", () => {
    expect(reviewLogsOf("ab12cd34")).toEqual([
      "FineNotes assets/Flashcards/ab12cd34.reviews.jsonl",
      "FineNotes assets/Flashcards/ab12cd34.reviews.md",
    ]);
    for (const path of reviewLogsOf("x")) {
      expect(isReviewLog(path)).toBe(true);
      expect(isDeckFile(path)).toBe(false);
      expect(isNotebook(path)).toBe(false);
      // Ask AI's search leaves them out.
      expect(inScope(path, "Physics.notebook.md", "vault")).toBe(false);
    }
    expect(isReviewLog("FineNotes assets/Flashcards/My notes.md")).toBe(false);
    expect(isReviewLog("notes/x.reviews.jsonl")).toBe(false);
  });
});
