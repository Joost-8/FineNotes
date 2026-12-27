/**
 * Ask AI on Home (home-ask.ts, home-ask-consent.ts, ask-library-tools.ts):
 * nothing is read or sent before its own yes, a chat about a folder stays in
 * it, and what was done stays in the chat when the answer fails.
 */
import type { App, RequestUrlParam } from "obsidian";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AskSession } from "../../src/recognition/ask-session";
import type { AskAiHost } from "../../src/view/ask-ai-modal";
import { DEFAULT_SETTINGS } from "../../src/settings-data";

const hooks = vi.hoisted(() => ({
  asked: [] as { title: string; message: string }[],
  yes: true,
  sent: [] as string[],
  replies: [] as { status: number; json: unknown }[],
}));

vi.mock("obsidian", async () => ({
  ...(await import("./fake-obsidian")),
  requestUrl: (request: RequestUrlParam) => {
    hooks.sent.push(String(request.body));
    const { status, json } = hooks.replies.shift() ?? { status: 500, json: {} };
    return Promise.resolve({ status, json, text: JSON.stringify(json), headers: {} });
  },
}));
vi.mock("../../src/ui/confirm-modal", () => ({
  ConfirmModal: {
    confirm: (_app: unknown, question: { title: string; message: string }) => {
      hooks.asked.push(question);
      return Promise.resolve(hooks.yes);
    },
  },
}));

const { HomeAsk } = await import("../../src/view/home-ask");
const { memoryVault } = await import("./memory-vault");

const says = (content: string) => ({
  status: 200,
  json: { choices: [{ message: { role: "assistant", content }, finish_reason: "stop" }] },
});
const calls = (name: string, args: object) => ({
  status: 200,
  json: {
    choices: [
      {
        message: {
          role: "assistant",
          content: null,
          tool_calls: [
            { id: "c1", type: "function", function: { name, arguments: JSON.stringify(args) } },
          ],
        },
        finish_reason: "tool_calls",
      },
    ],
  },
});
const broken = { status: 500, json: { error: { message: "overloaded" } } };

function setUp(over: Partial<typeof DEFAULT_SETTINGS> = {}) {
  hooks.asked = [];
  hooks.sent = [];
  hooks.replies = [];
  hooks.yes = true;
  const vault = memoryVault(["Physics/Waves.md", "Private/Diary.md"]);
  vault.write("Physics/Waves.md", "frequency of waves");
  vault.write("Private/Diary.md", "frequency of tears");
  const app = vault.app as unknown as App;
  const settings = { ...DEFAULT_SETTINGS, llmVendor: "openai" as const, ...over };
  const general = vi.fn((..._what: unknown[]) => Promise.resolve(hooks.yes));
  const featureHost = {
    settingOn: () => settings.calcNotes,
    setSetting: (_id: string, value: boolean) => {
      settings.calcNotes = value;
      return Promise.resolve();
    },
  };
  const plugin = {
    app,
    settings,
    saveSettings: vi.fn(() => Promise.resolve()),
    textAiConfig: () => ({
      vendor: settings.llmVendor,
      model: "m",
      apiKey: "k",
      baseUrl: "https://box.example/v1",
    }),
    confirmAiSend: general,
    isInkFile: () => false,
    featureHost: () => featureHost,
  };
  const home = new HomeAsk(app, plugin as never);
  const inside = home as unknown as { host: () => AskAiHost; session: AskSession };
  inside.session.save = false;
  return { ...vault, home, settings, plugin, general, session: inside.session, host: inside.host };
}

