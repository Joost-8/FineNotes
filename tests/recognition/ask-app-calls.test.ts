import { describe, expect, it } from "vitest";
import { english } from "../../src/i18n/translate";
import { appCallStatus, folderOf, parseAppCall } from "../../src/recognition/ask-app-calls";
import {
  ASK_SETTINGS,
  askSetting,
  askSettingsPrompt,
  settingValue,
} from "../../src/recognition/ask-app-settings";
import { AskDeeds } from "../../src/recognition/ask-deeds";
import { HOME_TOOLS, homeScope, homeSystemPrompt } from "../../src/recognition/ask-home";
import { parseToolCall, readsOnly, toolStatus } from "../../src/recognition/ask-tools";
import { DEFAULT_SETTINGS } from "../../src/settings-data";

describe("app calls", () => {
  it("checks a new notebook", () => {
    expect(
      parseAppCall("create_notebook", { title: " Week 5 ", folder: "/Maths//A/", cover: "none" }),
    ).toEqual({
      tool: "create_notebook",
      title: "Week 5",
      folder: "Maths/A",
      cover: "none",
      pages: [],
    });
    for (const args of [
      {},
      { title: "x".repeat(200) },
      { title: "A", folder: "../up" },
      { title: "A", cover: "gold" },
      { title: "A", cover_color: "gold" },
      { title: "A", pages: "two" },
    ]) {
      expect(parseAppCall("create_notebook", args)).toHaveProperty("error");
    }
  });

  it("keeps folders inside the vault", () => {
    expect(folderOf(undefined)).toBe("");
    expect(folderOf("a\\b")).toBe("a/b");
    for (const path of ["../a", ".obsidian", "a/.b", "C:/x", 3]) expect(folderOf(path)).toBeNull();
  });

  it("changes only the settings on the list, to a value they take", () => {
    expect(parseAppCall("change_setting", { setting: "pageappearance", value: "Dark" })).toEqual({
      tool: "change_setting",
      setting: "pageAppearance",
      value: "dark",
    });
    expect(parseAppCall("change_setting", { setting: "calcNotes", value: true })).toMatchObject({
      value: "on",
    });
    expect(parseAppCall("change_setting", { setting: "llmApiKey", value: "x" })).toHaveProperty(
      "error",
    );
    expect(parseAppCall("change_setting", { setting: "calcNotes", value: "blue" })).toHaveProperty(
      "error",
    );
    expect(parseAppCall("other", {})).toBeNull();
  });

  it("never lists a key, a folder, the AI's own reach or anything that is not a setting", () => {
    for (const { id } of ASK_SETTINGS) {
      expect(id).not.toMatch(
        /key|url|folder$|askvault|sync|llm|vendor/i.test(id) && id !== "notebookOwnFolder"
          ? /./
          : /^$/,
      );
      const [key, part] = id.split(".");
      const value = (DEFAULT_SETTINGS as unknown as Record<string, unknown>)[key];
      if (!part) expect([id, value === undefined ? "missing" : "there"]).toEqual([id, "there"]);
    }
    expect(askSetting(" CALCNOTES ")?.id).toBe("calcNotes");
    expect(settingValue({ id: "x", title: "common.close" }, "false")).toBe("off");
    expect(askSettingsPrompt(english)).toContain("pageAppearance (");
  });

  it("is one of Ask AI's tools, and says what it does", () => {
    const call = parseToolCall("list_papers", {}, 3);
    if ("error" in call) throw new Error(call.error);
    expect(readsOnly(call)).toBe(true);
    expect(toolStatus(call)).toBe("Looking at your papers…");
    expect(appCallStatus({ tool: "list_library", folder: "" })).toBe(
      "Looking through your notebooks…",
    );
    expect(appCallStatus({ tool: "create_notebook", title: "A", pages: [] })).toContain("A");
    expect(appCallStatus({ tool: "change_setting", setting: "calcNotes", value: "on" })).toContain(
      "setting",
    );
  });
});

describe("deeds", () => {
  it("takes back and does again, one at a time, and says why it cannot", async () => {
    const log: string[] = [];
    let wrong: string | null = null;
    const deeds = new AskDeeds();
    const step = (name: string) => () => {
      log.push(name);
      return Promise.resolve(wrong);
    };
    const id = deeds.record(4, step("undo"), step("redo"));
    expect(id).toBe(-1);
    expect([
      deeds.state(id),
      deeds.state(-2),
      deeds.latestAnswer(9),
      deeds.latestAnswer(4),
    ]).toEqual(["applied", null, 4, 0]);
    await Promise.all([deeds.toggle(id), deeds.toggle(id)]);
    expect([log, deeds.state(id), deeds.latestAnswer(9)]).toEqual([["undo"], "undone", 0]);
    wrong = "taken";
    expect(await deeds.toggle(id)).toBe("taken");
    expect(deeds.state(id)).toBe("undone");
    wrong = null;
    await deeds.toggle(id);
    expect(deeds.state(id)).toBe("applied");
  });
});

describe("Home", () => {
  it("has only the tools that need no notebook, and says what it may read", () => {
    const names = HOME_TOOLS.map((tool) => tool.name);
    expect(names).toHaveLength(11);
    expect(names).not.toContain("point_out");
    expect(homeScope("folder")).toBe("vault");
    expect(homeScope("off")).toBe("off");
    expect(homeSystemPrompt("off")).toContain("has not let you read");
    expect(homeSystemPrompt("vault")).toContain("search_vault");
  });
});
