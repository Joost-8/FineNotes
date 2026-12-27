/** `create_note` with `replace` (ask-library-tools.ts): only a note nobody changed since is rewritten. */
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("obsidian", () => import("./fake-obsidian"));

const { resetFakes } = await import("./fake-obsidian");
const { AskLibraryTools } = await import("../../src/view/ask-library-tools");
const { memoryVault } = await import("./memory-vault");

function setUp() {
  const vault = memoryVault([]);
  const tools = new AskLibraryTools({
    app: vault.app,
    plugin: { settings: {}, isInkFile: () => false },
    notebook: () => "",
    scope: () => "vault",
    permit: () => Promise.resolve(true),
  } as never);
  const write = (text: string, replace: boolean) =>
    tools.run({ tool: "create_note", title: "Summary", text, replace } as never, 1);
  return { ...vault, write };
}

beforeEach(resetFakes);

describe("a note Ask AI wrote", () => {
  it("is corrected, more than once, while nobody changed it", async () => {
    const { write, text } = setUp();
    await write("One", false);
    expect((await write("Two", true)).isError).toBeFalsy();
    expect((await write("Three", true)).isError).toBeFalsy();
    expect(text("Summary.md")).toContain("Three");
  });

  it("is left alone once the user wrote in it", async () => {
    const { write, text, app } = setUp();
    await write("One", false);
    const mine = `${text("Summary.md")}\nMy own paragraph.\n`;
    await app.vault.modify(app.vault.getFileByPath("Summary.md")!, mine);
    const answer = await write("Two", true);
    expect(answer.isError).toBe(true);
    expect(text("Summary.md")).toBe(mine);
  });
});
