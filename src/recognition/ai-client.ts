/**
 * Network side of the AI features: one call per user action, over Obsidian's
 * `requestUrl` (the webview blocks cross-origin `fetch` to these APIs, on the
 * iPad included), with every vendor's failure turned into one sentence that
 * names the vendor and quotes its own error message.
 *
 * Nothing here asks for consent or reads settings — callers do both (see
 * `GoodObsidianPlugin.confirmAiSend`). Request and response shapes are the
 * pure modules': `ai-chat.ts`, `ai-image.ts`, `audio-request.ts`.
 */

import type { RequestUrlResponse } from "obsidian";
import { english, t } from "../i18n/translate";
import { ConnectionError, canStream, postBytes, postJson, postStreaming } from "./http";
import { LlmStream, streamRefused, streamedRequest } from "./llm-stream";
import { errorMessage } from "../util/errors";
import {
  type LlmVendor,
  MAX_OUTPUT_TOKENS,
  VENDORS,
  buildRecognitionPrompt,
  cleanTranscription,
  defaultModelFor,
  describeLlmTarget,
  extractLlmErrorMessage,
  extractLlmText,
  isTruncatedLlmResponse,
} from "./llm-request";
import { type ChatImage, type ChatTurn, buildChatRequest, extractRefusal } from "./ai-chat";
import {
  type AiTranslateRequest,
  type AiTranslation,
  buildAiTranslatePrompt,
  parseAiTranslation,
} from "../translate/ai-translate";
import {
  ASK_MAX_TOOL_ROUNDS,
  ASK_TOOLS,
  type AskToolCall,
  type AskToolDef,
  parseToolCall,
  toolStatus,
} from "./ask-tools";
import { TOOL_DIALECTS, type ToolResult } from "./ask-tool-dialects";
import { type AskUsage, addReplyUsage, emptyUsage } from "./ask-usage";
import {
  DEFAULT_IMAGE_MODELS,
  type ImageAspect,
  type ImageVendor,
  base64ToBytes,
  buildImageRequest,
  describeMissingImage,
  extractGeneratedImage,
} from "./ai-image";
import {
  AUDIO_MAX_OUTPUT_TOKENS,
  type AudioVendor,
  DEFAULT_AUDIO_MODELS,
  audioMaxBytes,
  audioService,
  buildAudioRequest,
  extractAudioSegments,
  extractAudioTranscript,
  makeBoundary,
  wantsSegments,
} from "./audio-request";
import { type OnlineAnswer, transcribeOnline } from "../audio/online-speech";
import {
  VendorStatusError,
  fallbackModelOf,
  shouldFallBack,
  withModelFallback,
} from "./model-choice";

/** Everything needed to reach one vendor. Keys are resolved by the caller. */
export interface AiVendorConfig {
  vendor: LlmVendor;
  /** Empty means "the default for this vendor and task". */
  model: string;
  /** Optional for the `custom` vendor. Never another vendor's key. */
  apiKey: string;
  /** OpenAI-compatible base URL; only read for `custom`. */
  baseUrl: string;
  /** Skip providers that say they compress the model; only read for `openrouter`. */
  skipCompressed?: boolean;
  /**
   * Tried once when `model` is turned down for its rate limit or quota
   * (`model-choice.ts`); empty or absent for none.
   */
  fallbackModel?: string;
}

/** A vendor's label, or "your configured endpoint (host)". */
export function targetLabel(config: Pick<AiVendorConfig, "vendor" | "baseUrl">): string {
  return describeLlmTarget(config.vendor, config.baseUrl);
}

/** Refuse early, in the words the settings use, when a request cannot be sent. */
export function assertConfigured(config: AiVendorConfig): void {
  const vendor = VENDORS[config.vendor];
  if (vendor.userEndpoint && !config.baseUrl.trim()) {
    throw new Error(t("ai.client.noEndpoint"));
  }
  if (vendor.requiresKey && !config.apiKey.trim()) {
    throw new Error(t("ai.client.noKey", { label: targetLabel(config) }));
  }
}

/**
 * Send one request and hand back the parsed JSON of a 2xx response, or throw
 * an `Error` whose message is ready for a Notice.
 */
export function sendVendorRequest(
  config: Pick<AiVendorConfig, "vendor" | "baseUrl">,
  send: () => Promise<RequestUrlResponse>,
): Promise<unknown> {
  return sendTo(targetLabel(config), VENDORS[config.vendor].userEndpoint, send);
}

