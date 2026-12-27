/**
 * An answer as it is being written. Asked for as a stream of server-sent
 * events, a reply comes in pieces; {@link LlmStream} puts them together into
 * the body the service would have sent at once, so everything after it (the
 * answer, tool calls, the next round, the tokens) reads one shape, and gives
 * the words so far on the way.
 *
 * No shape is assumed, as in `llm-request.ts`: an event that is not
 * understood is passed over.
 *
 * PURE: no DOM, no Obsidian, no network.
 */

import {
  type LlmVendor,
  VENDORS,
  extractLlmErrorMessage,
  extractLlmText,
  isRecord,
} from "./llm-request";

type Fields = Record<string, unknown>;

/** The same request, asking for its answer as a stream. */
export function streamedRequest(
  vendor: LlmVendor,
  url: string,
  body: Fields,
): { url: string; body: Fields } {
  switch (VENDORS[vendor].dialect) {
    case "google":
      return { url: url.replace(":generateContent", ":streamGenerateContent?alt=sse"), body };
    case "openai":
      // Without the option the tokens are left out.
      return { url, body: { ...body, stream: true, stream_options: { include_usage: true } } };
    case "anthropic":
      return { url, body: { ...body, stream: true } };
  }
}

/**
 * Whether a failed streamed request is worth sending again without the
 * stream: the service says so, or it is a server of the user's own that
 * turned the request down and may not know streams.
 */
export function streamRefused(vendor: LlmVendor, status: number, body: unknown): boolean {
  if (![400, 403, 404, 405, 415, 422, 501].includes(status)) return false;
  return VENDORS[vendor].userEndpoint || /stream/i.test(extractLlmErrorMessage(body));
}

export class LlmStream {
  /** The line, and the event's `data:` lines, not ended yet. */
  private line = "";
  private data = "";
  private readonly decoder = new TextDecoder();
  private events = 0;
  private body: Fields = {};
  /** Anthropic: a tool call's input so far, by block, as JSON text. */
  private readonly inputs = new Map<number, string>();
  /** OpenAI: the `index` each tool call came with. */
  private readonly indexes: unknown[] = [];
  private failed: Fields | null = null;
  private done = false;

  constructor(private readonly vendor: LlmVendor) {}

  /** Takes the next bytes; whether there is something new. */
  feed(bytes: Uint8Array): boolean {
    const before = this.events;
    this.take(this.decoder.decode(bytes, { stream: true }));
    return this.events > before;
  }

  /** The answer's text so far. */
  text(): string {
    return extractLlmText(this.vendor, this.body);
  }

  /**
   * The bytes have ended: the reply as one body, with the status it would
   * have had. "none": it was no stream at all; "broken": it stopped before
   * the answer was done.
   */
  finish(): { status: number; body: unknown } | "none" | "broken" {
    this.take(`${this.decoder.decode()}\n\n`);
    if (this.events === 0) return "none";
    if (this.failed) return { status: errorStatus(this.failed), body: this.failed };
    // A server of the user's own may not say that it is done.
    if (!this.done && !(VENDORS[this.vendor].userEndpoint && this.text() !== "")) return "broken";
    return { status: 200, body: this.body };
  }

  private take(text: string): void {
    const lines = (this.line + text).split("\n");
    this.line = lines.pop() ?? "";
    for (const raw of lines) {
      const line = raw.replace(/\r$/, "");
      if (line.startsWith("data:")) {
        this.data += `${this.data ? "\n" : ""}${line.slice(5).replace(/^ /, "")}`;
      } else if (line === "" && this.data) {
        const data = this.data;
        this.data = "";
        this.event(data);
      }
    }
  }

  private event(data: string): void {
    if (data.trim() === "[DONE]") {
      this.done = true;
      return;
    }
    let event: unknown;
    try {
      event = JSON.parse(data);
    } catch {
      return;
    }
    if (!isRecord(event)) return;
    this.events++;
    if (event.error != null) {
      this.failed = event;
      return;
    }
    switch (VENDORS[this.vendor].dialect) {
      case "anthropic":
        return this.anthropic(event);
      case "openai":
        return this.openai(event);
      case "google":
        return this.google(event);
    }
  }

  private anthropic(event: Fields): void {
    const index = typeof event.index === "number" ? event.index : 0;
    switch (event.type) {
      case "message_start":
        if (isRecord(event.message)) this.body = event.message;
        return;
      case "content_block_start": {
        const blocks = listAt(this.body, "content");
        if (index === blocks.length && isRecord(event.content_block)) {
          blocks.push(event.content_block);
        }
        return;
      }
      case "content_block_delta": {
        const { delta } = event;
        const block = listAt(this.body, "content")[index];
        if (!isRecord(delta) || !isRecord(block)) return;
        if (delta.type === "input_json_delta") {
          const more = typeof delta.partial_json === "string" ? delta.partial_json : "";
          this.inputs.set(index, (this.inputs.get(index) ?? "") + more);
        } else if (delta.type === "citations_delta") {
          if (delta.citation) listAt(block, "citations").push(delta.citation);
        } else {
          // Text, thinking, a signature: each goes on under its own name.
          for (const [key, value] of Object.entries(delta)) {
            if (key !== "type" && typeof value === "string") addText(block, key, value);
          }
        }
        return;
      }
      case "content_block_stop": {
        const block = listAt(this.body, "content")[index];
        const input = this.inputs.get(index);
        this.inputs.delete(index);
        if (!input || !isRecord(block)) return;
        try {
          block.input = JSON.parse(input);
        } catch {
          // Cut off in the middle: the call has no input, and is answered so.
        }
        return;
      }
      case "message_delta":
        if (isRecord(event.delta)) Object.assign(this.body, event.delta);
        // Running totals, not steps.
        if (isRecord(event.usage)) Object.assign(fieldsAt(this.body, "usage"), event.usage);
        return;
      case "message_stop":
        this.done = true;
    }
  }

