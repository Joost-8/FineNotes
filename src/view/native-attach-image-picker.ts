/**
 * Native iOS/iPadOS image picker bridge for Obsidian Mobile (1.16+).
 *
 * Opens the platform's floating Photos grid (`Keyboard.showAttachSheet`) and
 * Files picker (`Keyboard.pickFiles`), while keeping desktop, Android, and
 * older Obsidian versions on the standard HTML `<input type="file">` fallback.
 *
 * Coordinates active sessions per window so split-pane Markdown attachments
 * (`isObsidianAttaching`), immediate reopens, and late exports never collide.
 */

import { Platform } from "obsidian";
import { extensionForMime, normalizeMime, sniffImageMime } from "../canvas/image-raster";
import { t, tn } from "../i18n/translate";

export interface PickedImageData {
  bytes: ArrayBuffer;
  mime: string;
  name: string;
}

export type AttachImageResult =
  | {
      status: "picked";
      images: PickedImageData[];
      failedCount: number;
      failedNames: string[];
      skippedCount?: number;
      skippedNames?: string[];
    }
  | { status: "cancelled" }
  | { status: "unavailable"; reason: string }
  | { status: "error"; reason: string };

type SessionResult = AttachImageResult | { status: "launch-error"; reason: string };
type SheetKind = "photos" | "camera";
type Kind = SheetKind | "files";
type Titles = Record<string, string>;
type NativeColor = [number, number, number, number];

interface IdleKeyboardTheme {
  context: "none";
  enabledCommands: [];
  activeCommands: [];
  titles: Titles;
  sendsReturn: false;
  sendsBackspace: false;
  modes: [];
  accentColor: NativeColor;
  accentTextColor: NativeColor;
  menus: Record<string, never>;
  focused: false;
  dark: boolean;
}

interface AttachWindow extends Pick<
  Window,
  "addEventListener" | "removeEventListener" | "setTimeout" | "clearTimeout"
> {
  dispatchEvent?: Window["dispatchEvent"];
  document?: Document;
  createEl?: (tag: "canvas") => Pick<HTMLCanvasElement, "getContext">;
  getComputedStyle?: Window["getComputedStyle"];
  CSS?: { supports?: (property: string, value: string) => boolean };
  fetch?: typeof fetch;
  app?: {
    mobileToolbar?: {
      keyboard?: {
        mode?: string;
        isAttaching?: unknown;
        attachSheet?: unknown;
        attachPickerOpen?: unknown;
      };
    };
    workspace?: { activeEditor?: { editor?: { hasFocus: () => boolean } } };
  };
  Capacitor?: {
    Plugins?: {
      Keyboard?: {
        showAttachSheet?: (options: { kind: SheetKind; titles: Titles }) => unknown;
        pickFiles?: () => unknown;
        setCustomKeyboard?: (options: IdleKeyboardTheme) => unknown;
      };
    };
    convertFileSrc?: (url: string) => string;
  };
}

export interface NativeAttachEnvironment {
  win?: AttachWindow;
  platform?: Pick<typeof Platform, "isIosApp">;
}

export interface NativeAttachOptions extends NativeAttachEnvironment {
  kind: Kind;
  multiple: boolean;
  signal?: AbortSignal;
  exportGraceMs?: number;
  staleExportDrainMs?: number;
  trailingCloseGraceMs?: number;
  isObsidianAttaching?: () => boolean;
  sessionTimeoutMs?: number;
  fetchFn?: typeof fetch;
  titles?: {
    photos?: Partial<Record<"attach-back" | "photos-all", string>>;
    photosAdd?: (count: number) => string;
    camera?: Partial<
      Record<
        "attach-back" | "camera-shutter" | "camera-flip" | "camera-unavailable" | "camera-denied",
        string
      >
    >;
  };
}

interface AttachEvent extends Event {
  count?: unknown;
  files?: unknown;
  detail?: { count?: unknown; files?: unknown };
}

const PHOTOS_CHANGED = "customKeyboardPhotosChanged";
const PHOTOS_PICKED = "customKeyboardPhotos";
const ATTACH_CLOSED = "customKeyboardAttachClosed";
const BRIDGE_EVENTS = [PHOTOS_CHANGED, PHOTOS_PICKED, ATTACH_CLOSED];
const CANCELLED: AttachImageResult = { status: "cancelled" };

type DrainReason = "stale-export-draining" | "trailing-close-draining";
const coordinators = new WeakMap<AttachWindow, ReturnType<typeof createCoordinator>>();