/** {@link sendVendorRequest} for a destination named by its label. */
async function sendTo(
  label: string,
  userEndpoint: boolean,
  send: () => Promise<RequestUrlResponse>,
): Promise<unknown> {
  let response: RequestUrlResponse;
  try {
    response = await send();
  } catch (err) {
    // `ConnectionError` is what the helpers in http.ts throw for a request
    // that never reached the server; anything else is reported the same way.
    const message = errorMessage(err, "");
    const detail = message ? ` (${message})` : "";
    throw new Error(
      t(userEndpoint ? "ai.client.unreachableOwn" : "ai.client.unreachable", {
        label,
        detail,
      }),
    );
  }

  const { status } = response;
  if (status < 200 || status >= 300) throw failedStatus(label, userEndpoint, response);

  try {
    return response.json as unknown;
  } catch {
    throw new Error(t("ai.client.unreadable", { label }));
  }
}

/**
 * The error for a reply with a failing status, quoting the vendor's own
 * message where the body has one: Google's 404 names the model it lacks,
 * which the status alone never would.
 */
function failedStatus(label: string, userEndpoint: boolean, response: RequestUrlResponse): Error {
  const { status } = response;
  let body: unknown;
  try {
    body = response.json;
  } catch {
    body = undefined; // not JSON: the status is all there is to go on
  }
  const detail = extractLlmErrorMessage(body);
  if (status === 401 || status === 403) {
    // From a named vendor this is the key. From a self-hosted server it is
    // more often the server's own access rules: Ollama answers only requests
    // addressed to localhost unless told otherwise, so through a tunnel or a
    // proxy it sends back an empty 403.
    return new VendorStatusError(
      userEndpoint
        ? t("ai.client.deniedOwn", { label, status })
        : t("ai.client.deniedKey", { label }),
      status,
      detail,
    );
  }
  return new VendorStatusError(
    detail
      ? t("ai.client.requestFailedDetail", { label, status, detail })
      : t("ai.client.requestFailed", { label, status }),
    status,
    detail,
  );
}

/** A sent chat: the reply, its text as it goes into the note, and whether it was cut off. */
interface ChatReply {
  json: unknown;
  text: string;
  cutOff: boolean;
}

/**
 * Send one conversation to the configured text vendor and read what comes
 * back; turned down for the rate limit or quota, it goes once more to the
 * fallback model, when there is one.
 */
function sendChat(
  config: AiVendorConfig,
  system: string,
  turns: readonly ChatTurn[],
  cache = false,
): Promise<ChatReply> {
  assertConfigured(config);
  return withModelFallback(config, (chosen) => sendChatTo(chosen, system, turns, cache));
}

/** {@link sendChat} to `config.model` alone. */
async function sendChatTo(
  config: AiVendorConfig,
  system: string,
  turns: readonly ChatTurn[],
  cache: boolean,
): Promise<ChatReply> {
  const request = buildChatRequest({
    vendor: config.vendor,
    model: config.model.trim() || defaultModelFor(config.vendor),
    apiKey: config.apiKey.trim(),
    baseUrl: config.baseUrl,
    skipCompressed: config.skipCompressed,
    system,
    turns,
    cache,
  });
  const json = await sendVendorRequest(config, () =>
    postJson(request.url, request.headers, request.body),
  );
  return {
    json,
    text: cleanTranscription(extractLlmText(config.vendor, json)),
    cutOff: isTruncatedLlmResponse(config.vendor, json),
  };
}

// --- Translate -----------------------------------------------------------------------

/**
 * One text translated by the AI service (the Translate window's AI option):
 * a one-question chat, no cache; the answer read as `parseAiTranslation`.
 */
export async function translateWithAi(
  config: AiVendorConfig,
  request: AiTranslateRequest,
): Promise<AiTranslation> {
  const { system, question } = buildAiTranslatePrompt(request);
  const { json, text } = await sendChat(config, system, [{ role: "user", text: question }]);
  const label = targetLabel(config);
  const refusal = extractRefusal(config.vendor, json);
  if (refusal) throw new Error(t("ai.client.refusal", { label, reason: refusal }));
  if (!text) throw new Error(t("ai.client.noAnswer", { label }));
  return parseAiTranslation(text);
}

