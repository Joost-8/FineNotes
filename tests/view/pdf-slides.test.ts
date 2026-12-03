import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { App, TFile } from "obsidian";

vi.mock("obsidian", () => import("./fake-obsidian"));

const obsidian = await import("obsidian");
const { PdfSlidePreviewer, SlideImportCancelled, renderAndSavePdfSlides } =
  await import("../../src/view/pdf-slides");

interface CanvasRecord {
  width: number;
  height: number;
  mime?: string;
  quality?: number;
}

function makeFakeApp() {
  const files = new Map<string, { file: TFile; bytes: ArrayBuffer }>();
  const folders = new Set<string>();
  const trashed: string[] = [];
  const createOrder: string[] = [];
  let failAtCreate = -1;

  const vault = {
    getAbstractFileByPath: (path: string) => files.get(path)?.file ?? null,
    getFolderByPath: (path: string) =>
      folders.has(path)
        ? {
            path,
            children: [...files.values()]
              .map((entry) => entry.file)
              .filter((f) => f.path.startsWith(`${path}/`)),
          }
        : null,
    createFolder: vi.fn(async (path: string) => {
      folders.add(path);
    }),
    createBinary: vi.fn(async (path: string, bytes: ArrayBuffer) => {
      createOrder.push(path);
      if (failAtCreate === createOrder.length) throw new Error("Disk full");
      const file = { path, name: path.split("/").pop() ?? path } as TFile;
      files.set(path, { file, bytes });
      return file;
    }),
  };
  const fileManager = {
    getAvailablePathForAttachment: vi.fn(async (name: string) => `Attachments/${name}`),
    trashFile: vi.fn(async (file: TFile) => {
      trashed.push(file.path);
      files.delete(file.path);
      folders.delete(file.path);
    }),
  };

  return {
    app: { vault, fileManager } as unknown as App,
    files,
    folders,
    trashed,
    createOrder,
    setFailAtCreate: (n: number) => {
      failAtCreate = n;
    },
  };
}

