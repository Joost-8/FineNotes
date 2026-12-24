import { describe, expect, it } from "vitest";
import {
  type AiMenuContext,
  type AiSetup,
  type DeviceReading,
  aiKeyFolded,
  audioAvailability,
  buildAiMenu,
  imageAvailability,
  resolveImageVendor,
  resolveTranscribeVendor,
  textAvailability,
  transcriptionAvailability,
} from "../../src/recognition/ai-menu-model";
import type { KeySlot } from "../../src/recognition/audio-request";

function setup(fields: Partial<AiSetup> & { keys?: KeySlot[] } = {}): AiSetup {
  const keys = new Set(fields.keys ?? []);
  return {
    vendor: "anthropic",
    baseUrl: "",
    imageVendor: "same",
    hasKey: (slot) => keys.has(slot),
    ...fields,
  };
}

function context(fields: Partial<AiMenuContext> = {}): AiMenuContext {
  return {
    setup: setup({ keys: ["anthropic"] }),
    notebookAskable: true,
    multiPage: true,
    ...fields,
  };
}

const byId = (items: ReturnType<typeof buildAiMenu>) =>
  Object.fromEntries(items.map((item) => [item.id, item]));

describe("availability", () => {
  it("needs the text vendor's own key", () => {
    expect(textAvailability(setup())).toEqual({ enabled: false, reason: "Needs an Anthropic key" });
    expect(textAvailability(setup({ keys: ["anthropic"] })).enabled).toBe(true);
    expect(textAvailability(setup({ vendor: "google", keys: ["anthropic"] })).reason).toBe(
      "Needs a Google key",
    );
  });

  it("needs a usable URL, not a key, for a custom endpoint", () => {
    expect(textAvailability(setup({ vendor: "custom" })).reason).toMatch(/endpoint's URL/);
    expect(textAvailability(setup({ vendor: "custom", baseUrl: "localhost:11434" })).enabled).toBe(
      false,
    );
    expect(
      textAvailability(setup({ vendor: "custom", baseUrl: "http://localhost:11434/v1" })).enabled,
    ).toBe(true);
  });

  it("explains that Claude cannot make images, and names the key an image vendor needs", () => {
    expect(imageAvailability(setup({ keys: ["anthropic"] })).reason).toMatch(
      /Claude cannot make images/,
    );
    expect(imageAvailability(setup({ vendor: "custom" })).reason).toMatch(/OpenAI, Google/);
    const separate = setup({ keys: ["anthropic"], imageVendor: "openai" });
    expect(imageAvailability(separate)).toEqual({
      enabled: false,
      reason: "Needs an OpenAI key for images",
    });
    expect(imageAvailability({ ...separate, hasKey: () => true }).enabled).toBe(true);
    expect(imageAvailability(setup({ vendor: "google", keys: ["google"] })).enabled).toBe(true);
  });

  it("resolves the transcription vendor, an unknown one as the AI service's", () => {
    expect(resolveTranscribeVendor("same", "openai")).toBe("openai");
    expect(resolveTranscribeVendor("google", "openai")).toBe("google");
    expect(resolveTranscribeVendor("custom", "openai")).toBe("openai");
    expect(resolveTranscribeVendor(undefined, "anthropic")).toBe("anthropic");
  });

  it("resolves the image vendor", () => {
    expect(resolveImageVendor("same", "openrouter")).toBe("openrouter");
    expect(resolveImageVendor("google", "anthropic")).toBe("google");
  });

  it("gates audio on the service chosen for recordings, not the chat's", () => {
    expect(audioAvailability(setup({ keys: ["anthropic"] })).enabled).toBe(false);
    expect(audioAvailability(setup({ speechService: "device", keys: ["openai"] })).reason).toBe(
      "Recordings are transcribed on this device",
    );
    expect(audioAvailability(setup({ speechService: "groq" })).reason).toBe("Needs a Groq key");
    expect(audioAvailability(setup({ speechService: "groq", keys: ["groq"] })).enabled).toBe(true);
    expect(
      audioAvailability(setup({ speechService: "openrouter", keys: ["openrouter"] })).enabled,
    ).toBe(true);
    expect(audioAvailability(setup({ speechService: "openai" })).reason).toBe(
      "Needs an OpenAI key",
    );
    expect(audioAvailability(setup({ speechService: "custom" })).reason).toMatch(/endpoint/);
    expect(
      audioAvailability(setup({ speechService: "custom", speechBaseUrl: "http://nas:8000/v1" }))
        .enabled,
    ).toBe(true);
  });
});

describe("buildAiMenu", () => {
  it("lists every entry in order, settings last below the divider", () => {
    const items = buildAiMenu(context()).filter((i) => i.section !== "device");
    expect(items.map((i) => i.id)).toEqual(["ask", "make-cards", "generate-image", "settings"]);
    expect(byId(items).ask).toMatchObject({ label: "Ask…", enabled: true });
    expect(items.filter((i) => i.footer).map((i) => i.id)).toEqual(["settings"]);
    expect(byId(items).settings.label).toBe("AI settings…");
    expect(byId(items)["generate-image"].enabled).toBe(false);
  });

  it("offers 'Set up AI…' and says what Ask needs when nothing is set up", () => {
    const items = byId(buildAiMenu(context({ setup: setup() })));
    expect(items.settings).toMatchObject({ label: "Set up AI…", enabled: true });
    expect(items.ask).toMatchObject({ enabled: false, reason: "Needs an Anthropic key" });
  });

  it("says when a page or notebook has nothing on it", () => {
    const items = byId(buildAiMenu(context({ notebookAskable: false })));
    expect(items.ask.reason).toBe("This notebook is empty");
    const single = byId(buildAiMenu(context({ multiPage: false, notebookAskable: false })));
    expect(single.ask.reason).toBe("This page is empty");
  });

  it("offers 'Transcribe this page' under Generate image, never the whole notebook", () => {
    expect(buildAiMenu(context()).map((i) => i.id)).not.toContain("transcribe-page");
    const items = buildAiMenu(context({ pageTranscribable: true })).filter(
      (i) => i.section !== "device",
    );
    expect(items.map((i) => i.id)).toEqual([
      "ask",
      "make-cards",
      "generate-image",
      "transcribe-page",
      "settings",
    ]);
    expect(byId(items)["transcribe-page"]).toMatchObject({
      label: "Transcribe this page",
      enabled: true,
    });
    expect(items.map((i) => i.id)).not.toContain("transcribe-notebook");
    const empty = byId(buildAiMenu(context({ pageTranscribable: false })));
    expect(empty["transcribe-page"]).toMatchObject({
      enabled: false,
      reason: "This page is empty",
    });
  });

  it("lets the page be typed by hand when its transcription service has no key", () => {
    const own = setup({ transcribeVendor: "google", keys: ["anthropic"] });
    const items = byId(buildAiMenu(context({ setup: own, pageTranscribable: true })));
    expect(items["transcribe-page"]).toMatchObject({
      enabled: true,
      detail: "No AI set up: type it yourself",
    });
    // Nothing set up at all: the same.
    const none = byId(buildAiMenu(context({ setup: setup(), pageTranscribable: true })));
    expect(none["transcribe-page"]).toMatchObject({ enabled: true, detail: expect.any(String) });
    // With a key, no line under it.
    const ready = byId(buildAiMenu(context({ pageTranscribable: true })));
    expect(ready["transcribe-page"].detail).toBeUndefined();
    // Ask still runs on the AI service.
    expect(items.ask.enabled).toBe(true);
    expect(transcriptionAvailability({ ...own, hasKey: (slot) => slot === "google" }).enabled).toBe(
      true,
    );
  });

  it("offers 'Transcribe recording…' last, after images, only where recording exists", () => {
    expect(buildAiMenu(context()).map((i) => i.id)).not.toContain("transcribe-recording");
    const withAudio = setup({ speechService: "openai", keys: ["openai"] });
    // On this device, the device section's entry transcribes.
    expect(
      buildAiMenu(context({ setup: setup({ keys: ["openai"] }), recordings: 2 })).map((i) => i.id),
    ).not.toContain("transcribe-recording");
    const ids = buildAiMenu(context({ setup: withAudio, recordings: 2 }))
      .filter((i) => i.section !== "device")
      .map((i) => i.id);
    expect(ids).toEqual([
      "ask",
      "make-cards",
      "generate-image",
      "transcribe-recording",
      "settings",
    ]);
    const entry = byId(buildAiMenu(context({ setup: withAudio, recordings: 2 })))[
      "transcribe-recording"
    ];
    expect(entry).toMatchObject({ label: "Transcribe recording…", enabled: true, reason: "" });
  });

  it("greys 'Transcribe recording…' out with the reason: no key, or nothing recorded", () => {
    const noKey = byId(
      buildAiMenu(context({ setup: setup({ speechService: "google" }), recordings: 1 })),
    )["transcribe-recording"];
    expect(noKey).toMatchObject({ enabled: false, reason: "Needs a Google key" });
    const none = byId(
      buildAiMenu(
        context({ setup: setup({ speechService: "openai", keys: ["openai"] }), recordings: 0 }),
      ),
    )["transcribe-recording"];
    expect(none.enabled).toBe(false);
    expect(none.reason).toMatch(/^No recordings in this note yet/);
  });

  it("offers 'Transcribe on this device…' with no key at all, in the device's section", () => {
    expect(buildAiMenu(context()).map((i) => i.id)).not.toContain("transcribe-device");
    const items = byId(buildAiMenu(context({ setup: setup(), recordings: 1 })));
    expect(items["transcribe-device"]).toMatchObject({ enabled: true, section: "device" });
    const none = byId(buildAiMenu(context({ recordings: 0 })))["transcribe-device"];
    expect(none.enabled).toBe(false);
    expect(none.reason).toMatch(/^No recordings/);
  });

  it("turns the entry into Stop while a transcription runs, even outside a note with recordings", () => {
    const items = byId(buildAiMenu(context({ transcribing: 33.6 })));
    expect(items["transcribe-device"]).toBeUndefined();
    expect(items["transcribe-device-cancel"]).toMatchObject({
      label: "Stop transcribing · 34 %",
      enabled: true,
    });
  });
});

describe("the handwriting section, on this device", () => {
  const device = (fields: Partial<DeviceReading> = {}): DeviceReading => ({
    learned: false,
    practiceFiles: 0,
    learning: null,
    checkingWords: false,
    calculating: true,
    ...fields,
  });
  const deviceIds = (ctx: AiMenuContext) =>
    buildAiMenu(ctx)
      .filter((i) => i.section === "device")
      .map((i) => i.id);

  it("comes first, and works without any key", () => {
    const items = buildAiMenu(context({ setup: setup(), device: device() }));
    expect(items[0]).toMatchObject({
      id: "check-words",
      enabled: true,
      on: false,
      section: "device",
    });
    expect(items[1]).toMatchObject({ id: "calc-notes", label: "Calculations", on: true });
    expect(items[2]).toMatchObject({
      id: "learn-window",
      label: "Learn your handwriting…",
      detail: "Copy a few lines to start",
    });
  });

  it("has one row for learning, which says where it stands and opens the window", () => {
    expect(deviceIds(context({ device: device({ practiceFiles: 1 }) }))).toEqual([
      "check-words",
      "calc-notes",
      "learn-window",
    ]);
    const detail = (fields: Partial<DeviceReading>) =>
      byId(buildAiMenu(context({ device: device(fields) })))["learn-window"];
    expect(detail({ practiceFiles: 2 }).detail).toBe("2 practice sheets");
    expect(detail({ practiceFiles: 1, learned: true }).detail).toBe(
      "Learned · learn again for more",
    );
    // A run going: the row still opens the window, where Stop is.
    expect(detail({ practiceFiles: 1, learning: 34.4 })).toMatchObject({
      label: "Learn your handwriting…",
      detail: "Learning · 34 %",
      enabled: true,
    });
  });

  it("offers corrections as a switch showing the setting, not reading the page", () => {
    const on = byId(buildAiMenu(context({ device: device({ checkingWords: true }) })));
    expect(on["check-words"]).toMatchObject({ label: "Corrections", enabled: true, on: true });
    const off = byId(buildAiMenu(context({ device: device() })));
    expect(off["check-words"].on).toBe(false);
    expect(off["read-page-device"]).toBeUndefined();
  });

  it("points to the setting when the reader is off", () => {
    expect(deviceIds(context())).toEqual(["device-settings"]);
  });

  it("leads with Read with: Off, Grape, and Mine once a model has been learned", () => {
    const reading = { value: "grape" as const, ownModel: false };
    const items = buildAiMenu(context({ device: device(), reading }));
    expect(items[0]).toMatchObject({ id: "reader", label: "Read with", value: "grape" });
    expect(items[0].choices?.map((c) => c.label)).toEqual(["Off", "Grape"]);
    const mine = byId(
      buildAiMenu(context({ device: device(), reading: { value: "mine", ownModel: true } })),
    );
    expect(mine.reader.choices?.map((c) => c.id)).toEqual(["off", "grape", "mine"]);
    expect(mine.reader.value).toBe("mine");
    // Switched off, the choice is all the section shows, so it can be switched on again here.
    const off = buildAiMenu(context({ reading: { value: "off", ownModel: false } }));
    expect(off.filter((i) => i.section === "device").map((i) => [i.id, i.value])).toEqual([
      ["reader", "off"],
    ]);
  });
});

describe("aiKeyFolded", () => {
  it("folds the key section only when neither text nor images can run", () => {
    expect(aiKeyFolded(setup())).toBe(true);
    expect(aiKeyFolded(setup({ keys: ["anthropic"] }))).toBe(false);
    // Images alone are enough to show it.
    expect(aiKeyFolded(setup({ imageVendor: "openai", keys: ["openai"] }))).toBe(false);
    // So is a key for transcribing recordings alone.
    expect(aiKeyFolded(setup({ speechService: "groq", keys: ["groq"] }))).toBe(false);
    expect(aiKeyFolded(setup({ speechService: "groq" }))).toBe(true);
  });
});

describe("scanned pages", () => {
  it("has no row in a notebook without PDF pages", () => {
    const ids = buildAiMenu(context()).map((i) => i.id);
    expect(ids).not.toContain("scan-pdf");
    expect(ids).not.toContain("scan-pdf-download");
  });

  it("is a switch like Corrections once the reader is here, last in the on-device section", () => {
    const items = buildAiMenu(context({ scan: { on: true, ready: true } }));
    const device = items.filter((i) => i.section === "device");
    expect(device[device.length - 1]).toMatchObject({
      id: "scan-pdf",
      label: "Scanned pages",
      on: true,
      enabled: true,
    });
    expect(byId(buildAiMenu(context({ scan: { on: false, ready: true } })))["scan-pdf"].on).toBe(
      false,
    );
  });

  it("is the download, marked with the download symbol, until the reader is here", () => {
    for (const on of [true, false]) {
      const items = byId(buildAiMenu(context({ scan: { on, ready: false } })));
      expect(items["scan-pdf"]).toBeUndefined();
      expect(items["scan-pdf-download"]).toMatchObject({
        mark: "download",
        enabled: true,
        section: "device",
      });
      expect(items["scan-pdf-download"].on).toBeUndefined();
    }
  });
});
