/** "Suggest name" on a card says what it sends, and where, before the tap (import-suggest.ts). */
import type { App } from "obsidian";
import { expect, it, vi } from "vitest";

vi.mock("obsidian", async () => ({
  ...(await import("./fake-obsidian")),
  setIcon: () => undefined,
}));

const { ImportSuggest } = await import("../../src/view/import-suggest");
const { memoryVault } = await import("./memory-vault");

/** Just enough of an element to read what was put in it. */
function element(words: string[]): HTMLElement {
  const make = (options?: { text?: string }) => {
    if (options?.text) words.push(options.text);
    return element(words);
  };
  return {
    createDiv: make,
    createSpan: make,
    createEl: (_tag: string, options?: { text?: string }) => make(options),
    addEventListener: () => undefined,
    toggleClass: () => undefined,
    empty: () => undefined,
    isConnected: true,
  } as unknown as HTMLElement;
}

function setUp(files: string[]) {
  const app = Object.assign(memoryVault(files).app, {
    loadLocalStorage: () => null,
    saveLocalStorage: () => undefined,
  }) as unknown as App;
  const agree = vi.fn((_action: string, _what: string) => Promise.resolve(null));
  const ai = { offered: () => true, target: () => "OpenAI", agree };
  const suggest = new ImportSuggest(app, ai, () => null as never, vi.fn());
  suggest.came(files);
  const words: string[] = [];
  suggest.line(element(words), files[0]);
  return { suggest, agree, words };
}

it("says on the card that first pages and folder names go to the service", async () => {
  const { suggest, agree, words } = setUp(["Scan.notebook.md"]);
  expect(words).toEqual([
    "Suggest name",
    "Sends its first pages' text and your folder names to OpenAI",
  ]);
  await suggest.ask("Scan.notebook.md");
  expect(agree.mock.calls[0][1]).toMatch(/first pages and the names of your folders/);
});

it("leaves it to Put in order for several at once", () => {
  const { words } = setUp(["A.notebook.md", "B.notebook.md"]);
  expect(words).toEqual(["Suggest 2 names"]);
});