// --- Transcribe page ----------------------------------------------------------------

/**
 * The Markdown text of one page image, for the note's text layer: a one-
 * question chat whose question is the transcription prompt with the image.
 * `wholePage` means the image shows the page as the reader sees it (paper,
 * typed text), not only its ink on white.
 *
 * A reply cut off at the output cap is refused outright, text and all: half
 * a page written into the note would read as the whole of it.
 */
export async function transcribePageImage(
  config: AiVendorConfig,
  pngBase64: string,
  wholePage: boolean,
): Promise<string> {
  const question: ChatTurn = {
    role: "user",
    text: buildRecognitionPrompt(wholePage),
    images: [{ base64: pngBase64, mimeType: "image/png" }],
  };
  const reply = await sendChat(config, "", [question]);
  const label = targetLabel(config);
  if (reply.cutOff) {
    throw new Error(t("ai.client.transcriptionCutOff", { label, max: MAX_OUTPUT_TOKENS }));
  }
  if (!reply.text) throw new Error(t("ai.client.noTranscription", { label }));
  return reply.text;
}

// --- One question, for text to work with -------------------------------------------

/**
 * The answer to one question, and whether it was cut off at the output limit:
 * for a feature that reads the text itself (flashcards, a study guide).
 */
export async function askOnce(
  config: AiVendorConfig,
  system: string,
  question: ChatTurn,
): Promise<{ text: string; cutOff: boolean }> {
  const { json, text, cutOff } = await sendChat(config, system, [question]);
  const label = targetLabel(config);
  const refusal = extractRefusal(config.vendor, json);
  if (refusal) throw new Error(t("ai.client.refusal", { label, reason: refusal }));
  if (!text) throw new Error(t("ai.client.noAnswer", { label }));
  return { text, cutOff };
}

// --- Ask ------------------------------------------------------------------------

/** One answer in a conversation about notebook pages. */
export async function askAi(
  config: AiVendorConfig,
  system: string,
  turns: readonly ChatTurn[],
): Promise<AskAnswer> {
  // Every follow-up resends the pages, so the conversation is worth caching.
  const { json, text, cutOff } = await sendChat(config, system, turns, true);
  const label = targetLabel(config);
  const refusal = extractRefusal(config.vendor, json);
  if (refusal) throw new Error(t("ai.client.refusal", { label, reason: refusal }));
  if (cutOff) {
    // A partial answer is still worth reading, but not without saying so.
    if (text) return { ...cutOffAnswer(text), actions: [], notes: [] };
    throw new Error(t("ai.client.outputLimit", { label, max: MAX_OUTPUT_TOKENS }));
  }
  if (!text) throw new Error(t("ai.client.noAnswer", { label }));
  return { text, actions: [], notes: [] };
}

/**
 * A cut-off answer, saying so: in English for the model, which reads it
 * again with the next question, and in the interface's language as shown.
 */
function cutOffAnswer(text: string): { text: string; shown: string } {
  const vars = { max: MAX_OUTPUT_TOKENS };
  return {
    text: `${text}\n\n${english("ai.client.answerCutOff", vars)}`,
    shown: `${text}\n\n${t("ai.client.answerCutOff", vars)}`,
  };
}

// --- Ask, with the notebook's tools ----------------------------------------------

/**
 * A request whose answer comes in as it is written: `onText` has the words
 * so far, and the whole reply comes back as one without a stream would. A
 * service that does not know streams is asked again without.
 */
async function sendStreamed(
  vendor: LlmVendor,
  url: string,
  headers: Record<string, string>,
  body: Record<string, unknown>,
  onText: (text: string) => void,
): Promise<RequestUrlResponse> {
  const asked = streamedRequest(vendor, url, body);
  const stream = new LlmStream(vendor);
  const response = await postStreaming(asked.url, headers, asked.body, (bytes) => {
    if (stream.feed(bytes)) onText(stream.text());
  });
  if (response.status < 200 || response.status >= 300) {
    let why: unknown;
    try {
      why = response.json;
    } catch {
      why = undefined; // not JSON: the status is all there is to go on
    }
    return streamRefused(vendor, response.status, why) ? postJson(url, headers, body) : response;
  }
  const end = stream.finish();
  if (end === "none") return response;
  if (end === "broken") throw new ConnectionError(t("ai.client.brokeOff"));
  return {
    status: end.status,
    headers: response.headers,
    arrayBuffer: response.arrayBuffer,
    text: response.text,
    json: end.body,
  };
}