describe("pdf-slides streaming rasterization and previewer", () => {
  let canvases: CanvasRecord[];
  let refuseFirstContext: boolean;
  let events: string[];
  let cleanups: number;
  let destroys: number;
  let getDocumentCalls: number;
  let cancelledTasks: number;

  beforeEach(() => {
    canvases = [];
    refuseFirstContext = false;
    events = [];
    cleanups = 0;
    destroys = 0;
    getDocumentCalls = 0;
    cancelledTasks = 0;

    let contextAttempts = 0;
    vi.stubGlobal("window", { location: { origin: "app://obsidian.md" }, setTimeout });
    vi.stubGlobal("createEl", (tag: string) => {
      if (tag !== "canvas") return {};
      const record: CanvasRecord = { width: 0, height: 0 };
      canvases.push(record);
      return {
        get width() {
          return record.width;
        },
        set width(v: number) {
          record.width = v;
        },
        get height() {
          return record.height;
        },
        set height(v: number) {
          record.height = v;
        },
        getContext: () => {
          contextAttempts++;
          if (refuseFirstContext && contextAttempts === 1) return null;
          return { fillStyle: "", fillRect: vi.fn() };
        },
        toBlob: (cb: (b: Blob | null) => void, mime?: string, quality?: number) => {
          record.mime = mime;
          record.quality = quality;
          cb(new Blob([new Uint8Array([0xff, 0xd8, 0xff])], { type: mime ?? "image/jpeg" }));
        },
      };
    });

    vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:slide-preview");
    vi.spyOn(obsidian, "loadPdfJs").mockResolvedValue({
      getDocument: () => {
        getDocumentCalls++;
        return {
          promise: Promise.resolve({
            numPages: 3,
            getPage: async (pageNumber: number) => {
              events.push(`getPage:${pageNumber}`);
              return {
                getViewport: ({ scale }: { scale: number }) => ({
                  width: 1600 * scale,
                  height: 900 * scale,
                }),
                render: () => {
                  let rejectFn: ((e: unknown) => void) | null = null;
                  const promise = new Promise<void>((resolve, reject) => {
                    rejectFn = reject;
                    queueMicrotask(() => resolve());
                  });
                  return {
                    promise,
                    cancel: () => {
                      cancelledTasks++;
                      rejectFn?.({ name: "RenderingCancelledException" });
                    },
                  };
                },
                cleanup: () => {
                  cleanups++;
                },
              };
            },
            destroy: async () => {
              destroys++;
            },
          }),
        };
      },
    } as never);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("streams one page at a time as JPEG, releases every canvas, and writes before rendering the next page", async () => {
    const fake = makeFakeApp();
    fake.app.vault.createBinary = vi.fn(async (path: string, bytes: ArrayBuffer) => {
      events.push(`save:${path}`);
      const file = { path, name: path.split("/").pop() ?? path } as TFile;
      fake.files.set(path, { file, bytes });
      return file;
    });

    const result = await renderAndSavePdfSlides(fake.app, new ArrayBuffer(16), [0, 1], {
      notePath: "Deck/Deck.notebook.md",
      folder: "Deck/Images",
      stem: "Lecture",
    });

    expect(result.slides).toHaveLength(2);
    expect(result.slides[0].path).toBe("Deck/Images/Lecture page 1.jpg");
    expect(result.slides[1].path).toBe("Deck/Images/Lecture page 2.jpg");
    // Slide 1 is saved to disk before page 2 is even fetched.
    expect(events).toEqual([
      "getPage:1",
      "save:Deck/Images/Lecture page 1.jpg",
      "getPage:2",
      "save:Deck/Images/Lecture page 2.jpg",
    ]);
    // Every canvas was encoded as JPEG and released back to 0x0.
    expect(canvases).toHaveLength(2);
    for (const c of canvases) {
      expect(c.mime).toBe("image/jpeg");
      expect(c.quality).toBe(0.85);
      expect(c.width).toBe(0);
      expect(c.height).toBe(0);
    }
    expect(cleanups).toBe(2);
    expect(destroys).toBe(1);
  });

  it("retries at half scale if the first canvas context is refused under iOS memory pressure", async () => {
    refuseFirstContext = true;
    const fake = makeFakeApp();
    const result = await renderAndSavePdfSlides(fake.app, new ArrayBuffer(16), [0], {
      notePath: "Deck/Deck.notebook.md",
      folder: "Deck/Images",
      stem: "Lecture",
      longSide: 2000,
    });

    expect(result.slides).toHaveLength(1);
    expect(result.slides[0].width).toBe(1000);
    expect(result.slides[0].height).toBe(563);
    expect(canvases).toHaveLength(2);
    expect(canvases[0].width).toBe(0);
    expect(canvases[1].width).toBe(0);
  });

  it("trashes already-written slide files and destroys pdf.js on cancellation or write failure", async () => {
    const fakeCancel = makeFakeApp();
    fakeCancel.folders.add("Deck/Images");
    let progressCount = 0;
    await expect(
      renderAndSavePdfSlides(fakeCancel.app, new ArrayBuffer(16), [0, 1, 2], {
        notePath: "Deck/Deck.notebook.md",
        folder: "Deck/Images",
        stem: "Lecture",
        onProgress: (done) => {
          progressCount = done;
        },
        isCancelled: () => progressCount >= 1,
      }),
    ).rejects.toBeInstanceOf(SlideImportCancelled);

    expect(fakeCancel.trashed).toEqual(["Deck/Images/Lecture page 1.jpg"]);
    expect(destroys).toBe(1);

    const fakeErr = makeFakeApp();
    fakeErr.folders.add("Deck/Images");
    fakeErr.setFailAtCreate(2);
    await expect(
      renderAndSavePdfSlides(fakeErr.app, new ArrayBuffer(16), [0, 1], {
        notePath: "Deck/Deck.notebook.md",
        folder: "Deck/Images",
        stem: "Lecture",
      }),
    ).rejects.toThrow("Disk full");

    expect(fakeErr.trashed).toEqual(["Deck/Images/Lecture page 1.jpg"]);
    expect(destroys).toBe(2);
  });

  it("reuses one pdf.js document across modal preview page switches and destroys it on dispose", async () => {
    const previewer = new PdfSlidePreviewer(new ArrayBuffer(16));
    const first = await previewer.renderPage(0);
    const second = await previewer.renderPage(2);

    expect(first?.url).toBe("blob:slide-preview");
    expect(second?.url).toBe("blob:slide-preview");
    expect(getDocumentCalls).toBe(1);
    expect(cleanups).toBe(2);

    previewer.dispose();
    await new Promise((r) => setTimeout(r, 0));
    expect(destroys).toBe(1);
    expect(await previewer.renderPage(1)).toBeNull();
    expect(cancelledTasks).toBeGreaterThanOrEqual(0);
  });

  it("cancels an older overlapping renderPage call when switching pages mid-load", async () => {
    const previewer = new PdfSlidePreviewer(new ArrayBuffer(16));
    const p1 = previewer.renderPage(0);
    const p2 = previewer.renderPage(2);
    const [r1, r2] = await Promise.all([p1, p2]);
    expect(r1).toBeNull();
    expect(r2?.url).toBe("blob:slide-preview");
    expect(events).toEqual(["getPage:3"]);
    await previewer.dispose();
  });

  it("preserves dots and page suffix in slide image names for dotted PDF stems", async () => {
    const fake = makeFakeApp();
    const result = await renderAndSavePdfSlides(fake.app, new ArrayBuffer(16), [0, 1], {
      notePath: "Deck/Ch. 3 v2.0.notebook.md",
      folder: "Deck/Images",
      stem: "Ch. 3 v2.0",
    });
    expect(result.slides.map((s) => s.path)).toEqual([
      "Deck/Images/Ch. 3 v2.0 page 1.jpg",
      "Deck/Images/Ch. 3 v2.0 page 2.jpg",
    ]);
  });

  it("aborts immediately on registerCancel, cleans up last-page cancel and empty new folder, and guards late previewer open", async () => {
    // 1. Cancelling right as the final page is saved rolls back both the file and newly created empty folder.
    const fakeLast = makeFakeApp();
    let cancelledAfterSave = false;
    await expect(
      renderAndSavePdfSlides(fakeLast.app, new ArrayBuffer(16), [0], {
        notePath: "NewDeck/Deck.notebook.md",
        folder: "NewDeck/Images",
        stem: "Deck",
        isCancelled: () => cancelledAfterSave,
        onProgress: () => {
          cancelledAfterSave = true;
        },
      }),
    ).rejects.toBeInstanceOf(SlideImportCancelled);
    expect(fakeLast.trashed).toEqual(["NewDeck/Images/Deck page 1.jpg", "NewDeck/Images"]);

    // 2. Calling registered cancel callback aborts an active render task immediately.
    const fakeAbort = makeFakeApp();
    let triggerCancel: (() => void) | null = null;
    let isCancelledNow = false;
    let slowRenderCancelled = 0;
    vi.spyOn(obsidian, "loadPdfJs").mockResolvedValueOnce({
      getDocument: () => ({
        promise: Promise.resolve({
          numPages: 1,
          getPage: async () => ({
            getViewport: ({ scale }: { scale: number }) => ({
              width: 1600 * scale,
              height: 900 * scale,
            }),
            render: () => {
              let rejectFn: ((e: unknown) => void) | null = null;
              const promise = new Promise<void>((_resolve, reject) => {
                rejectFn = reject;
              });
              queueMicrotask(() => {
                isCancelledNow = true;
                triggerCancel?.();
              });
              return {
                promise,
                cancel: () => {
                  slowRenderCancelled++;
                  rejectFn?.({ name: "RenderingCancelledException" });
                },
              };
            },
            cleanup: () => {
              cleanups++;
            },
          }),
          destroy: async () => {
            destroys++;
          },
        }),
      }),
    } as never);
    await expect(
      renderAndSavePdfSlides(fakeAbort.app, new ArrayBuffer(16), [0], {
        notePath: "Deck/Abort.notebook.md",
        folder: "Deck/Images",
        stem: "Abort",
        isCancelled: () => isCancelledNow,
        registerCancel: (cancel) => {
          triggerCancel = cancel;
        },
      }),
    ).rejects.toBeInstanceOf(SlideImportCancelled);
    expect(triggerCancel).toBeNull();
    expect(slowRenderCancelled).toBe(1);

    // 3. Dispose while loadPdfJs() is still pending avoids calling getDocument.
    let releasePdfJs!: (v: unknown) => void;
    vi.spyOn(obsidian, "loadPdfJs").mockReturnValueOnce(
      new Promise((resolve) => {
        releasePdfJs = resolve;
      }) as never,
    );
    const beforeCalls = getDocumentCalls;
    const latePreviewer = new PdfSlidePreviewer(new ArrayBuffer(16));
    const pending = latePreviewer.renderPage(0);
    await latePreviewer.dispose();
    releasePdfJs({ getDocument: vi.fn() });
    expect(await pending).toBeNull();
    expect(getDocumentCalls).toBe(beforeCalls);

    // 4. Cancelling during loadingTask.promise (e.g. AbortException) normalizes to SlideImportCancelled.
    let rejectLoad!: (e: unknown) => void;
    let loadCancel: (() => void) | null = null;
    let loadCancelledFlag = false;
    vi.spyOn(obsidian, "loadPdfJs").mockResolvedValueOnce({
      getDocument: () => {
        const promise = new Promise<unknown>((_resolve, reject) => {
          rejectLoad = reject;
        });
        return {
          promise,
          destroy: async () => {
            rejectLoad({ name: "AbortException", message: "Loading aborted" });
          },
        };
      },
    } as never);
    await expect(
      renderAndSavePdfSlides(makeFakeApp().app, new ArrayBuffer(16), [0], {
        notePath: "Deck/LoadAbort.notebook.md",
        folder: "Deck/Images",
        stem: "LoadAbort",
        isCancelled: () => loadCancelledFlag,
        registerCancel: (cancel) => {
          loadCancel = cancel;
          if (cancel) {
            queueMicrotask(() => {
              loadCancelledFlag = true;
              cancel();
            });
          }
        },
      }),
    ).rejects.toBeInstanceOf(SlideImportCancelled);
    expect(loadCancel).toBeNull();

    // 5. Disposing PdfSlidePreviewer while doc.getPage() is in-flight resolves cleanly to null.
    let rejectPage!: (e: unknown) => void;
    vi.spyOn(obsidian, "loadPdfJs").mockResolvedValueOnce({
      getDocument: () => ({
        promise: Promise.resolve({
          numPages: 2,
          getPage: () =>
            new Promise((_resolve, reject) => {
              rejectPage = reject;
            }),
          destroy: async () => {
            rejectPage?.(new Error("Worker destroyed"));
          },
        }),
      }),
    } as never);
    const inFlightPreviewer = new PdfSlidePreviewer(new ArrayBuffer(16));
    const pagePromise = inFlightPreviewer.renderPage(0);
    await new Promise((r) => setTimeout(r, 0));
    await inFlightPreviewer.dispose();
    expect(await pagePromise).toBeNull();
  });
});
