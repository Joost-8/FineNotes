import type { App, TFile as ObsidianFile } from "obsidian";
import { expect, it, vi } from "vitest";
import {
  devicePagesFolderOf,
  metaFileText,
  payloadHash,
  readPageFile,
} from "../../src/model/device-pages";
import { deflateToBase64 } from "../../src/model/compress";
import { legacyPayload, pageFileName } from "../../src/model/device-pages-writer";
import { dotClockOf } from "../../src/model/dot-ids";
import { emptyDocument } from "../../src/model/document";
import { createInlineSketchPage } from "../../src/model/inline-sketch";
import { inkFileText } from "../../src/model/serialize";
import { IdSequence } from "../../src/view/id-sequence";
import { editClosedNotebook, readClosedNotebook } from "../../src/view/notebook-transaction";
import { TFile, TFolder } from "./fake-obsidian";

vi.mock("obsidian", () => import("./fake-obsidian"));

it("uses one device counter for inline stroke IDs and stamps across saves", async () => {
  const device = "a1b2c3d4";
  const notebookId = "n7k2q9ab";
  const file = new TFile("Physics.notebook.md");
  const folderPath = devicePagesFolderOf(file.path, notebookId);
  const pageId = "hw-test";
  const document = emptyDocument(1024);
  document.pages = [createInlineSketchPage(pageId)];
  const texts = new Map([
    [file.path, inkFileText("# Physics", legacyPayload(document, notebookId))],
  ]);
  const children: TFile[] = [];
  const folder = Object.assign(new TFolder(folderPath), { children });
  const app = {
    loadLocalStorage: () => device,
    workspace: { getLeavesOfType: () => [] },
    vault: {
      getAbstractFileByPath: (path: string) =>
        path === folderPath ? folder : (children.find((child) => child.path === path) ?? null),
      read: async (target: TFile) => texts.get(target.path) ?? "",
      create: async (path: string, text: string) => {
        texts.set(path, text);
        children.push(new TFile(path));
      },
      modify: async (target: TFile, text: string) => {
        texts.set(target.path, text);
      },
    },
  } as unknown as App;
  const notebook = file as unknown as ObsidianFile;
  const inline = await readClosedNotebook(app, notebook, 1024);
  const clock = dotClockOf(inline);
  expect(clock).toBeDefined();
  const ids = new IdSequence("s", () => inline);
  const inkFile = `${folderPath}/${pageFileName(pageId, device)}`;

  for (const counter of [1, 3]) {
    const id = ids.next();
    expect(id).toBe(`${device}.${counter}`);
    await editClosedNotebook(
      app,
      notebook,
      1024,
      (doc) => {
        doc.pages[0].strokes.push({
          id,
          tool: "pen",
          color: "#000",
          size: 4,
          pts: [10, 10, 0.5],
        });
      },
      new Set([pageId]),
      clock,
    );
    const written = readPageFile(texts.get(inkFile) ?? "", device);
    expect(written).toMatchObject({
      lists: {
        strokes: expect.arrayContaining([
          expect.objectContaining({ id, d: `${device}.${counter + 1}` }),
        ]),
      },
      vv: { [device]: counter + 1 },
    });
  }
});

it("writes into a closed notebook whose other device's page has not arrived, but not when its own is gone (#450)", async () => {
  const device = "a1b2c3d4";
  const notebookId = "n7k2q9ab";
  const file = new TFile("Physics.notebook.md");
  const folderPath = devicePagesFolderOf(file.path, notebookId);
  const document = emptyDocument(1024);
  document.pages = [createInlineSketchPage("hw-test")];
  const texts = new Map([
    [file.path, inkFileText("# Physics", legacyPayload(document, notebookId))],
  ]);
  const children: TFile[] = [];
  const folder = Object.assign(new TFolder(folderPath), { children });
  const put = (name: string, text: string): void => {
    texts.set(`${folderPath}/${name}`, text);
    children.push(new TFile(`${folderPath}/${name}`));
  };
  // A meta naming a page file for the page that is not in the folder.
  const meta = (dev: string, page = "hw-test"): string =>
    metaFileText(
      `v2:${deflateToBase64(JSON.stringify({ dev, vv: { [dev]: 2 }, files: { [page]: { rev: 1, hash: payloadHash("x") } } }))}`,
    );
  put("_meta.ipad1111.md", meta("ipad1111"));
  const app = {
    loadLocalStorage: () => device,
    workspace: { getLeavesOfType: () => [] },
    vault: {
      getAbstractFileByPath: (path: string) =>
        path === folderPath ? folder : (children.find((child) => child.path === path) ?? null),
      read: async (target: TFile) => texts.get(target.path) ?? "",
      create: async (path: string, text: string) => {
        texts.set(path, text);
        children.push(new TFile(path));
      },
      modify: async (target: TFile, text: string) => {
        texts.set(target.path, text);
      },
    },
  } as unknown as App;
  const notebook = file as unknown as ObsidianFile;
  const stroke = { id: "s1", tool: "pen" as const, color: "#000", size: 4, pts: [10, 10, 0.5] };
  await readClosedNotebook(app, notebook, 1024);
  await editClosedNotebook(app, notebook, 1024, (doc) => {
    doc.pages[0].strokes.push(stroke);
  });
  expect(texts.has(`${folderPath}/${pageFileName("hw-test", device)}`)).toBe(true);
  // But the embed editor does not open or save that page itself: it would
  // size the sketch from this device's ink alone.
  await expect(readClosedNotebook(app, notebook, 1024, "hw-test")).rejects.toThrow(/syncing/);
  await expect(
    editClosedNotebook(app, notebook, 1024, () => {}, new Set(["hw-test"])),
  ).rejects.toThrow(/syncing/);

  // This device's own meta names a file that is gone: its next write would replace it.
  texts.set(`${folderPath}/_meta.${device}.md`, meta(device));
  texts.delete(`${folderPath}/${pageFileName("hw-test", device)}`);
  children.splice(
    children.findIndex((child) => child.path.endsWith(pageFileName("hw-test", device))),
    1,
  );
  await expect(readClosedNotebook(app, notebook, 1024)).rejects.toThrow();
});