function stopBridgeEvent(event: Event): void {
  event.stopImmediatePropagation();
  event.stopPropagation();
}

function listenToBridge(
  win: AttachWindow,
  types: string[],
  handle: (event: AttachEvent) => boolean,
): (() => void) | undefined {
  const dispatch = win.dispatchEvent;
  const descriptor = Object.getOwnPropertyDescriptor(win, "dispatchEvent");
  // Direct Window dispatch can reach previously registered target listeners before capture.
  const intercept = function (this: AttachWindow, event: Event): boolean {
    if (this === win && types.includes(event.type) && handle(event)) return !event.defaultPrevented;
    return dispatch!.call(this, event);
  };
  if (dispatch) {
    try {
      win.dispatchEvent = intercept;
    } catch {
      return undefined;
    }
    if (win.dispatchEvent !== intercept) return undefined;
  }
  for (const type of types) win.addEventListener(type, handle, { capture: true });
  return () => {
    for (const type of types) win.removeEventListener(type, handle, { capture: true });
    if (win.dispatchEvent !== intercept) return;
    if (descriptor) Object.defineProperty(win, "dispatchEvent", descriptor);
    else delete win.dispatchEvent;
  };
}

function defaultIsObsidianAttaching(win: AttachWindow): boolean {
  const keyboard = win.app?.mobileToolbar?.keyboard;
  return Boolean(keyboard?.isAttaching || keyboard?.attachSheet || keyboard?.attachPickerOpen);
}

function createCoordinator(win: AttachWindow) {
  let timer: number | undefined;
  let detach: (() => void) | undefined;

  function clearDrain(): void {
    win.clearTimeout(timer);
    timer = undefined;
    detach?.();
    detach = undefined;
  }

  return {
    active: undefined as (() => void) | undefined,
    disposed: false,
    lastPhotosTheme: undefined as string | undefined,
    pendingPhotosTheme: undefined as { signature: string; promise: Promise<void> } | undefined,
    clearDrain,
    drain(
      reason: DrainReason,
      {
        staleExportDrainMs = 60_000,
        trailingCloseGraceMs = 2_000,
        isObsidianAttaching = () => defaultIsObsidianAttaching(win),
      }: NativeAttachOptions,
    ): void {
      if (this.disposed) return;
      clearDrain();
      const staleExport = reason === "stale-export-draining";
      detach = listenToBridge(win, [staleExport ? PHOTOS_PICKED : ATTACH_CLOSED], (event) => {
        if (this.active || isObsidianAttaching()) return false;
        stopBridgeEvent(event);
        clearDrain();
        return true;
      });
      if (detach) {
        timer = win.setTimeout(clearDrain, staleExport ? staleExportDrainMs : trailingCloseGraceMs);
      }
    },
    dispose(): void {
      this.disposed = true;
      this.active?.();
      clearDrain();
    },
  };
}

/** Tear down any active native attach session and drain listeners for `win`. */
export function disposeNativeAttachCoordinator(
  win: AttachWindow | undefined = typeof window === "undefined" ? undefined : window,
): void {
  if (!win) return;
  coordinators.get(win)?.dispose();
  coordinators.delete(win);
}

type NativeKeyboard = NonNullable<
  NonNullable<NonNullable<AttachWindow["Capacitor"]>["Plugins"]>["Keyboard"]
>;
type NativeSheetBridge = {
  win: AttachWindow;
  keyboard: NativeKeyboard;
  kind: SheetKind;
  show: (options: { kind: SheetKind; titles: Titles }) => unknown;
  convert: (url: string) => string;
};
type NativeFilesBridge = {
  win: AttachWindow;
  keyboard: NativeKeyboard;
  kind: "files";
  pickFiles: () => unknown;
  convert: (url: string) => string;
};
type NativeBridge = NativeSheetBridge | NativeFilesBridge;

function nativeBridge(
  {
    win = typeof window === "undefined" ? undefined : window,
    platform = Platform,
  }: NativeAttachEnvironment,
  kind: Kind = "photos",
): NativeBridge | undefined {
  if (platform?.isIosApp !== true || !win) return undefined;
  const capacitor = win.Capacitor;
  const keyboard = capacitor?.Plugins?.Keyboard;
  const convert = capacitor?.convertFileSrc;
  if (!keyboard || typeof convert !== "function") return undefined;
  if (kind === "files") {
    const pickFiles = keyboard.pickFiles;
    if (typeof pickFiles !== "function") return undefined;
    return {
      win,
      keyboard,
      kind: "files",
      pickFiles: pickFiles.bind(keyboard),
      convert: convert.bind(capacitor),
    };
  }
  const show = keyboard.showAttachSheet;
  if (typeof show !== "function") return undefined;
  return {
    win,
    keyboard,
    kind,
    show: show.bind(keyboard),
    convert: convert.bind(capacitor),
  };
}