/** What running one tool call gave back, for the model and for the chat. */
export interface AskToolOutcome {
  /** For the model: what happened, or what was found. */
  text: string;
  /** For the model: page images, for `read_pages`. */
  images?: ChatImage[];
  /** The call could not be done; `text` says why. */
  isError?: boolean;
  /** For the chat, once done: "Added a text box on page 3". */
  done?: string;
  /** The number the notebook gave what this call changed, for undoing it later (`model/change-ledger`). */
  change?: number;
}

/** An answer, and what Claude did in the notebook on the way to it. */
export interface AskAnswer {
  /** For the model: the answer, with any note of ours in English. */
  text: string;
  /** For the chat, where it differs from `text`: our note in the interface's language. */
  shown?: string;
  /** For the chat: each action's `done`, in the interface's language. */
  actions: string[];
  /** For each action, the number of what it changed in the notebook; null where it changed nothing there. */
  changes?: Array<number | null>;
  /** For the model: what each action did, as its result said it (English). */
  notes: string[];
  /** For the chat: the tokens the answer took, over all its rounds. */
  usage?: AskUsage;
}

/** What an answer has done so far, filled in as it goes. */
type AskProgress = Required<Pick<AskAnswer, "actions" | "notes" | "changes">> & {
  usage?: AskUsage;
};

type AskWithToolsOptions = Parameters<typeof answerWithTools>[3];

/**
 * {@link answerWithTools}, and when it fails after something was done, that
 * as the answer, with why the rest did not come: what was done stays in the
 * chat with its undo, and the model knows of it. It throws only while
 * nothing was done, so asking again never does a thing twice.
 */
export async function askAiWithTools(
  config: AiVendorConfig,
  system: string,
  turns: readonly ChatTurn[],
  options: AskWithToolsOptions,
): Promise<AskAnswer> {
  const sofar: AskProgress = { actions: [], notes: [], changes: [] };
  try {
    return await answerWithTools(config, system, turns, options, sofar);
  } catch (error) {
    if (sofar.actions.length === 0) throw error;
    const vars = { message: errorMessage(error) };
    return {
      ...sofar,
      text: `${sofar.notes.join("\n")}\n\n${english("ai.client.stoppedAfter", vars)}`,
      shown: t("ai.client.stoppedAfter", vars),
    };
  }
}

/**
 * One answer with the notebook tools (`ask-tools.ts`), from any vendor in
 * its own format (`ask-tool-dialects.ts`): the
 * question goes with the tools; while Claude asks for tool calls, each is
 * run (`run`) and the results go back, until it answers in words, or after
 * `ASK_MAX_TOOL_ROUNDS` rounds, when it is asked to answer with what it has.
 *
 * Append-only, as the API requires once a reply holds thinking: every round
 * sends the same `system`, the same tools and the same history, with each
 * reply passed back exactly as it came (its thinking and tool calls
 * included) and the results after it.
 */
