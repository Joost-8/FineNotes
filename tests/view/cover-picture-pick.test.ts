/**
 * A cover picture chosen in the New notebook dialog is saved once the
 * notebook's path is known, and put on its cover page only.
 */

import { beforeEach, describe, expect, it, vi } from "vitest";
import type { App } from "obsidian";
import type { InkDocument } from "../../src/model/document";
import { blankPage } from "../../src/model/document";

vi.mock("obsidian", () => import("./fake-obsidian"));
const saved: Array<{ name: string; notePath: string; folder?: string }> = [];
let failSave = false;
vi.mock("../../src/view/image-import", () => ({
  prepareImageBytes: vi.fn((bytes: ArrayBuffer, mime: string) =>
    Promise.resolve({ bytes, mime, extension: "jpg", width: 10, height: 10 }),
  ),
  measureImage: vi.fn(() => Promise.resolve({ width: 30, height: 10 })),
  saveImageAttachment: vi.fn(
    (_app: unknown, _prepared: unknown, name: string, notePath: string, folder?: string) => {
      if (failSave) return Promise.reject(new Error("disk full"));
      saved.push({ name, notePath, ...(folder ? { folder } : {}) });
      return Promise.resolve({ path: `${folder ?? "Attachments"}/${name}` });
    },
  ),
}));
const { applyCoverPicture, saveCoverPicture } = await import("../../src/view/cover-picture-pick");

const app = {
  vault: {
    getFileByPath: (path: string) => (path === "Covers/Harbour.jpg" ? { path } : null),
    readBinary: () => Promise.resolve(new ArrayBuffer(4)),
  },
} as unknown as App;
const bytes = {
  kind: "bytes" as const,
  bytes: new ArrayBuffer(4),
  mime: "image/jpeg",
  name: "sea.jpg",
};

function docWithCover(): InkDocument {
  return {
    version: 3,
    view: {},
    pages: [
      { ...blankPage("p1"), backdrop: { kind: "cover-gradient", paperColor: "#1f3a5f" } },
      { ...blankPage("p2"), backdrop: { kind: "ruled-narrow" } },
    ],
  } as unknown as InkDocument;
}

beforeEach(() => {
  saved.length = 0;
  failSave = false;
});

describe("cover pictures chosen before the notebook exists", () => {
  it("saves a device picture beside the notebook and puts it on the cover", async () => {
    const doc = docWithCover();
    await applyCoverPicture(app, doc, bytes, "Biology/Cells.notebook.md", "Biology/Cells/Images");
    expect(saved).toEqual([
      { name: "sea.jpg", notePath: "Biology/Cells.notebook.md", folder: "Biology/Cells/Images" },
    ]);
    // The cover is a locked image filling the page, as Home's Add image makes one.
    expect(doc.pages[0]?.backdrop).toEqual({ kind: "cover-gradient", paperColor: "#1f3a5f" });
    expect(doc.pages[0]?.images[0]).toMatchObject({
      path: "Biology/Cells/Images/sea.jpg",
      x: 0,
      y: 0,
      locked: true,
    });
    expect(doc.pages[1]?.backdrop).toEqual({ kind: "ruled-narrow" });
  });

  it("uses a vault picture where it is, without copying it", async () => {
    const doc = docWithCover();
    await applyCoverPicture(
      app,
      doc,
      { kind: "vault", path: "Covers/Harbour.jpg" },
      "A.notebook.md",
    );
    expect(saved).toHaveLength(0);
    const { width, height } = doc.pages[0]!.geometry;
    expect(doc.pages[0]?.images[0]).toMatchObject({
      path: "Covers/Harbour.jpg",
      w: width,
      h: height,
      locked: true,
    });
    // A wide picture makes a wide cover.
    expect(width).toBeGreaterThan(height);
  });

  it("leaves a notebook without a cover page alone, saving nothing", async () => {
    const doc = docWithCover();
    doc.pages.shift();
    await applyCoverPicture(app, doc, bytes, "A.notebook.md");
    expect(saved).toHaveLength(0);
    expect(doc.pages[0]?.backdrop).toEqual({ kind: "ruled-narrow" });
  });

  it("keeps the colour cover when the picture cannot be saved", async () => {
    failSave = true;
    const doc = docWithCover();
    await applyCoverPicture(app, doc, bytes, "A.notebook.md");
    expect(doc.pages[0]?.backdrop).toEqual({ kind: "cover-gradient", paperColor: "#1f3a5f" });
    await expect(saveCoverPicture(app, bytes, "A.notebook.md")).resolves.toBeNull();
  });
});