/** True when the native iOS attach sheet can be used for `kind`. */
export function canUseNativeIosAttachSheet(
  env: NativeAttachEnvironment & { kind?: Kind } = {},
): boolean {
  return nativeBridge(env, env.kind ?? "photos") !== undefined;
}

/** True when the native iOS Files picker (`Keyboard.pickFiles`) is available. */
export function canUseNativeIosFilePicker(env: NativeAttachEnvironment = {}): boolean {
  return nativeBridge(env, "files") !== undefined;
}

function initializeIdlePhotosTheme(
  { win, keyboard }: NativeSheetBridge,
  state: ReturnType<typeof createCoordinator>,
  isObsidianAttaching: () => boolean,
): Promise<void> | undefined {
  const body = win.document?.body;
  if (
    !body ||
    win.app?.mobileToolbar?.keyboard?.mode !== "none" ||
    isObsidianAttaching() ||
    win.app.workspace?.activeEditor?.editor?.hasFocus() ||
    body.ownerDocument.activeElement?.closest(
      "input, textarea, [contenteditable]:not([contenteditable=false])",
    )
  ) {
    return undefined;
  }

  // Obsidian 1.16's idle update sends a null accent. Apply the active theme
  // using native RGBA colors while keeping the custom keyboard inactive, and
  // memoize the applied signature so repeated opens avoid redundant resets.
  try {
    if (typeof keyboard.setCustomKeyboard !== "function") return undefined;
    const style = win.getComputedStyle?.(body);
    const canvasEl = win.createEl ? win.createEl("canvas") : createEl("canvas");
    const canvas = canvasEl.getContext("2d");
    const supports =
      win.CSS?.supports ?? (typeof CSS === "undefined" ? undefined : CSS.supports.bind(CSS));
    if (!style || !canvas || typeof supports !== "function") return undefined;
    const rgba = (property: string): NativeColor | undefined => {
      const color = style.getPropertyValue(property).trim();
      if (!color || !supports("color", color)) return undefined;
      canvas.fillStyle = color;
      canvas.clearRect(0, 0, 1, 1);
      canvas.fillRect(0, 0, 1, 1);
      const [r, g, b, a] = canvas.getImageData(0, 0, 1, 1).data;
      return a > 0 ? [r / 255, g / 255, b / 255, a / 255] : undefined;
    };
    const accentColor = rgba("--interactive-accent");
    const accentTextColor = rgba("--text-on-accent");
    if (!accentColor || !accentTextColor) return undefined;
    const dark = body.classList.contains("theme-dark");
    const signature = JSON.stringify({ dark, accentColor, accentTextColor });
    if (state.lastPhotosTheme === signature) return undefined;
    if (state.pendingPhotosTheme?.signature === signature) return state.pendingPhotosTheme.promise;
    const call = keyboard.setCustomKeyboard({
      context: "none",
      enabledCommands: [],
      activeCommands: [],
      titles: {},
      sendsReturn: false,
      sendsBackspace: false,
      modes: [],
      accentColor,
      accentTextColor,
      menus: {},
      focused: false,
      dark,
    });
    const pending: { signature: string; promise: Promise<void> } = {
      signature,
      promise: Promise.resolve(call)
        .then(
          () => {
            state.lastPhotosTheme = signature;
          },
          () => {
            // Optional theme styling must never prevent the Photos sheet from opening.
          },
        )
        .finally(() => {
          if (state.pendingPhotosTheme === pending) state.pendingPhotosTheme = undefined;
        }),
    };
    state.pendingPhotosTheme = pending;
    return pending.promise;
  } catch {
    // Optional theme styling must never prevent the Photos sheet from opening.
    return undefined;
  }
}