async function answerWithTools(
  config: AiVendorConfig,
  system: string,
  turns: readonly ChatTurn[],
  options: {
    totalPages: () => number;
    run: (call: AskToolCall) => Promise<AskToolOutcome>;
    onStatus: (status: string) => void;
    /** The answer's words so far, where the host can hand them over as they come. */
    onText?: (text: string) => void;
    /** The tools it has; every one of the notebook's unless given. The same all through a chat. */
    tools?: readonly AskToolDef[];
  },
  sofar: AskProgress,
): Promise<AskAnswer> {
  assertConfigured(config);
  const tools = options.tools ?? ASK_TOOLS;
  const requestFor = (model: string) =>
    buildChatRequest({
      vendor: config.vendor,
      model: model.trim() || defaultModelFor(config.vendor),
      apiKey: config.apiKey.trim(),
      baseUrl: config.baseUrl,
      skipCompressed: config.skipCompressed,
      system,
      turns,
      cache: true,
    });
  let model = config.model;
  let base = requestFor(model);
  const dialect = TOOL_DIALECTS[VENDORS[config.vendor].dialect];
  const label = targetLabel(config);
  const more: unknown[] = [];
  const { actions, notes, changes } = sofar;
  let usage = emptyUsage(config.vendor, model.trim() || defaultModelFor(config.vendor));
  for (let round = 0; ; round++) {
    // Out of rounds: answer now, with what has been found.
    const send = () => {
      const last = round >= ASK_MAX_TOOL_ROUNDS;
      const body = dialect.body(base.body as Record<string, unknown>, more, last, tools);
      return options.onText && canStream()
        ? sendStreamed(config.vendor, base.url, base.headers, body, options.onText)
        : postJson(base.url, base.headers, body);
    };
    let json: unknown;
    try {
      json = await sendVendorRequest(config, send);
    } catch (error) {
      // Only before anything ran: a later round goes on where the model
      // left off (its thinking, its tool calls), which another model cannot.
      if (round > 0 || !shouldFallBack(config, error)) throw error;
      model = fallbackModelOf(config) ?? model;
      base = requestFor(model);
      usage = emptyUsage(config.vendor, model || defaultModelFor(config.vendor));
      json = await sendVendorRequest(config, send);
    }
    usage = addReplyUsage(usage, VENDORS[config.vendor].dialect, json);
    sofar.usage = usage;
    const refusal = extractRefusal(config.vendor, json);
    if (refusal) throw new Error(t("ai.client.refusal", { label, reason: refusal }));
    const uses = dialect.calls(json);
    if (uses.length === 0) {
      const text = cleanTranscription(extractLlmText(config.vendor, json));
      if (isTruncatedLlmResponse(config.vendor, json)) {
        if (text) return { ...cutOffAnswer(text), actions, notes, changes, usage };
        throw new Error(t("ai.client.outputLimit", { label, max: MAX_OUTPUT_TOKENS }));
      }
      if (!text && actions.length === 0) throw new Error(t("ai.client.noAnswer", { label }));
      return { text, actions, notes, changes, usage };
    }
    more.push(...dialect.reply(json));
    const results: ToolResult[] = [];
    for (const use of uses) {
      const call = tools.some((tool) => tool.name === use.name)
        ? parseToolCall(use.name, use.input, options.totalPages())
        : { error: `There is no tool called ${use.name}.` };
      let outcome: AskToolOutcome;
      if ("error" in call) {
        outcome = { text: call.error, isError: true };
      } else {
        options.onStatus(toolStatus(call));
        try {
          outcome = await options.run(call);
        } catch (error) {
          outcome = { text: `It failed: ${errorMessage(error)}`, isError: true };
        }
      }
      if (outcome.done) {
        actions.push(outcome.done);
        notes.push(outcome.text);
        changes.push(outcome.change ?? null);
      }
      results.push({ use, text: outcome.text, images: outcome.images, isError: outcome.isError });
    }
    more.push(...dialect.results(results));
  }
}

// --- Generate image ---------------------------------------------------------------

export interface ImageConfig {
  vendor: ImageVendor;
  model: string;
  apiKey: string;
}

export interface GeneratedPicture {
  bytes: Uint8Array;
  mimeType: string;
}

/** One picture from `prompt`, as bytes ready for `vault.createBinary`. */
export async function generateImage(
  config: ImageConfig,
  prompt: string,
  aspect: ImageAspect,
): Promise<GeneratedPicture> {
  const target = { vendor: config.vendor, baseUrl: "" };
  const label = targetLabel(target);
  if (!config.apiKey.trim()) {
    throw new Error(t("ai.client.noKey", { label }));
  }
  const request = buildImageRequest({
    vendor: config.vendor,
    model: config.model.trim() || DEFAULT_IMAGE_MODELS[config.vendor],
    apiKey: config.apiKey.trim(),
    prompt,
    aspect,
  });
  const json = await sendVendorRequest(target, () =>
    postJson(request.url, request.headers, request.body),
  );
  const image = extractGeneratedImage(config.vendor, json);
  if (!image) {
    const why = describeMissingImage(config.vendor, json);
    throw new Error(
      why ? t("ai.client.noImageWhy", { label, why }) : t("ai.client.noImage", { label }),
    );
  }
  let bytes: Uint8Array;
  try {
    bytes = base64ToBytes(image.base64);
  } catch {
    throw new Error(t("ai.client.undecodable", { label }));
  }
  return { bytes, mimeType: image.mimeType };
}

// --- Transcribe audio -------------------------------------------------------------

