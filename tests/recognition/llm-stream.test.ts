import { describe, expect, it } from "vitest";
import {
  type LlmVendor,
  extractLlmText,
  isTruncatedLlmResponse,
} from "../../src/recognition/llm-request";
import { LlmStream, streamRefused, streamedRequest } from "../../src/recognition/llm-stream";

const bytes = (text: string): Uint8Array => new TextEncoder().encode(text);

function run(vendor: LlmVendor, events: unknown[], step = Infinity) {
  const stream = new LlmStream(vendor);
  const seen: string[] = [];
  const all = bytes(
    events
      .map((e) => `event: x\r\ndata: ${typeof e === "string" ? e : JSON.stringify(e)}\r\n\r\n`)
      .join(""),
  );
  for (let i = 0; i < all.length; i += step) {
    if (stream.feed(all.slice(i, Math.min(all.length, i + step)))) seen.push(stream.text());
  }
  return { seen, end: stream.finish() };
}
const bodyOf = (end: ReturnType<LlmStream["finish"]>): unknown =>
  typeof end === "string" ? end : end.body;

describe("LlmStream", () => {
  const anthropic = [
    {
      type: "message_start",
      message: { role: "assistant", content: [], usage: { input_tokens: 9, output_tokens: 1 } },
    },
    {
      type: "content_block_start",
      index: 0,
      content_block: { type: "thinking", thinking: "", signature: "" },
    },
    { type: "content_block_delta", index: 0, delta: { type: "thinking_delta", thinking: "Hm" } },
    { type: "content_block_delta", index: 0, delta: { type: "signature_delta", signature: "sig" } },
    { type: "content_block_start", index: 1, content_block: { type: "text", text: "" } },
    { type: "content_block_delta", index: 1, delta: { type: "text_delta", text: "Één " } },
    { type: "content_block_delta", index: 1, delta: { type: "text_delta", text: "antwoord" } },
    {
      type: "content_block_start",
      index: 2,
      content_block: { type: "tool_use", id: "t1", name: "read_pages", input: {} },
    },
    {
      type: "content_block_delta",
      index: 2,
      delta: { type: "input_json_delta", partial_json: '{"pages"' },
    },
    {
      type: "content_block_delta",
      index: 2,
      delta: { type: "input_json_delta", partial_json: ":[2]}" },
    },
    { type: "content_block_stop", index: 2 },
    { type: "message_delta", delta: { stop_reason: "tool_use" }, usage: { output_tokens: 30 } },
    { type: "message_stop" },
  ];
  const whole = {
    role: "assistant",
    content: [
      { type: "thinking", thinking: "Hm", signature: "sig" },
      { type: "text", text: "Één antwoord" },
      { type: "tool_use", id: "t1", name: "read_pages", input: { pages: [2] } },
    ],
    usage: { input_tokens: 9, output_tokens: 30 },
    stop_reason: "tool_use",
  };

  it("puts Anthropic's pieces together as the reply sent at once, however the bytes are cut", () => {
    for (const step of [Infinity, 1, 7]) {
      const { seen, end } = run("anthropic", structuredClone(anthropic), step);
      expect(bodyOf(end)).toEqual(whole);
      if (step === 1) expect(seen).toContain("Één ");
    }
  });

  it("puts OpenAI's pieces together, with calls, tokens and reasoning", () => {
    const { seen, end } = run("openai", [
      { id: "r", choices: [{ delta: { role: "assistant", content: "Ja" } }] },
      {
        choices: [
          { delta: { content: ", dat", reasoning_details: [{ type: "a", index: 0, text: "x" }] } },
        ],
      },
      { choices: [{ delta: { reasoning_details: [{ type: "a", index: 0, text: "y" }] } }] },
      {
        choices: [
          {
            delta: {
              tool_calls: [
                { index: 0, id: "c1", type: "function", function: { name: "f", arguments: "" } },
              ],
            },
          },
        ],
      },
      {
        choices: [
          { delta: { tool_calls: [{ index: 0, function: { name: "f", arguments: '{"a"' } }] } },
        ],
      },
      { choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: ":1}" } }] } }] },
      {
        choices: [
          {
            delta: {
              tool_calls: [
                { index: 1, id: "c2", type: "function", function: { name: "g", arguments: "{}" } },
              ],
            },
          },
        ],
      },
      { choices: [{ delta: {}, finish_reason: "tool_calls" }] },
      { choices: [], usage: { prompt_tokens: 3 } },
      "[DONE]",
    ]);
    expect(seen).toContain("Ja, dat");
    expect(bodyOf(end)).toEqual({
      id: "r",
      usage: { prompt_tokens: 3 },
      choices: [
        {
          finish_reason: "tool_calls",
          message: {
            role: "assistant",
            content: "Ja, dat",
            reasoning_details: [{ type: "a", index: 0, text: "xy" }],
            tool_calls: [
              { id: "c1", type: "function", function: { name: "f", arguments: '{"a":1}' } },
              { id: "c2", type: "function", function: { name: "g", arguments: "{}" } },
            ],
          },
        },
      ],
    });
  });

  it("puts Google's parts together and keeps signed ones apart", () => {
    const part = (parts: unknown[], more = {}) => ({
      candidates: [{ content: { role: "model", parts }, ...more }],
    });
    const { end } = run("google", [
      part([{ text: "Een" }]),
      part([{ text: " twee" }]),
      part([{ functionCall: { name: "f", args: {} }, thoughtSignature: "s" }], {
        finishReason: "STOP",
      }),
    ]);
    expect(bodyOf(end)).toEqual(
      part(
        [{ text: "Een twee" }, { functionCall: { name: "f", args: {} }, thoughtSignature: "s" }],
        { finishReason: "STOP" },
      ),
    );
  });

  it("says when an answer broke off, was cut off, or was no stream", () => {
    expect(run("anthropic", anthropic.slice(0, 6)).end).toBe("broken");
    const none = new LlmStream("openai");
    none.feed(bytes('{"choices":[]}'));
    expect(none.finish()).toBe("none");
    const cut = run("openai", [
      { choices: [{ delta: { content: "A" }, finish_reason: "length" }] },
    ]).end;
    expect(isTruncatedLlmResponse("openai", bodyOf(cut))).toBe(true);
    // A server of the user's own that never says it is done.
    const own = run("custom", [{ choices: [{ delta: { content: "A" } }] }]).end;
    expect(extractLlmText("custom", bodyOf(own))).toBe("A");
  });

  it("gives an error in the middle the status it would have had", () => {
    const at = (error: unknown) => {
      const { end } = run("anthropic", [anthropic[0], { type: "error", error }]);
      return typeof end === "string" ? end : end.status;
    };
    expect(at({ type: "overloaded_error" })).toBe(529);
    expect(at({ type: "rate_limit_error" })).toBe(429);
    expect(at({ type: "invalid_request_error" })).toBe(400);
    expect(at({ code: 503 })).toBe(503);
    expect(at("gone")).toBe(500);
  });
});

describe("a streamed request", () => {
  it("asks each service its own way", () => {
    expect(streamedRequest("anthropic", "u", { a: 1 }).body).toEqual({ a: 1, stream: true });
    expect(streamedRequest("openai", "u", {}).body).toEqual({
      stream: true,
      stream_options: { include_usage: true },
    });
    expect(streamedRequest("google", "https://g/m:generateContent", {}).url).toBe(
      "https://g/m:streamGenerateContent?alt=sse",
    );
  });

  it("is asked again without the stream only where that can help", () => {
    expect(streamRefused("openai", 400, { error: { message: "stream is not supported" } })).toBe(
      true,
    );
    expect(streamRefused("openai", 400, { error: { message: "bad model" } })).toBe(false);
    expect(streamRefused("custom", 422, undefined)).toBe(true);
    expect(streamRefused("custom", 401, undefined)).toBe(false);
  });
});