function sheetTitles({ kind, titles }: NativeAttachOptions, count: number): Titles {
  if (kind === "camera") {
    return {
      "attach-back": titles?.camera?.["attach-back"] ?? t("surface.imageMenu.nativeBack"),
      "camera-shutter": titles?.camera?.["camera-shutter"] ?? t("surface.imageMenu.cameraShutter"),
      "camera-flip": titles?.camera?.["camera-flip"] ?? t("surface.imageMenu.cameraFlip"),
      "camera-unavailable":
        titles?.camera?.["camera-unavailable"] ?? t("surface.imageMenu.cameraUnavailable"),
      "camera-denied": titles?.camera?.["camera-denied"] ?? t("surface.imageMenu.cameraDenied"),
    };
  }
  const photos: Titles = {
    "attach-back": titles?.photos?.["attach-back"] ?? t("surface.imageMenu.nativeBack"),
    "photos-all": titles?.photos?.["photos-all"] ?? t("surface.imageMenu.photosAll"),
  };
  if (count > 0) {
    photos["photos-add"] = titles?.photosAdd?.(count) ?? tn("surface.imageMenu.photosAdd", count);
  }
  return photos;
}

const EXTENSION_MIMES = new Map([
  ["jpg", "image/jpeg"],
  ["jpeg", "image/jpeg"],
  ["png", "image/png"],
  ["gif", "image/gif"],
  ["webp", "image/webp"],
  ["bmp", "image/bmp"],
  ["svg", "image/svg+xml"],
  ["avif", "image/avif"],
  ["heic", "image/heic"],
  ["heif", "image/heif"],
  ["tif", "image/tiff"],
  ["tiff", "image/tiff"],
]);