/** Everything needed to send a recording to one transcription service. */
export interface SpeechConfig {
  vendor: AudioVendor;
  /** Empty means the service's default (`DEFAULT_AUDIO_MODELS`). */
  model: string;
  /** Optional for `custom`. Never another service's key. */
  apiKey: string;
  /** OpenAI-compatible base URL; only read for `custom`. */
  baseUrl: string;
  /** ISO-639-1 hint ("en", "nl"); optional. */
  language?: string;
}

/** The service's name, or "your configured endpoint (host)". */
export function speechLabel(config: Pick<SpeechConfig, "vendor" | "baseUrl">): string {
  return config.vendor === "groq"
    ? audioService("groq").label
    : describeLlmTarget(config.vendor, config.baseUrl);
}

/** Refuse early, in the words the settings use, when a recording cannot be sent. */
export function assertSpeechConfigured(config: SpeechConfig): void {
  const service = audioService(config.vendor);
  if (service.userEndpoint && !config.baseUrl.trim()) throw new Error(t("ai.client.noEndpoint"));
  if (service.requiresKey && !config.apiKey.trim()) {
    throw new Error(t("ai.client.noKey", { label: speechLabel(config) }));
  }
}

export interface TranscribeOptions {
  /** Short status lines ("Uploading part 2 of 5 to Groq…"). */
  onProgress?: (message: string) => void;
  /** The recording as 16 kHz mono samples, for one over the service's limit. */
  decode: () => Promise<Float32Array>;
  /** True to stop before the next upload. */
  stopped?: () => boolean;
}

/**
 * Transcribe one audio recording with an online service and the user's own
 * key: Groq, OpenAI, OpenRouter, Gemini or a server of the user's own.
 *
 * - `config.model` empty means the service's default (`DEFAULT_AUDIO_MODELS`).
 * - `bytes` is the whole recording; `mimeType` is what `MediaRecorder`
 *   reported (`audio/mp4` on the iPad). Within the service's upload limit
 *   it is sent as it is; over it, it is decoded (`options.decode`) and sent
 *   in windows of a few minutes, stitched back into one transcript
 *   (`audio/online-speech.ts`).
 * - Whisper models answer with timed segments, and the transcript then has
 *   times like the device's.
 *
 * Resolves to the transcript text (never empty); throws an `Error` whose
 * message is ready for a Notice. It asks no consent and reads no settings —
 * go through `GoodObsidianPlugin.transcribeAudioFile` for both.
 */
export async function transcribeAudio(
  config: SpeechConfig,
  bytes: ArrayBuffer,
  mimeType: string,
  options: TranscribeOptions,
): Promise<string> {
  const label = speechLabel(config);
  assertSpeechConfigured(config);
  const vendor = config.vendor;
  const service = audioService(vendor);
  const model = config.model.trim() || DEFAULT_AUDIO_MODELS[vendor];
  const segments = wantsSegments(vendor, model);
  const send = async (audio: Uint8Array, type: string): Promise<OnlineAnswer> => {
    const boundaryBytes = new Uint8Array(16);
    crypto.getRandomValues(boundaryBytes);
    const request = buildAudioRequest({
      vendor,
      model,
      apiKey: config.apiKey.trim(),
      baseUrl: config.baseUrl,
      audio,
      mimeType: type,
      boundary: makeBoundary(boundaryBytes),
      language: config.language,
      segments,
    });
    const json = await sendTo(label, service.userEndpoint, () =>
      postBytes(request.url, request.headers, request.contentType, request.body),
    );
    if (vendor === "google" && isTruncatedLlmResponse("google", json)) {
      throw new Error(t("ai.client.audioLimit", { label, max: AUDIO_MAX_OUTPUT_TOKENS }));
    }
    return {
      text: extractAudioTranscript(vendor, json),
      segments: segments ? extractAudioSegments(json) : undefined,
    };
  };
  const text = await transcribeOnline({
    bytes: new Uint8Array(bytes),
    mimeType,
    maxBytes: audioMaxBytes(vendor),
    decode: options.decode,
    send,
    stopped: options.stopped,
    onUpload: (part, parts, size) => {
      const mb = (size / (1024 * 1024)).toFixed(1);
      options.onProgress?.(
        parts > 1
          ? t("ai.client.uploadingPart", { part, parts, size: mb, label })
          : t("ai.client.uploading", { size: mb, label }),
      );
    },
  });
  if (!text) throw new Error(t("ai.client.noTranscript", { label }));
  return text;
}