describe("Home's own question", () => {
  it("is asked once before anything is sent, whatever was agreed to before", async () => {
    const s = setUp({ cloudConsentGiven: true });
    hooks.replies = [calls("search_vault", { query: "frequency" }), says("Two."), says("Yes.")];
    await s.session.send("Where is frequency?");
    expect(hooks.asked).toHaveLength(1);
    expect(hooks.asked[0].message).toContain(
      "Ask AI on Home reads all your notebooks and notes in this vault and sends what it needs to OpenAI",
    );
    expect(s.settings.homeCloudConsentGiven).toBe(true);
    expect(s.plugin.saveSettings).toHaveBeenCalled();
    expect(hooks.sent[1]).toContain("Private/Diary.md");
    await s.session.send("Sure?");
    expect(hooks.asked).toHaveLength(1);
  });

  it("reads and sends nothing on a no, and asks again next time", async () => {
    const s = setUp({ cloudConsentGiven: true });
    const read = vi.spyOn(s.app.vault, "cachedRead");
    hooks.yes = false;
    await s.session.send("Where is frequency?");
    await s.session.send("Where is frequency?");
    expect(hooks.asked).toHaveLength(2);
    expect(hooks.sent).toEqual([]);
    expect(read).not.toHaveBeenCalled();
    expect(s.settings.homeCloudConsentGiven).toBe(false);
  });

  it("is a question of its own for a server of the user's own", async () => {
    const s = setUp({ homeCloudConsentGiven: true, llmVendor: "custom" });
    hooks.replies = [says("Hi.")];
    await s.session.send("Hello");
    expect(hooks.asked).toHaveLength(1);
    expect(s.settings.homeCustomConsentGiven).toBe(true);
  });

  it("is not asked when the setting is the whole vault, or off", async () => {
    for (const askVaultScope of ["vault", "off"] as const) {
      const s = setUp({ askVaultScope });
      hooks.replies = [calls("search_vault", { query: "frequency" }), says("Done.")];
      await s.session.send("Where is frequency?");
      expect(hooks.asked).toEqual([]);
      expect(s.general).toHaveBeenCalledTimes(1);
      expect(hooks.sent[1].includes("Private/Diary.md")).toBe(askVaultScope === "vault");
    }
  });
});

describe("What's in here?", () => {
  it("reads its folder only, without the yes to everything, and says what goes where", async () => {
    const s = setUp();
    hooks.replies = [
      calls("search_vault", { query: "frequency" }),
      calls("read_note", { path: "Private/Diary.md" }),
      calls("list_library", { folder: "Private" }),
      says("Waves."),
    ];
    const load = vi.fn(() => Promise.resolve("OVERVIEW"));
    expect(s.home.about("Physics", "What's in “Physics”?", load)).toBe(true);
    await vi.waitFor(() => expect(s.session.busy).toBe(false));
    expect(hooks.asked).toEqual([]);
    expect(s.general.mock.calls[0].slice(1).join(" ")).toMatch(/folder “Physics”.*first words/);
    expect(s.host.call(s.home).subject?.line(false)).toBe(
      "Reads only what is in “Physics”, as text. Goes to OpenAI (GPT).",
    );
    expect(hooks.sent).toHaveLength(4);
    expect(hooks.sent[0]).toContain("OVERVIEW");
    expect(hooks.sent[1]).toContain("Physics/Waves.md");
    expect(hooks.sent.join()).not.toContain("tears");
    expect(hooks.sent[3]).toContain("You may read only the folder Physics/");

    // A new chat is about everything again, and asks for that.
    s.session.newChat(0);
    hooks.replies = [says("Hi.")];
    await s.session.send("Hello");
    expect(hooks.asked).toHaveLength(1);
  });

  it("reads nothing on a no", async () => {
    const s = setUp();
    hooks.yes = false;
    const load = vi.fn(() => Promise.resolve("OVERVIEW"));
    s.home.about("Physics", "What's in “Physics”?", load);
    await vi.waitFor(() => expect(s.session.busy).toBe(false));
    expect(load).not.toHaveBeenCalled();
    expect(hooks.sent).toEqual([]);
    expect(s.host.call(s.home).subject?.line(false)).toContain("Reads your notebooks");
  });
});

describe("an answer that fails after something was done", () => {
  let s: ReturnType<typeof setUp>;
  beforeEach(() => (s = setUp({ askVaultScope: "vault", llmVendor: "custom", calcNotes: false })));

  it("keeps the change with its undo, and does not ask again without tools", async () => {
    hooks.replies = [
      calls("change_setting", { setting: "calcNotes", value: "on" }),
      broken,
      says("I can do nothing."),
    ];
    const sending = s.session.send("Switch calculation notes on");
    await vi.waitFor(() => expect(s.session.outstanding?.permit).toBeDefined());
    s.session.allow(true);
    await sending;
    expect(hooks.sent).toHaveLength(2);
    expect(s.settings.calcNotes).toBe(true);
    // An answer, not a failed question: there is no Try again that would do it twice.
    expect(s.session.outstanding).toBeNull();
    const turn = s.session.turns[1];
    expect(turn.actions).toHaveLength(1);
    expect(turn.shown).toContain("overloaded");
    const id = turn.changes?.[0] ?? 0;
    const { changes } = s.host.call(s.home);
    expect(changes?.state(id)).toBe("applied");
    changes?.toggle(id);
    await vi.waitFor(() => expect(changes?.state(id)).toBe("undone"));
    expect(s.settings.calcNotes).toBe(false);
  });

  it("still answers without tools where nothing was done", async () => {
    hooks.replies = [broken, says("Plain answer.")];
    await s.session.send("Hello");
    expect(s.session.turns[1].text).toBe("Plain answer.");
  });
});