function extensionOfFile(value: unknown): string {
  if (typeof value !== "string") return "";
  const withoutQuery = value.split(/[?#]/)[0];
  const leaf = withoutQuery.split(/[/\\]/).pop() ?? "";
  const match = /\.(\w{1,10})$/.exec(leaf);
  return match ? match[1].toLowerCase() : "";
}

function isExplicitNonImageFile(
  file: { url?: unknown; name?: unknown; mime?: unknown; type?: unknown } | null | undefined,
): boolean {
  if (!file) return false;
  const rawMime =
    typeof file.mime === "string" ? file.mime : typeof file.type === "string" ? file.type : "";
  const declared = rawMime.trim() ? normalizeMime(rawMime) : "";
  if (declared && declared !== "application/octet-stream" && !/^image\/[\w.+-]+$/.test(declared)) {
    return true;
  }
  const ext = extensionOfFile(file.name) || extensionOfFile(file.url);
  if (ext && !EXTENSION_MIMES.has(ext) && !/^image\/[\w.+-]+$/.test(declared)) {
    return true;
  }
  return false;
}

function isSupportedImageBytes(bytes: ArrayBuffer, contentType: string, name: string): boolean {
  if (sniffImageMime(new Uint8Array(bytes, 0, Math.min(bytes.byteLength, 512)))) return true;
  const header = normalizeMime(contentType);
  if (/^image\/[\w.+-]+$/.test(header)) return true;
  if (header && header !== "application/octet-stream") return false;
  const ext = extensionOfFile(name);
  return ext ? EXTENSION_MIMES.has(ext) : false;
}

function safeName(name: unknown, index: number): string {
  const leaf = typeof name === "string" ? (name.split(/[/\\]/).pop() ?? "") : "";
  const cleaned = Array.from(leaf.normalize("NFC"), (character) =>
    character.charCodeAt(0) < 32 ? " " : character,
  )
    .join("")
    .replace(/[<>:"|?*]/g, " ")
    .trim()
    .replace(/^\.+|[. ]+$/g, "")
    .trim();
  return cleaned || `Image ${index + 1}`;
}

function normalizedImage(bytes: ArrayBuffer, contentType: string, name: string): PickedImageData {
  const ext = /\.(\w{1,10})$/.exec(name)?.[1];
  const header = normalizeMime(contentType);
  const mime =
    sniffImageMime(new Uint8Array(bytes, 0, Math.min(bytes.byteLength, 512))) ??
    (/^image\/[\w.+-]+$/.test(header)
      ? header
      : (EXTENSION_MIMES.get(ext?.toLowerCase() ?? "") ?? "image/jpeg"));
  const knownExt = extensionForMime(mime);
  const extraExt = [...EXTENSION_MIMES].find(([, type]) => type === mime)?.[0];
  return {
    bytes,
    mime,
    name: ext ? name : `${name}.${knownExt === "img" ? (extraExt ?? "jpg") : knownExt}`,
  };
}

async function readImages(
  files: unknown[],
  convert: (url: string) => string,
  fetchFn: typeof fetch,
  signal: AbortSignal,
  { filterImages = false, multiple = true }: { filterImages?: boolean; multiple?: boolean } = {},
): Promise<AttachImageResult> {
  const images: PickedImageData[] = [];
  const failedNames: string[] = [];
  const skippedNames: string[] = [];
  for (const [index, value] of files.entries()) {
    if (signal.aborted) return CANCELLED;
    if (!multiple && images.length >= 1) break;
    const file = value as
      { url?: unknown; name?: unknown; mime?: unknown; type?: unknown } | null | undefined;
    const name = safeName(file?.name, index);
    if (filterImages && isExplicitNonImageFile(file)) {
      skippedNames.push(name);
      continue;
    }
    try {
      if (typeof file?.url !== "string" || !file.url.trim()) {
        throw new Error("Missing native file URL");
      }
      const response = await fetchFn(convert(file.url), { signal });
      if (!response.ok) throw new Error(`Image download failed (${response.status})`);
      const contentType = response.headers.get("content-type") ?? "";
      const bytes = await response.arrayBuffer();
      if (bytes.byteLength === 0) throw new Error("Empty image");
      if (filterImages && !isSupportedImageBytes(bytes, contentType, name)) {
        skippedNames.push(name);
        continue;
      }
      images.push(normalizedImage(bytes, contentType, name));
    } catch {
      failedNames.push(name);
    }
  }
  if (images.length > 0) {
    return skippedNames.length > 0
      ? {
          status: "picked",
          images,
          failedCount: failedNames.length,
          failedNames,
          skippedCount: skippedNames.length,
          skippedNames,
        }
      : { status: "picked", images, failedCount: failedNames.length, failedNames };
  }
  if (skippedNames.length > 0 && failedNames.length === 0) {
    return {
      status: "error",
      reason: tn("surface.imageMenu.nativeUnsupported", skippedNames.length),
    };
  }
  return { status: "error", reason: t("surface.imageMenu.nativeReadFailed") };
}

function startNativeSession(
  options: NativeAttachOptions,
  bridge: NativeBridge,
): SessionResult | Promise<SessionResult> {
  const { win, convert } = bridge;
  // Local Capacitor WebView asset URLs (capacitor://localhost/...) cannot be
  // read through Obsidian's HTTP-only requestUrl helper, so callers use fetch.
  const {
    kind,
    multiple,
    signal,
    fetchFn = win.fetch?.bind(win),
    exportGraceMs = 1_500,
    sessionTimeoutMs = 5 * 60_000,
  } = options;
  if (!fetchFn) {
    return { status: "error", reason: t("surface.imageMenu.nativeReadFailed") };
  }
  let coordinator = coordinators.get(win);
  if (!coordinator) {
    coordinator = createCoordinator(win);
    coordinators.set(win, coordinator);
  }
  if (coordinator.disposed) return CANCELLED;
  const state = coordinator;

  return new Promise((resolve) => {
    const downloads = new AbortController();
    const isObsidianAttaching =
      options.isObsidianAttaching ?? (() => defaultIsObsidianAttaching(win));
    const handles: { detach?: () => void; sessionTimer?: number; graceTimer?: number } = {};
    let pickedPhotoCount = 0;
    let observedActivity = false;
    let closed = false;
    let receivedFiles = false;
    let settled = false;

    const mayExport = (): boolean => kind === "camera" || kind === "files" || pickedPhotoCount > 0;
    const mayHaveLateExport = (): boolean => !receivedFiles && mayExport();
    const finish = (result: SessionResult, drain?: DrainReason): void => {
      if (settled) return;
      settled = true;
      handles.detach?.();
      win.clearTimeout(handles.graceTimer);
      win.clearTimeout(handles.sessionTimer);
      signal?.removeEventListener("abort", cancel);
      if (state.active === cancel) state.active = undefined;
      if (receivedFiles && !closed) state.drain("trailing-close-draining", options);
      else if (drain) state.drain(drain, options);
      downloads.abort();
      resolve(result);
    };
    const cancel = (): void =>
      finish(CANCELLED, mayHaveLateExport() ? "stale-export-draining" : undefined);
    const launchFailed = (): void => {
      if (!observedActivity) {
        finish({ status: "launch-error", reason: t("surface.imageMenu.nativeOpenFailed") });
      }
    };
    const handlePickedFiles = (files: unknown): void => {
      if (!Array.isArray(files) || receivedFiles) return;
      receivedFiles = true;
      if (files.length === 0) {
        finish(CANCELLED);
        return;
      }
      win.clearTimeout(handles.graceTimer);
      // Keep scanning past leading non-images in single-image Files mode.
      const selected = kind === "files" || multiple ? files : files.slice(0, 1);
      void readImages(selected, convert, fetchFn, downloads.signal, {
        filterImages: kind === "files",
        multiple,
      }).then(finish, () =>
        finish({ status: "error", reason: t("surface.imageMenu.nativeReadFailed") }),
      );
    };
    const showSheet = (): void => {
      if (bridge.kind === "files") {
        try {
          void Promise.resolve(bridge.pickFiles()).then((resolved) => {
            if (
              settled ||
              receivedFiles ||
              state.active !== cancel ||
              state.disposed ||
              signal?.aborted
            ) {
              return;
            }
            const files =
              resolved && typeof resolved === "object"
                ? (resolved as { files?: unknown }).files
                : undefined;
            if (Array.isArray(files)) {
              observedActivity = true;
              handlePickedFiles(files);
            }
          }, launchFailed);
        } catch {
          launchFailed();
        }
        return;
      }
      try {
        void Promise.resolve(
          bridge.show({ kind: bridge.kind, titles: sheetTitles(options, pickedPhotoCount) }),
        ).catch(launchFailed);
      } catch {
        launchFailed();
      }
    };
    function onEvent(event: AttachEvent): boolean {
      if (isObsidianAttaching()) {
        if (closed && !receivedFiles) cancel();
        return false;
      }
      stopBridgeEvent(event);
      observedActivity = true;
      if (event.type === ATTACH_CLOSED && !closed) {
        closed = true;
        if (!receivedFiles) {
          if (mayExport()) handles.graceTimer = win.setTimeout(cancel, exportGraceMs);
          else finish(CANCELLED);
        }
        return true;
      }
      if (receivedFiles) return true;

      if (event.type === PHOTOS_CHANGED && kind === "photos") {
        if (closed) return true;
        const count = [event.count, event.detail?.count].find(
          (value): value is number =>
            typeof value === "number" && Number.isSafeInteger(value) && value >= 0,
        );
        if (count !== undefined) {
          pickedPhotoCount = count;
          showSheet();
        }
      } else if (event.type === PHOTOS_PICKED) {
        handlePickedFiles(event.files ?? event.detail?.files);
      }
      return true;
    }

    state.active?.();
    if (signal?.aborted || state.disposed || state.active) {
      finish(CANCELLED);
      return;
    }
    state.clearDrain();
    state.active = cancel;
    handles.detach = listenToBridge(win, BRIDGE_EVENTS, onEvent);
    if (!handles.detach) {
      finish({ status: "error", reason: t("surface.imageMenu.nativeEventsFailed") });
      return;
    }
    signal?.addEventListener("abort", cancel, { once: true });
    handles.sessionTimer = win.setTimeout(cancel, sessionTimeoutMs);
    const themeUpdate =
      bridge.kind === "photos"
        ? initializeIdlePhotosTheme(bridge, state, isObsidianAttaching)
        : undefined;
    if (themeUpdate) {
      void themeUpdate.then(() => {
        if (!settled && state.active === cancel && !state.disposed && !signal?.aborted) showSheet();
      });
    } else {
      showSheet();
    }
  });
}

/** Open the native iOS image picker without HTML fallback. */
export async function pickNativeIosAttachImages(
  options: NativeAttachOptions,
): Promise<AttachImageResult> {
  if (options.signal?.aborted) return CANCELLED;
  const bridge = nativeBridge(options, options.kind);
  if (!bridge) {
    return { status: "unavailable", reason: t("surface.imageMenu.nativeUnavailable") };
  }
  const result = await startNativeSession(options, bridge);
  return result.status === "launch-error" ? { status: "error", reason: result.reason } : result;
}

/** Open the native iOS image picker, falling back to HTML only when unavailable or launch fails. */
export async function pickImagesWithFallback<T>(
  options: NativeAttachOptions,
  htmlFallbackFn: () => T,
): Promise<AttachImageResult | Awaited<T>> {
  if (options.signal?.aborted) return CANCELLED;
  const bridge = nativeBridge(options, options.kind);
  if (!bridge) return await htmlFallbackFn();
  const session = startNativeSession(options, bridge);
  const result = session instanceof Promise ? await session : session;
  if (result.status !== "launch-error") return result;
  return options.signal?.aborted ? CANCELLED : await htmlFallbackFn();
}
