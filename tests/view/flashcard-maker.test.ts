/** Make with AI (flashcard-maker.ts): a run stays with the service that was agreed to. */
import { describe, expect, it, vi } from "vitest";
import type * as AiClient from "../../src/recognition/ai-client";

vi.mock("obsidian", () => import("./fake-obsidian"));
const askOnce = vi.fn();
vi.mock("../../src/recognition/ai-client", async (original) => ({
  ...(await original<typeof AiClient>()),
  askOnce,
}));

const { FlashcardMaker } = await import("../../src/view/flashcard-maker");
const { CARD_PAGES_AT_ONCE } = await import("../../src/recognition/flashcard-prompt");

describe("Make with AI", () => {
  it("keeps to the service agreed to when the settings change halfway", async () => {
    let vendor = "agreed";
    askOnce.mockImplementation(() => {
      vendor = "never-agreed";
      return Promise.resolve({ text: "[]", cutOff: false });
    });
    const agreed: string[] = [];
    const maker = new FlashcardMaker({
      load: () => Promise.resolve(),
      setOfNote: () => null,
      plugin: {
        textAiConfig: () => ({ vendor, baseUrl: "" }),
        confirmAiSend: (config: { vendor: string }) => {
          agreed.push(config.vendor);
          return Promise.resolve(true);
        },
      },
    } as never);
    const pages = Array.from({ length: CARD_PAGES_AT_ONCE * 2 }, (_, i) => `p${i + 1}`);
    maker.choice = { ...maker.choice, kind: "some", from: 1, to: pages.length };
    await maker.start({
      path: () => "A.notebook.md",
      pageIds: () => pages,
      current: () => 0,
      pictures: (at: number[]) =>
        Promise.resolve({ images: at.map(() => ({})), pageNumbers: at.map((i) => i + 1) }),
    } as never);
    expect(askOnce.mock.calls.map(([config]) => (config as { vendor: string }).vendor)).toEqual([
      "agreed",
      "agreed",
    ]);
    expect(agreed).toEqual(["agreed"]);
  });
});
