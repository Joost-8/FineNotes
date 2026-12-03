import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  PDF_PASSWORDS_SECRET_ID,
  PdfLocked,
  openPdf,
  pdfPasswords,
} from "../../src/view/pdf-password";

/**
 * A pdf.js loading task for a PDF locked with `correct`, played as pdf.js
 * plays it: `onPassword(update, 1)` first, `(update, 2)` after each wrong
 * password, and an Error handed to `update` rejects the task.
 */
function lockedTask(correct: string | null) {
  type Update = (password: string | Error) => void;
  const task: {
    promise: Promise<{ numPages: number }>;
    onPassword?: ((update: Update, reason: number) => void) | null;
  } = { promise: Promise.resolve({ numPages: 0 }) };
  task.promise = new Promise((resolve, reject) => {
    const update: Update = (password) => {
      if (password instanceof Error) reject(password);
      else if (password === correct) resolve({ numPages: 3 });
      else ask(2);
    };
    const ask = (reason: number): void => {
      if (!task.onPassword) {
        reject(Object.assign(new Error("No password given"), { name: "PasswordException" }));
      } else task.onPassword(update, reason);
    };
    // pdf.js asks once the document's header has been read.
    queueMicrotask(() => (correct === null ? resolve({ numPages: 3 }) : ask(1)));
  });
  return task;
}

function store() {
  const secrets = new Map<string, string>();
  return {
    secrets,
    getSecret: (id: string) => secrets.get(id) ?? null,
    setSecret: (id: string, value: string) => void secrets.set(id, value),
  };
}

describe("openPdf", () => {
  let storage: ReturnType<typeof store>;
  let answers: Array<string | null>;
  const prompt = vi.fn((name: string | undefined, wrong: boolean) => {
    void name;
    void wrong;
    return Promise.resolve(answers.shift() ?? null);
  });

  beforeEach(() => {
    storage = store();
    answers = [];
    prompt.mockClear();
    pdfPasswords.configure(storage, prompt);
    pdfPasswords.askAgain();
  });

  it("opens a PDF without a password without asking", async () => {
    await expect(openPdf(lockedTask(null), "a.pdf")).resolves.toEqual({ numPages: 3 });
    expect(prompt).not.toHaveBeenCalled();
  });

  it("asks once, opens, and keeps the password in the keychain", async () => {
    answers = ["tue2026"];
    await expect(openPdf(lockedTask("tue2026"), "Course/Lecture 1.pdf")).resolves.toEqual({
      numPages: 3,
    });
    expect(prompt).toHaveBeenCalledWith("Lecture 1.pdf", false);
    expect(JSON.parse(storage.secrets.get(PDF_PASSWORDS_SECRET_ID) ?? "[]")).toEqual(["tue2026"]);

    // The course's next PDF, with the same password, opens without asking.
    await openPdf(lockedTask("tue2026"), "Course/Lecture 2.pdf");
    expect(prompt).toHaveBeenCalledTimes(1);
  });

  it("says when the typed password was wrong, and asks again", async () => {
    answers = ["nope", "right"];
    await openPdf(lockedTask("right"), "a.pdf");
    expect(prompt.mock.calls.map((call) => call[1])).toEqual([false, true]);
    expect(JSON.parse(storage.secrets.get(PDF_PASSWORDS_SECRET_ID) ?? "[]")).toEqual(["right"]);
  });

  it("tries the kept passwords before asking, and keeps the one that opened it first", async () => {
    storage.setSecret(PDF_PASSWORDS_SECRET_ID, JSON.stringify(["old", "course"]));
    await openPdf(lockedTask("course"), "b.pdf");
    expect(prompt).not.toHaveBeenCalled();
    expect(JSON.parse(storage.secrets.get(PDF_PASSWORDS_SECRET_ID) ?? "[]")).toEqual([
      "course",
      "old",
    ]);
  });

  it("rejects with PdfLocked when cancelled, and does not ask again until a notebook opens", async () => {
    await expect(openPdf(lockedTask("x"), "a.pdf")).rejects.toBeInstanceOf(PdfLocked);
    await expect(openPdf(lockedTask("x"), "a.pdf")).rejects.toBeInstanceOf(PdfLocked);
    expect(prompt).toHaveBeenCalledTimes(1);
    pdfPasswords.askAgain();
    answers = ["x"];
    await expect(openPdf(lockedTask("x"), "a.pdf")).resolves.toEqual({ numPages: 3 });
    expect(prompt).toHaveBeenCalledTimes(2);
  });

  it("asks again for one declined PDF only (its page was tapped)", async () => {
    await expect(openPdf(lockedTask("x"), "a.pdf")).rejects.toBeInstanceOf(PdfLocked);
    await expect(openPdf(lockedTask("y"), "b.pdf")).rejects.toBeInstanceOf(PdfLocked);
    expect(prompt).toHaveBeenCalledTimes(2);
    pdfPasswords.askAgain("a.pdf");
    await expect(openPdf(lockedTask("y"), "b.pdf")).rejects.toBeInstanceOf(PdfLocked);
    expect(prompt).toHaveBeenCalledTimes(2);
    answers = ["x"];
    await expect(openPdf(lockedTask("x"), "a.pdf")).resolves.toEqual({ numPages: 3 });
    expect(prompt).toHaveBeenCalledTimes(3);
  });

  it("never asks for a background read", async () => {
    await expect(openPdf(lockedTask("x"), "a.pdf", false)).rejects.toBeInstanceOf(PdfLocked);
    expect(prompt).not.toHaveBeenCalled();
  });

  it("asks once for two openings of one PDF at the same time", async () => {
    answers = ["x"];
    const both = await Promise.all([
      openPdf(lockedTask("x"), "a.pdf"),
      openPdf(lockedTask("x"), "a.pdf"),
      openPdf(lockedTask("x"), "a.pdf", false),
    ]);
    expect(both.map((doc) => doc.numPages)).toEqual([3, 3, 3]);
    expect(prompt).toHaveBeenCalledTimes(1);
  });

  it("keeps passwords for the session when there is no keychain", async () => {
    pdfPasswords.configure(null, prompt);
    answers = ["mem"];
    await openPdf(lockedTask("mem"), "c.pdf");
    await openPdf(lockedTask("mem"), "d.pdf");
    expect(prompt).toHaveBeenCalledTimes(1);
  });
});
