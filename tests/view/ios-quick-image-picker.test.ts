/**
 * Tests for the native iOS/iPadOS quick image picker (`native-attach-image-picker.ts`)
 * and toolbar/menu wiring (`ios-image-actions.ts`, `image-menu.ts`).
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { notices, Platform, resetFakes } from "./fake-obsidian";

vi.mock("obsidian", () => import("./fake-obsidian"));

import { imageMenuEntries, registerImageMenuEntry } from "../../src/view/image-menu";
import {
  IosImageActions,
  mountIosImageButtons,
  placeIosImageButtons,
  reorderIosImageFolds,
  type IosImageContext,
} from "../../src/view/ios-image-actions";
import {
  canUseNativeIosAttachSheet,
  canUseNativeIosFilePicker,
  disposeNativeAttachCoordinator,
  pickImagesWithFallback,
} from "../../src/view/native-attach-image-picker";

const PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
const PDF_BYTES = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37]);

interface BridgeEvent extends Event {
  count?: unknown;
  files?: unknown;
  detail?: { count?: unknown; files?: unknown };
}

interface FakeButton {
  tagName: string;
  title: string;
  parentElement: FakeButton | null;
  children: FakeButton[];
  addClass: (...names: string[]) => void;
  removeClass: (...names: string[]) => void;
  toggleClass: (name: string, on: boolean) => void;
  hasClass: (name: string) => boolean;
  setAttribute: (name: string, value: string) => void;
  getAttribute: (name: string) => string | undefined;
  insertBefore: (child: FakeButton, before: FakeButton | null) => void;
  after: (...siblings: FakeButton[]) => void;
}

function makeButton(tag = "button"): FakeButton {
  const classes = new Set<string>();
  const attrs = new Map<string, string>();
  const children: FakeButton[] = [];
  const el: FakeButton = {
    tagName: tag.toUpperCase(),
    title: "",
    parentElement: null,
    children,
    addClass: (...names) => names.forEach((name) => classes.add(name)),
    removeClass: (...names) => names.forEach((name) => classes.delete(name)),
    toggleClass: (name, on) => {
      if (on) classes.add(name);
      else classes.delete(name);
    },
    hasClass: (name) => classes.has(name),
    setAttribute: (name, value) => {
      attrs.set(name, value);
    },
    getAttribute: (name) => attrs.get(name),
    insertBefore: (child, before) => {
      if (child.parentElement) {
        const prev = child.parentElement.children.indexOf(child);
        if (prev >= 0) child.parentElement.children.splice(prev, 1);
      }
      child.parentElement = el;
      const at = before ? children.indexOf(before) : -1;
      if (at >= 0) children.splice(at, 0, child);
      else children.push(child);
    },
    after: (...siblings) => {
      const idx = children.indexOf(el);
      if (idx >= 0) return;
      if (!el.parentElement) return;
      const parent = el.parentElement;
      const pos = parent.children.indexOf(el);
      for (const sibling of siblings) {
        if (sibling.parentElement) {
          const prev = sibling.parentElement.children.indexOf(sibling);
          if (prev >= 0) sibling.parentElement.children.splice(prev, 1);
        }
        sibling.parentElement = parent;
      }
      parent.children.splice(pos + 1, 0, ...siblings);
    },
  };
  return el;
}

function makeFakeWindow(
  options: {
    showAttachSheet?: (opts: {
      kind: "photos" | "camera";
      titles: Record<string, string>;
    }) => unknown;
    pickFiles?: () => unknown;
    setCustomKeyboard?: (opts: object) => unknown;
    dark?: boolean;
    accent?: string;
    accentText?: string;
    keyboardMode?: string;
    isAttaching?: boolean;
  } = {},
) {
  const target = new EventTarget();
  const timers = new Map<number, () => void>();
  let nextTimer = 1;
  const themeCalls: object[] = [];
  const showCalls: { kind: "photos" | "camera"; titles: Record<string, string> }[] = [];
  let pickFilesCalls = 0;

  const showAttachSheet =
    options.showAttachSheet ??
    ((opts) => {
      showCalls.push(opts);
      return Promise.resolve();
    });
  const pickFiles =
    options.pickFiles ??
    (() => {
      pickFilesCalls += 1;
      return Promise.resolve({});
    });
  const setCustomKeyboard =
    options.setCustomKeyboard ??
    ((opts) => {
      themeCalls.push(opts);
      return Promise.resolve();
    });

  const makeCtx = () => ({
    fillStyle: "",
    clearRect: () => undefined,
    fillRect: () => undefined,
    getImageData: () => ({
      data:
        options.accentText && fakeFill === options.accentText
          ? new Uint8ClampedArray([255, 255, 255, 255])
          : new Uint8ClampedArray([102, 102, 255, 255]),
    }),
  });
  let fakeFill = "";
  const doc = {
    activeElement: null,
    createElement: () => ({
      getContext: () => ({
        set fillStyle(value: string) {
          fakeFill = value;
        },
        get fillStyle() {
          return fakeFill;
        },
        clearRect: () => undefined,
        fillRect: () => undefined,
        getImageData: makeCtx().getImageData,
      }),
    }),
    body: {
      ownerDocument: null as unknown,
      classList: { contains: (cls: string) => cls === "theme-dark" && options.dark === true },
    },
  };
  doc.body.ownerDocument = doc;

  const win = {
    addEventListener: target.addEventListener.bind(target),
    removeEventListener: target.removeEventListener.bind(target),
    dispatchEvent: target.dispatchEvent.bind(target),
    createEl: () => doc.createElement() as unknown as Pick<HTMLCanvasElement, "getContext">,
    fetch: fakeFetch({}),
    setTimeout: ((fn: () => void) => {
      const id = nextTimer++;
      timers.set(id, fn);
      return id;
    }) as unknown as typeof window.setTimeout,
    clearTimeout: ((id?: number) => {
      if (typeof id === "number") timers.delete(id);
    }) as unknown as typeof window.clearTimeout,
    document: doc as unknown as Document,
    CSS: { supports: (_prop: string, value: string) => Boolean(value) },
    getComputedStyle: () =>
      ({
        getPropertyValue: (name: string) => {
          if (name === "--interactive-accent") return options.accent ?? "#6666ff";
          if (name === "--text-on-accent") return options.accentText ?? "#ffffff";
          return "";
        },
      }) as unknown as CSSStyleDeclaration,
    app: {
      mobileToolbar: {
        keyboard: {
          mode: options.keyboardMode ?? "none",
          isAttaching: options.isAttaching ?? false,
        },
      },
      workspace: { activeEditor: { editor: { hasFocus: () => false } } },
    },
    Capacitor: {
      convertFileSrc: (url: string) => `capacitor://localhost/_capacitor_file_${url}`,
      Plugins: {
        Keyboard: {
          showAttachSheet,
          pickFiles,
          setCustomKeyboard,
        },
      },
    },
  };
  const originalDispatch = win.dispatchEvent;

  const fire = (type: string, props: Record<string, unknown> = {}) => {
    const event = Object.assign(
      new Event(type, { bubbles: true, cancelable: true }),
      props,
    ) as BridgeEvent;
    let stopped = false;
    const origStop = event.stopImmediatePropagation.bind(event);
    event.stopImmediatePropagation = () => {
      stopped = true;
      origStop();
    };
    win.dispatchEvent(event);
    return { event, stopped };
  };

  const runTimers = () => {
    const entries = [...timers.entries()];
    timers.clear();
    for (const [, fn] of entries) fn();
  };

  return {
    win,
    originalDispatch,
    themeCalls,
    showCalls,
    get pickFilesCalls() {
      return pickFilesCalls;
    },
    fire,
    runTimers,
    target,
  };
}

function fakeFetch(map: Record<string, { bytes: Uint8Array; type: string }>): typeof fetch {
  return (async (url: string | URL | Request) => {
    const key = String(url);
    const entry = map[key];
    if (!entry) return new Response(null, { status: 404 });
    return new Response(new Blob([entry.bytes.slice()]), {
      status: 200,
      headers: { "content-type": entry.type },
    });
  }) as unknown as typeof fetch;
}

const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

beforeEach(() => {
  resetFakes();
  Platform.isIosApp = true;
});

afterEach(() => {
  resetFakes();
});

describe("native iOS attach picker capabilities and platform isolation", () => {
  it("reports unavailable on desktop and Android and runs HTML fallback immediately", async () => {
    const env = makeFakeWindow();
    Platform.isIosApp = false;
    expect(canUseNativeIosAttachSheet({ win: env.win, platform: Platform })).toBe(false);
    expect(canUseNativeIosFilePicker({ win: env.win, platform: Platform })).toBe(false);

    Platform.isAndroidApp = true;
    expect(canUseNativeIosAttachSheet({ win: env.win, platform: Platform })).toBe(false);
    const fallback = vi.fn(() => "html-result");
    expect(
      await pickImagesWithFallback(
        { kind: "photos", multiple: true, win: env.win, platform: Platform },
        fallback,
      ),
    ).toBe("html-result");
    expect(fallback).toHaveBeenCalledTimes(1);
    expect(env.showCalls).toHaveLength(0);
    disposeNativeAttachCoordinator(env.win);
  });

  it("reports unavailable when Capacitor bridge methods are missing", () => {
    const env = makeFakeWindow();
    delete (env.win.Capacitor.Plugins.Keyboard as { pickFiles?: unknown }).pickFiles;
    expect(canUseNativeIosAttachSheet({ win: env.win, platform: Platform })).toBe(true);
    expect(canUseNativeIosFilePicker({ win: env.win, platform: Platform })).toBe(false);
    disposeNativeAttachCoordinator(env.win);
  });
});

describe("native iOS Photos flow", () => {
  it("initializes theme once, updates Add (N) on selection changes, and reopens synchronously", async () => {
    let resolveTheme!: () => void;
    const env = makeFakeWindow({
      dark: true,
      setCustomKeyboard: (opts) => {
        env.themeCalls.push(opts);
        return new Promise<void>((resolve) => {
          resolveTheme = resolve;
        });
      },
    });
    const fetchFn = fakeFetch({
      "capacitor://localhost/_capacitor_file_/p1.png": { bytes: PNG_BYTES, type: "image/png" },
    });

    const first = pickImagesWithFallback(
      { kind: "photos", multiple: true, win: env.win, platform: Platform, fetchFn },
      () => "fallback",
    );
    expect(env.themeCalls).toHaveLength(1);
    expect(env.themeCalls[0]).toMatchObject({ context: "none", dark: true, focused: false });
    expect(env.showCalls).toHaveLength(0);

    resolveTheme();
    await flush();
    expect(env.showCalls).toHaveLength(1);
    expect(env.showCalls[0].titles).toEqual({
      "attach-back": "Back",
      "photos-all": "All Photos",
    });

    env.fire("customKeyboardPhotosChanged", { count: 1 });
    expect(env.showCalls[1].titles["photos-add"]).toBe("Add 1 photo");

    env.fire("customKeyboardPhotosChanged", { detail: { count: 3 } });
    expect(env.showCalls[2].titles["photos-add"]).toBe("Add 3 photos");

    env.fire("customKeyboardPhotos", { files: [{ url: "/p1.png", name: "photo.png" }] });
    env.fire("customKeyboardAttachClosed");
    const result = await first;
    expect(result).toMatchObject({
      status: "picked",
      failedCount: 0,
      images: [{ mime: "image/png", name: "photo.png" }],
    });

    // Second open skips redundant setCustomKeyboard and calls showAttachSheet synchronously.
    const second = pickImagesWithFallback(
      { kind: "photos", multiple: true, win: env.win, platform: Platform, fetchFn },
      () => "fallback",
    );
    expect(env.themeCalls).toHaveLength(1);
    expect(env.showCalls).toHaveLength(4);
    env.fire("customKeyboardAttachClosed");
    expect(await second).toEqual({ status: "cancelled" });
    disposeNativeAttachCoordinator(env.win);
  });

  it("supersedes an active session cleanly on immediate reopen and distinguishes cancel vs launch error", async () => {
    const env = makeFakeWindow();
    const first = pickImagesWithFallback(
      { kind: "photos", multiple: true, win: env.win, platform: Platform },
      () => "fallback",
    );
    const second = pickImagesWithFallback(
      { kind: "photos", multiple: true, win: env.win, platform: Platform },
      () => "fallback",
    );
    expect(await first).toEqual({ status: "cancelled" });

    // Genuine cancel does NOT trigger HTML fallback.
    env.fire("customKeyboardAttachClosed");
    expect(await second).toEqual({ status: "cancelled" });

    // Launch error before any observed activity triggers HTML fallback.
    const throwing = makeFakeWindow({
      showAttachSheet: () => {
        throw new Error("boom");
      },
    });
    const fallback = vi.fn(() => "fallback-picked");
    expect(
      await pickImagesWithFallback(
        { kind: "photos", multiple: true, win: throwing.win, platform: Platform },
        fallback,
      ),
    ).toBe("fallback-picked");
    expect(fallback).toHaveBeenCalledTimes(1);
    disposeNativeAttachCoordinator(env.win);
    disposeNativeAttachCoordinator(throwing.win);
  });
});

describe("native iOS Keyboard.pickFiles()", () => {
  it("resolves directly, filters non-image files, and keeps single-image mode scanning past non-images", async () => {
    const env = makeFakeWindow({
      pickFiles: () =>
        Promise.resolve({
          files: [
            { url: "/notes.pdf", name: "notes.pdf", mime: "application/pdf" },
            { url: "/disguised.bin", name: "disguised.bin", mime: "application/octet-stream" },
            { url: "/photo.png", name: "photo.png", mime: "image/png" },
            { url: "/extra.png", name: "extra.png", mime: "image/png" },
          ],
        }),
    });
    const fetchFn = fakeFetch({
      "capacitor://localhost/_capacitor_file_/disguised.bin": {
        bytes: PDF_BYTES,
        type: "application/octet-stream",
      },
      "capacitor://localhost/_capacitor_file_/photo.png": { bytes: PNG_BYTES, type: "image/png" },
      "capacitor://localhost/_capacitor_file_/extra.png": { bytes: PNG_BYTES, type: "image/png" },
    });

    const single = await pickImagesWithFallback(
      { kind: "files", multiple: false, win: env.win, platform: Platform, fetchFn },
      () => "fallback",
    );
    expect(single).toMatchObject({
      status: "picked",
      skippedCount: 2,
      skippedNames: ["notes.pdf", "disguised.bin"],
      images: [{ name: "photo.png", mime: "image/png" }],
    });
    disposeNativeAttachCoordinator(env.win);
  });

  it("returns an error when only non-image files are picked and falls back on launch throw", async () => {
    const onlyPdf = makeFakeWindow({
      pickFiles: () =>
        Promise.resolve({ files: [{ url: "/a.pdf", name: "a.pdf", mime: "application/pdf" }] }),
    });
    const fallback = vi.fn(() => "html-fallback");
    const result = await pickImagesWithFallback(
      { kind: "files", multiple: true, win: onlyPdf.win, platform: Platform },
      fallback,
    );
    expect(result).toEqual({
      status: "error",
      reason: "Selected file is not a supported image.",
    });
    expect(fallback).not.toHaveBeenCalled();

    const failing = makeFakeWindow({
      pickFiles: () => Promise.reject(new Error("unavailable")),
    });
    expect(
      await pickImagesWithFallback(
        { kind: "files", multiple: true, win: failing.win, platform: Platform },
        fallback,
      ),
    ).toBe("html-fallback");
    expect(fallback).toHaveBeenCalledTimes(1);
    disposeNativeAttachCoordinator(onlyPdf.win);
    disposeNativeAttachCoordinator(failing.win);
  });
});

describe("split-pane yield and coordinator disposal", () => {
  it("yields bridge events when Obsidian is attaching and restores dispatchEvent on dispose", async () => {
    let attaching = true;
    const env = makeFakeWindow({ isAttaching: false });
    const session = pickImagesWithFallback(
      {
        kind: "photos",
        multiple: true,
        win: env.win,
        platform: Platform,
        isObsidianAttaching: () => attaching,
      },
      () => "fallback",
    );
    const seenByObsidian = vi.fn();
    env.target.addEventListener("customKeyboardPhotos", seenByObsidian);

    // While Obsidian is attaching in another pane, our listener yields.
    const yielded = env.fire("customKeyboardPhotos", { files: [{ url: "/x.png", name: "x.png" }] });
    expect(yielded.stopped).toBe(false);
    expect(seenByObsidian).toHaveBeenCalledTimes(1);

    // Cancelling after selecting a photo starts stale-export drain; Obsidian still wins if attaching.
    attaching = false;
    env.fire("customKeyboardPhotosChanged", { count: 1 });
    const controller = new AbortController();
    const drained = pickImagesWithFallback(
      {
        kind: "photos",
        multiple: true,
        win: env.win,
        platform: Platform,
        signal: controller.signal,
        isObsidianAttaching: () => attaching,
      },
      () => "fallback",
    );
    expect(await session).toEqual({ status: "cancelled" });
    env.fire("customKeyboardPhotosChanged", { count: 1 });
    controller.abort();
    expect(await drained).toEqual({ status: "cancelled" });

    attaching = true;
    const drainYield = env.fire("customKeyboardPhotos", { files: [] });
    expect(drainYield.stopped).toBe(false);

    // Once Obsidian is idle, stale export is swallowed once.
    attaching = false;
    const drainSwallow = env.fire("customKeyboardPhotos", { files: [] });
    expect(drainSwallow.stopped).toBe(true);

    disposeNativeAttachCoordinator(env.win);
    expect(env.win.dispatchEvent).toBe(env.originalDispatch);
  });
});

describe("toolbar, secondary menu, and inline single-image wiring", () => {
  it("mounts Photos, chevron, and Camera even when image is absent from layout.middle", () => {
    const tools = makeButton("div");
    const toolbox = makeButton("button");
    const pen = makeButton("button");
    tools.insertBefore(pen, null);
    tools.insertBefore(toolbox, null);

    const folds: { button: FakeButton; rank: number }[] = [{ button: pen, rank: 1 }];
    const buttons = mountIosImageButtons(
      () => null,
      () => {
        const b = makeButton();
        b.addClass("is-unlisted");
        return b as unknown as HTMLButtonElement;
      },
      (offset) => {
        const b = makeButton();
        folds.push({ button: b, rank: 12 + offset });
        return b as unknown as HTMLButtonElement;
      },
      (_label, b) => folds.push({ button: b as unknown as FakeButton, rank: 12.4 }),
    );
    placeIosImageButtons(
      buttons,
      tools as unknown as HTMLElement,
      toolbox as unknown as HTMLElement,
      false,
    );

    expect(buttons.photos.hasClass("is-unlisted")).toBe(false);
    expect(buttons.photos.hasClass("goodobsidian-ios-photos")).toBe(true);
    expect(buttons.chevron.getAttribute("aria-haspopup")).toBe("menu");
    expect(buttons.camera.hasClass("goodobsidian-ios-camera")).toBe(true);
    expect(tools.children).toEqual([
      pen,
      buttons.photos as unknown as FakeButton,
      buttons.chevron as unknown as FakeButton,
      buttons.camera as unknown as FakeButton,
      toolbox,
    ]);

    const ordered = reorderIosImageFolds(
      folds as unknown as { button: Element; rank: number }[],
      buttons,
      (a, b) => a.rank - b.rank,
    );
    expect(ordered.map((item) => item.button)).toEqual([
      pen,
      buttons.chevron,
      buttons.camera,
      buttons.photos,
    ]);
  });

  it("respects canScan in imageMenuEntries and keeps inline pickers single-image", async () => {
    const unregisterScan = registerImageMenuEntry({
      id: "scan",
      icon: "scan-line",
      label: "Scan document",
      order: 40,
      run: () => undefined,
    });
    try {
      expect(imageMenuEntries(false).some((entry) => entry.id === "scan")).toBe(false);
      expect(imageMenuEntries(true).some((entry) => entry.id === "scan")).toBe(true);
    } finally {
      unregisterScan();
    }

    let pickFilesCalled = 0;
    const env = makeFakeWindow({
      pickFiles: () => {
        pickFilesCalled += 1;
        return Promise.resolve({ files: [] });
      },
    });
    const fakeDoc = { defaultView: env.win } as unknown as Document;
    const insertBytes = vi.fn(() => Promise.resolve(null));
    const ctx: IosImageContext = {
      app: {} as IosImageContext["app"],
      notePath: "note.md",
      host: { ownerDocument: fakeDoc } as unknown as HTMLElement,
      insertBytes,
      insertVaultFile: () => Promise.resolve(null),
      generate: () => undefined,
    };
    const actions = new IosImageActions(() => ctx);
    await actions.pick("files");
    expect(pickFilesCalled).toBe(1);
    expect(notices).toHaveLength(0);
    actions.destroy();
    disposeNativeAttachCoordinator(env.win);
  });

  it("enforces multiple: false when insertManyBytes is absent and bypasses native sheet for camera", async () => {
    const fetchFn = fakeFetch({
      "capacitor://localhost/_capacitor_file_/a.png": { bytes: PNG_BYTES, type: "image/png" },
      "capacitor://localhost/_capacitor_file_/b.png": { bytes: PNG_BYTES, type: "image/png" },
    });
    const env = makeFakeWindow();
    env.win.fetch = fetchFn;
    const inlineInserted: string[] = [];
    const inlineDoc = {
      defaultView: env.win,
    } as unknown as Document;
    const inlineCtx: IosImageContext = {
      app: {} as IosImageContext["app"],
      notePath: "note.md",
      host: { ownerDocument: inlineDoc } as unknown as HTMLElement,
      insertBytes: (_bytes, _mime, name) => {
        inlineInserted.push(name);
        return Promise.resolve(null);
      },
      insertVaultFile: () => Promise.resolve(null),
      generate: () => undefined,
    };
    const inlineActions = new IosImageActions(() => inlineCtx);
    const inlinePick = inlineActions.pick("photos");
    await flush();
    env.fire("customKeyboardPhotos", {
      files: [
        { url: "/a.png", name: "a.png" },
        { url: "/b.png", name: "b.png" },
      ],
    });
    env.fire("customKeyboardAttachClosed");
    await inlinePick;
    expect(inlineInserted).toEqual(["a.png"]);
    inlineActions.destroy();

    // Camera goes straight to the HTML capture="environment" input without calling showAttachSheet.
    const camEnv = makeFakeWindow();
    const createdInputs: Record<string, unknown>[] = [];
    const fakeInput = {
      multiple: false,
      files: [],
      setAttribute: (key: string, value: string) => {
        createdInputs[0][key] = value;
      },
      addEventListener: (type: string, fn: () => void) => {
        if (type === "cancel") fakeInput.onCancel = fn;
      },
      removeEventListener: () => undefined,
      remove: () => undefined,
      click: () => fakeInput.onCancel(),
      onCancel: (): void => undefined,
    };
    const camCtx: IosImageContext = {
      app: {} as IosImageContext["app"],
      notePath: "note.md",
      host: {
        ownerDocument: { defaultView: camEnv.win },
        createEl: () => {
          createdInputs.push({});
          return fakeInput;
        },
      } as unknown as HTMLElement,
      insertBytes: () => Promise.resolve(null),
      insertVaultFile: () => Promise.resolve(null),
      generate: () => undefined,
    };
    const camActions = new IosImageActions(() => camCtx);
    await camActions.pick("camera");
    expect(camEnv.showCalls).toHaveLength(0);
    expect(createdInputs[0]).toEqual({ capture: "environment" });
    camActions.destroy();
    disposeNativeAttachCoordinator(env.win);
    disposeNativeAttachCoordinator(camEnv.win);
  });
});