  private openai(event: Fields): void {
    for (const key of ["id", "model", "usage"]) {
      if (event[key] != null) this.body[key] = event[key];
    }
    const part = firstOf(event.choices);
    if (!part) return;
    const choice = firstAt(this.body, "choices");
    if (typeof part.finish_reason === "string") {
      choice.finish_reason = part.finish_reason;
      this.done = true;
    }
    if (!isRecord(part.delta)) return;
    const message = fieldsAt(choice, "message");
    for (const [key, value] of Object.entries(part.delta)) {
      if (value === null) continue;
      if (key === "tool_calls" && Array.isArray(value)) {
        for (const piece of value as unknown[]) this.addCall(listAt(message, key), piece);
      } else if (key === "reasoning_details" && Array.isArray(value)) {
        for (const piece of value as unknown[]) addDetail(listAt(message, key), piece);
      } else if (key !== "role" && typeof value === "string") addText(message, key, value);
      else message[key] = value;
    }
  }

  /**
   * A piece of a tool call: it goes on with the last call of its `index`, or
   * starts one when there is none or when it has an id of its own. A server
   * that leaves the index out sends each call whole.
   */
  private addCall(calls: unknown[], piece: unknown): void {
    if (!isRecord(piece)) return;
    const id = typeof piece.id === "string" ? piece.id : "";
    const last = this.indexes.lastIndexOf(piece.index);
    const had = last >= 0 ? calls[last] : null;
    let call: Fields;
    if (isRecord(had) && (id === "" || id === had.id)) call = had;
    else {
      call = {};
      calls.push(call);
      this.indexes.push(piece.index);
    }
    for (const [key, value] of Object.entries(piece)) {
      if (key === "index" || value === null || (key === "id" && id === "")) continue;
      if (key !== "function" || !isRecord(value)) {
        call[key] = value;
        continue;
      }
      const whole = fieldsAt(call, "function");
      for (const [name, more] of Object.entries(value)) {
        // Some servers say the name again with every piece.
        if (more === null || (name === "name" && whole.name === more)) continue;
        if (typeof more === "string") addText(whole, name, more);
        else whole[name] = more;
      }
    }
  }

  private google(event: Fields): void {
    for (const [key, value] of Object.entries(event)) {
      if (key !== "candidates") this.body[key] = value;
    }
    if (event.promptFeedback !== undefined) this.done = true;
    const part = firstOf(event.candidates);
    if (!part) return;
    const candidate = firstAt(this.body, "candidates");
    for (const [key, value] of Object.entries(part)) {
      if (key !== "content") candidate[key] = value;
    }
    if (part.finishReason !== undefined) this.done = true;
    if (!isRecord(part.content)) return;
    const whole = fieldsAt(candidate, "content");
    if (part.content.role !== undefined) whole.role = part.content.role;
    if (!Array.isArray(part.content.parts)) return;
    const all = listAt(whole, "parts");
    for (const more of part.content.parts as unknown[]) {
      const last = all[all.length - 1];
      // Plain text goes on in the part before it; anything with more to it
      // (a call, a signature that has to go back) stands on its own.
      if (isText(more) && isText(last)) last.text += more.text;
      else all.push(more);
    }
  }
}

/** A part that is text and nothing else. */
function isText(part: unknown): part is { text: string } {
  return isRecord(part) && typeof part.text === "string" && Object.keys(part).length === 1;
}

/**
 * OpenRouter's reasoning, which goes back to the model as it came: pieces of
 * one kind at one index are one.
 */
function addDetail(details: unknown[], piece: unknown): void {
  const last = details[details.length - 1];
  if (
    isRecord(piece) &&
    isRecord(last) &&
    piece.index !== undefined &&
    piece.type === last.type &&
    piece.index === last.index
  ) {
    for (const [key, value] of Object.entries(piece)) {
      if (value === null) continue;
      if (["text", "summary", "data"].includes(key) && typeof value === "string") {
        addText(last, key, value);
      } else last[key] = value;
    }
  } else details.push(piece);
}

/** The status an error in the middle of a stream would have had at its start. */
function errorStatus(event: Fields): number {
  const { error } = event;
  if (!isRecord(error)) return 500;
  const { code, type } = error;
  if (typeof code === "number" && code >= 400 && code < 600) return code;
  if (type === "overloaded_error") return 529;
  if (type === "rate_limit_error") return 429;
  return type === "invalid_request_error" ? 400 : 500;
}

function addText(fields: Fields, key: string, more: string): void {
  const had = fields[key];
  fields[key] = typeof had === "string" ? had + more : more;
}

function firstOf(value: unknown): Fields | null {
  const first: unknown = Array.isArray(value) ? value[0] : null;
  return isRecord(first) ? first : null;
}

/** The list at `key`, made when there is none. */
function listAt(fields: Fields, key: string): unknown[] {
  if (!Array.isArray(fields[key])) fields[key] = [];
  return fields[key] as unknown[];
}

/** The object at `key`, made when there is none. */
function fieldsAt(fields: Fields, key: string): Fields {
  if (!isRecord(fields[key])) fields[key] = {};
  return fields[key] as Fields;
}

/** The first object of the list at `key`, made when there is none. */
function firstAt(fields: Fields, key: string): Fields {
  const list = listAt(fields, key);
  if (!isRecord(list[0])) list[0] = {};
  return list[0] as Fields;
}
