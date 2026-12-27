/**
 * `ai-client.ts` against a fake `requestUrl`: how "Ask AI" reads a reply
 * (refusals, cut-off answers, empty ones), and `sendVendorRequest`'s mapping
 * of every failure to one sentence. Transcription's use of the same path is
 * pinned in `transcription.test.ts`.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { RequestUrlParam, RequestUrlResponse } from "obsidian";
import type { AskToolCall } from "../../src/recognition/ask-tools";

vi.mock("obsidian", () => ({ requestUrl: vi.fn() }));

const obsidian = await import("obsidian");
const { askAi, askAiWithTools, sendVendorRequest, targetLabel, assertConfigured } =
  await import("../../src/recognition/ai-client");
const { ASK_MAX_TOOL_ROUNDS } = await import("../../src/recognition/ask-tools");
const { ConnectionError } = await import("../../src/recognition/http");
const { useLanguage } = await import("../../src/i18n/translate");

const requestUrl = vi.mocked(obsidian.requestUrl);
let sent: RequestUrlParam[] = [];
let answer: () => Promise<RequestUrlResponse>;

function response(status: number, body: unknown): RequestUrlResponse {
  const text = typeof body === "string" ? body : JSON.stringify(body);
  return {
    status,
    headers: {},
    arrayBuffer: new ArrayBuffer(0),
    text,
    get json(): unknown {
      return JSON.parse(text) as unknown;
    },
  } as RequestUrlResponse;
}

beforeEach(() => {
  sent = [];
  requestUrl.mockReset();
  requestUrl.mockImplementation(((param: RequestUrlParam) => {
    sent.push(param);
    return answer();
  }) as typeof obsidian.requestUrl);
});

const anthropic = { vendor: "anthropic" as const, model: "", apiKey: "sk-ant", baseUrl: "" };
const openai = { vendor: "openai" as const, model: "m", apiKey: "sk", baseUrl: "" };
const custom = {
  vendor: "custom" as const,
  model: "",
  apiKey: "",
  baseUrl: "https://box.example.ts.net/v1",
};
const question = [{ role: "user" as const, text: "What is this?" }];

describe("askAi", () => {
  it("sends the system prompt and the turns, and returns the cleaned answer", async () => {
    answer = () =>
      Promise.resolve(response(200, { content: [{ type: "text", text: "  It is a proof. " }] }));
    expect((await askAi(anthropic, "be brief", question)).text).toBe("It is a proof.");
    expect(sent).toHaveLength(1);
    const body = JSON.parse(sent[0].body as string) as Record<string, unknown>;
    expect(body.system).toBe("be brief");
    expect(body.model).toBe("claude-sonnet-5-5");
    expect(body.messages).toEqual([
      { role: "user", content: [{ type: "text", text: "What is this?" }] },
    ]);
    // Follow-ups resend the pages, so the conversation is cached.
    expect(body.cache_control).toEqual({ type: "ephemeral" });
  });

  it("reports a refusal in the vendor's words", async () => {
    answer = () => Promise.resolve(response(200, { content: [], stop_reason: "refusal" }));
    await expect(askAi(anthropic, "", question)).rejects.toThrow(
      "Anthropic (Claude): the model declined to answer.",
    );
  });

  it("keeps a cut-off answer, saying so, and refuses an empty cut-off one", async () => {
    answer = () =>
      Promise.resolve(
        response(200, { choices: [{ message: { content: "half" }, finish_reason: "length" }] }),
      );
    const cut = await askAi(openai, "", question);
    expect(cut.text).toBe("half\n\n*(The answer was cut off at 8192 tokens.)*");
    // Shown in the interface's language; sent back to the model in English.
    useLanguage("de", { "ai.client.answerCutOff": "*(Bei {max} Tokens abgeschnitten.)*" });
    try {
      const german = await askAi(openai, "", question);
      expect(german.text).toBe(cut.text);
      expect(german.shown).toBe("half\n\n*(Bei 8192 Tokens abgeschnitten.)*");
    } finally {
      useLanguage("en");
    }
    answer = () =>
      Promise.resolve(
        response(200, { choices: [{ message: { content: "" }, finish_reason: "length" }] }),
      );
    await expect(askAi(openai, "", question)).rejects.toThrow(/8192-token output limit/);
  });

  it("says so when there is no answer", async () => {
    answer = () => Promise.resolve(response(200, { choices: [] }));
    await expect(askAi(openai, "", question)).rejects.toThrow("OpenAI (GPT) returned no answer.");
  });
});

describe("askAiWithTools", () => {
  const thinking = { type: "thinking", thinking: "", signature: "sig-1" };
  const readPages = { type: "tool_use", id: "t1", name: "read_pages", input: { pages: [3] } };
  const page = { base64: "P3", mimeType: "image/png" as const };
  const bodies = (): Array<Record<string, unknown>> =>
    sent.map((s) => JSON.parse(s.body as string) as Record<string, unknown>);

  it("runs Claude's tool calls and sends the results back, history unchanged, until it answers", async () => {
    const replies = [
      { content: [thinking, readPages], stop_reason: "tool_use" },
      {
        content: [
          { type: "tool_use", id: "t2", name: "add_text_box", input: { page: 3, text: "Note" } },
        ],
        stop_reason: "tool_use",
      },
      { content: [{ type: "text", text: "Done: wrote it on page 3." }], stop_reason: "end_turn" },
    ];
    answer = () => Promise.resolve(response(200, replies.shift()));
    const statuses: string[] = [];
    const run = vi.fn((call: AskToolCall) =>
      Promise.resolve(
        call.tool === "read_pages"
          ? { text: "Page 3 of 9.", images: [page] }
          : { text: "Added.", done: "Added a text box on page 3", change: 7 },
      ),
    );
    const result = await askAiWithTools(anthropic, "sys", question, {
      totalPages: () => 9,
      run,
      onStatus: (s) => statuses.push(s),
    });
    expect(result).toEqual({
      text: "Done: wrote it on page 3.",
      actions: ["Added a text box on page 3"],
      notes: ["Added."],
      changes: [7],
      usage: expect.objectContaining({ vendor: "anthropic" }),
    });
    expect(statuses).toEqual(["Reading page 3…", "Writing on page 3…"]);
    const [first, second, third] = bodies();
    // Same system and tools on every round; cached; messages only ever appended.
    for (const body of [first, second, third]) {
      expect(body.system).toBe("sys");
      expect(body.tools).toEqual(bodies()[0].tools);
      expect(body.cache_control).toEqual({ type: "ephemeral" });
    }
    expect((first.messages as unknown[]).length).toBe(1);
    const m2 = second.messages as Array<{ role: string; content: unknown }>;
    expect(m2[0]).toEqual((first.messages as unknown[])[0]);
    // The reply goes back exactly as it came, its thinking included.
    expect(m2[1]).toEqual({ role: "assistant", content: [thinking, readPages] });
    expect(m2[2]).toEqual({
      role: "user",
      content: [
        {
          type: "tool_result",
          tool_use_id: "t1",
          content: [
            { type: "text", text: "Page 3 of 9." },
            { type: "image", source: { type: "base64", media_type: "image/png", data: "P3" } },
          ],
        },
      ],
    });
    expect((third.messages as unknown[]).slice(0, 3)).toEqual(m2);
  });

  it("answers a bad call with an error the model can fix, without running it", async () => {
    const replies = [
      {
        content: [{ type: "tool_use", id: "t1", name: "go_to_page", input: { page: 40 } }],
        stop_reason: "tool_use",
      },
      { content: [{ type: "text", text: "There is no page 40." }], stop_reason: "end_turn" },
    ];
    answer = () => Promise.resolve(response(200, replies.shift()));
    const run = vi.fn();
    await askAiWithTools(anthropic, "", question, {
      totalPages: () => 9,
      run,
      onStatus: () => undefined,
    });
    expect(run).not.toHaveBeenCalled();
    const results = (bodies()[1].messages as Array<{ content: unknown }>)[2].content;
    expect(results).toEqual([
      {
        type: "tool_result",
        tool_use_id: "t1",
        content: [{ type: "text", text: "There is no page 40: the notebook has 9 pages." }],
        is_error: true,
      },
    ]);
  });

  it("keeps what was done when a later round fails, with why it stopped", async () => {
    const add = {
      content: [
        { type: "tool_use", id: "t2", name: "add_text_box", input: { page: 3, text: "Note" } },
      ],
      stop_reason: "tool_use",
    };
    const ask = (run: () => Promise<{ text: string; done?: string; change?: number }>) =>
      askAiWithTools(anthropic, "", question, {
        totalPages: () => 9,
        run,
        onStatus: () => undefined,
      });
    const replies = () => {
      const all = [response(200, add), response(500, { error: { message: "overloaded" } })];
      answer = () => Promise.resolve(all.shift() as RequestUrlResponse);
    };
    replies();
    const result = await ask(() =>
      Promise.resolve({ text: "Added t1.", done: "Added a text box on page 3", change: 7 }),
    );
    expect(result).toMatchObject({
      actions: ["Added a text box on page 3"],
      notes: ["Added t1."],
      changes: [7],
    });
    expect(result.shown).toMatch(/^What is listed above was done\. .*overloaded/);
    // The model is told too, so going on does not do it again.
    expect(result.text).toContain("Added t1.");
    // Nothing done: it fails, and may be asked again whole.
    replies();
    await expect(ask(() => Promise.resolve({ text: "Page 3 of 9." }))).rejects.toThrow(
      "overloaded",
    );
  });

  it("makes Claude answer once the rounds run out", async () => {
    answer = () => {
      const last = sent.length > ASK_MAX_TOOL_ROUNDS;
      return Promise.resolve(
        response(
          200,
          last
            ? { content: [{ type: "text", text: "With what I found: …" }], stop_reason: "end_turn" }
            : {
                content: [
                  {
                    type: "tool_use",
                    id: `t${sent.length}`,
                    name: "go_to_page",
                    input: { page: 1 },
                  },
                ],
                stop_reason: "tool_use",
              },
        ),
      );
    };
    const result = await askAiWithTools(anthropic, "", question, {
      totalPages: () => 2,
      run: () => Promise.resolve({ text: "ok", done: "Went to page 1" }),
      onStatus: () => undefined,
    });
    expect(result.text).toBe("With what I found: …");
    const all = bodies();
    expect(all).toHaveLength(ASK_MAX_TOOL_ROUNDS + 1);
    expect(all[ASK_MAX_TOOL_ROUNDS - 1].tool_choice).toBeUndefined();
    expect(all[ASK_MAX_TOOL_ROUNDS].tool_choice).toEqual({ type: "none" });
  });
  it("runs the same loop for OpenAI and Gemini, in their own formats", async () => {
    const google = { vendor: "google" as const, model: "g", apiKey: "AIza", baseUrl: "" };
    const cases = [
      {
        config: openai,
        replies: [
          {
            choices: [
              {
                message: {
                  role: "assistant",
                  content: null,
                  tool_calls: [
                    {
                      id: "c1",
                      type: "function",
                      function: { name: "go_to_page", arguments: '{"page":2}' },
                    },
                  ],
                },
                finish_reason: "tool_calls",
              },
            ],
          },
          { choices: [{ message: { content: "Showing page 2." }, finish_reason: "stop" }] },
        ],
        list: "messages",
      },
      {
        config: google,
        replies: [
          {
            candidates: [
              {
                content: {
                  role: "model",
                  parts: [{ functionCall: { name: "go_to_page", args: { page: 2 } } }],
                },
              },
            ],
          },
          {
            candidates: [
              { content: { parts: [{ text: "Showing page 2." }] }, finishReason: "STOP" },
            ],
          },
        ],
        list: "contents",
      },
    ];
    for (const { config, replies, list } of cases) {
      sent = [];
      const queue = [...replies];
      answer = () => Promise.resolve(response(200, queue.shift()));
      const result = await askAiWithTools(config, "sys", question, {
        totalPages: () => 3,
        run: () => Promise.resolve({ text: "Showing page 2.", done: "Went to page 2" }),
        onStatus: () => undefined,
      });
      expect(result, config.vendor).toEqual({
        text: "Showing page 2.",
        actions: ["Went to page 2"],
        notes: ["Showing page 2."],
        changes: [null],
        usage: expect.objectContaining({ vendor: config.vendor }),
      });
      const [first, second] = bodies();
      expect(first.tools, config.vendor).toEqual(second.tools);
      const before = first[list] as unknown[];
      const after = second[list] as unknown[];
      // Append-only: the first request's history is the start of the second's.
      expect(after.slice(0, before.length), config.vendor).toEqual(before);
      expect(after.length, config.vendor).toBeGreaterThan(before.length);
    }
  });
});

describe("the fallback model (FineNotes#265)", () => {
  const withFallback = {
    ...anthropic,
    model: "claude-opus-5-5",
    fallbackModel: "claude-haiku-4-5",
  };
  const models = () => sent.map((s) => (JSON.parse(s.body as string) as { model: string }).model);
  const limited = () =>
    response(429, { error: { type: "rate_limit_error", message: "Number of requests exceeded" } });
  const text = (t: string) => response(200, { content: [{ type: "text", text: t }] });

  it("answers a rate-limited question from the fallback, once", async () => {
    const replies = [limited(), text("From the fallback.")];
    answer = () => Promise.resolve(replies.shift() as RequestUrlResponse);
    expect((await askAi(withFallback, "", question)).text).toBe("From the fallback.");
    expect(models()).toEqual(["claude-opus-5-5", "claude-haiku-4-5"]);
  });

  it("shows the fallback's own failure, and tries nothing after it", async () => {
    answer = () => Promise.resolve(limited());
    await expect(askAi(withFallback, "", question)).rejects.toThrow(/429/);
    expect(models()).toEqual(["claude-opus-5-5", "claude-haiku-4-5"]);
  });

  it("leaves a wrong key, and a setup without a fallback, to fail at once", async () => {
    answer = () => Promise.resolve(response(401, {}));
    await expect(askAi(withFallback, "", question)).rejects.toThrow(/key/);
    expect(sent).toHaveLength(1);
    sent = [];
    answer = () => Promise.resolve(limited());
    await expect(askAi({ ...withFallback, fallbackModel: "" }, "", question)).rejects.toThrow();
    expect(sent).toHaveLength(1);
  });

  it("moves a tool conversation to the fallback only before its first round", async () => {
    const readPages = { type: "tool_use", id: "t1", name: "read_pages", input: { pages: [1] } };
    const run = vi.fn(() => Promise.resolve({ text: "Page 1 of 2." }));
    const options = { totalPages: () => 2, run, onStatus: () => undefined };
    let replies = [limited(), response(200, { content: [readPages], stop_reason: "tool_use" })];
    replies.push(text("Answered."));
    answer = () => Promise.resolve(replies.shift() as RequestUrlResponse);
    const answered = await askAiWithTools(withFallback, "sys", question, options);
    expect(answered.text).toBe("Answered.");
    // The whole conversation stays with the model that began it.
    expect(models()).toEqual(["claude-opus-5-5", "claude-haiku-4-5", "claude-haiku-4-5"]);
    expect(answered.usage).toEqual(expect.objectContaining({ model: "claude-haiku-4-5" }));

    sent = [];
    replies = [response(200, { content: [readPages], stop_reason: "tool_use" }), limited()];
    await expect(askAiWithTools(withFallback, "sys", question, options)).rejects.toThrow(/429/);
    expect(models()).toEqual(["claude-opus-5-5", "claude-opus-5-5"]);
  });
});

describe("sendVendorRequest", () => {
  it("hands back the parsed JSON of a 2xx reply", async () => {
    const json = await sendVendorRequest(openai, () => Promise.resolve(response(201, { a: 1 })));
    expect(json).toEqual({ a: 1 });
  });

  it("turns a request that never arrived into 'could not reach', with the cause", async () => {
    const failure = sendVendorRequest(openai, () =>
      Promise.reject(new ConnectionError("getaddrinfo ENOTFOUND")),
    );
    await expect(failure).rejects.toThrow(
      "could not reach OpenAI (GPT) — check your network connection. (getaddrinfo ENOTFOUND)",
    );
    await expect(sendVendorRequest(custom, () => Promise.reject(new Error("")))).rejects.toThrow(
      "could not reach your configured endpoint (box.example.ts.net) — is the server running " +
        "and reachable from this device?",
    );
  });

  it("blames the key for a named vendor's 401 and 403, and only then", async () => {
    for (const status of [401, 403]) {
      const failure = sendVendorRequest(openai, () =>
        Promise.resolve(response(status, { error: { message: "Incorrect API key provided." } })),
      );
      await expect(failure).rejects.toThrow(/^OpenAI \(GPT\) .*API key.*settings/);
    }
    const other = sendVendorRequest(openai, () =>
      Promise.resolve(response(429, { error: { message: "Rate limit reached." } })),
    );
    await expect(other).rejects.toThrow(
      "OpenAI (GPT) request failed (HTTP 429): Rate limit reached.",
    );
  });

  it("points a self-hosted 401 or 403 at the server's access rules", async () => {
    const failure = sendVendorRequest(custom, () => Promise.resolve(response(403, "")));
    await expect(failure).rejects.toThrow(
      /^your configured endpoint \(box\.example\.ts\.net\) denied the request \(HTTP 403\)\./,
    );
    await expect(failure).rejects.toThrow(/tunnel or proxy/);
    await expect(failure).rejects.toThrow(/OLLAMA_HOST=0\.0\.0\.0/);
    await expect(failure).rejects.toThrow(/network exposure/);
    await expect(failure).rejects.toThrow(/SELF_HOSTING\.md/);
  });

  it("reads an error body that is JSON, and survives one that is not", async () => {
    await expect(
      sendVendorRequest(openai, () => Promise.resolve(response(500, "Internal Server Error"))),
    ).rejects.toThrow(/^OpenAI \(GPT\) request failed \(HTTP 500\)\.$/);
    await expect(
      sendVendorRequest(openai, () => Promise.resolve(response(400, { error: { message: 7 } }))),
    ).rejects.toThrow(/^OpenAI \(GPT\) request failed \(HTTP 400\)\.$/);
  });
});

describe("labels and configuration", () => {
  it("names the vendor, or the custom endpoint's host", () => {
    expect(targetLabel(openai)).toBe("OpenAI (GPT)");
    expect(targetLabel(custom)).toBe("your configured endpoint (box.example.ts.net)");
  });

  it("refuses a missing key or URL in the settings' words", () => {
    expect(() => assertConfigured({ ...openai, apiKey: " " })).toThrow(
      "no API key set for OpenAI (GPT) — add one in FineNotes settings.",
    );
    expect(() => assertConfigured({ ...custom, baseUrl: "" })).toThrow(/no endpoint URL set/);
    expect(() => assertConfigured(custom)).not.toThrow();
  });
});

describe("an answer as it is written", () => {
  const streaming = obsidian.requestUrl as unknown as { streams?: boolean };
  afterEach(() => delete streaming.streams);
  const options = (onText: (text: string) => void) => ({
    totalPages: () => 1,
    run: () => Promise.resolve({ text: "" }),
    onStatus: () => undefined,
    onText,
  });
  /** Hands over `events` in turn, as a host that streams does. */
  const stream = (events: unknown[]) => () => {
    const param = sent[sent.length - 1] as RequestUrlParam & { onChunk?: (b: Uint8Array) => void };
    for (const event of events) {
      param.onChunk?.(new TextEncoder().encode(`data: ${JSON.stringify(event)}\n\n`));
    }
    return Promise.resolve(response(200, "data"));
  };
  const words = [
    { choices: [{ delta: { content: "One" } }] },
    { choices: [{ delta: { content: " two" }, finish_reason: "stop" }] },
  ];

  it("comes in word by word where the host can, whole where it cannot", async () => {
    streaming.streams = true;
    answer = stream(words);
    const seen: string[] = [];
    const out = await askAiWithTools(
      openai,
      "s",
      question,
      options((t) => seen.push(t)),
    );
    expect([out.text, seen]).toEqual(["One two", ["One", "One two"]]);
    expect(JSON.parse(sent[0].body as string)).toMatchObject({ stream: true });
    delete streaming.streams;
    answer = () => Promise.resolve(response(200, { choices: [{ message: { content: "All" } }] }));
    expect(
      (
        await askAiWithTools(
          openai,
          "s",
          question,
          options(() => undefined),
        )
      ).text,
    ).toBe("All");
    expect(JSON.parse(sent[1].body as string)).not.toHaveProperty("stream");
  });

  it("asks again whole when the service has no streams, and says when it broke off", async () => {
    streaming.streams = true;
    answer = () =>
      Promise.resolve(
        sent.length === 1
          ? response(400, { error: { message: "stream not supported" } })
          : response(200, { choices: [{ message: { content: "All" } }] }),
      );
    expect(
      (
        await askAiWithTools(
          openai,
          "s",
          question,
          options(() => undefined),
        )
      ).text,
    ).toBe("All");
    expect(sent).toHaveLength(2);
    answer = stream(words.slice(0, 1));
    await expect(
      askAiWithTools(
        openai,
        "s",
        question,
        options(() => undefined),
      ),
    ).rejects.toThrow("broke off");
  });

  it("runs only the tools it was given", async () => {
    const replies = [
      {
        choices: [
          {
            message: {
              content: null,
              tool_calls: [
                { id: "a", type: "function", function: { name: "undo_changes", arguments: "{}" } },
              ],
            },
          },
        ],
      },
      { choices: [{ message: { content: "Ok" } }] },
    ];
    answer = () => Promise.resolve(response(200, replies.shift()));
    const run = vi.fn();
    await askAiWithTools(openai, "s", question, { ...options(() => undefined), run, tools: [] });
    expect(run).not.toHaveBeenCalled();
    expect(sent[1].body).toContain("There is no tool called undo_changes");
  });
});
