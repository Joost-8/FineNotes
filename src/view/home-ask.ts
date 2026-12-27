/**
 * Ask AI on Home: one chat over all notebooks, in the window a notebook's
 * chat has (`AskChatWindow`), floating over Home. What it knows and may do
 * is `recognition/ask-home.ts`; its tools run in `ask-library-tools.ts`.
 * Nothing is read or sent before a yes to reading the whole vault
 * (`home-ask-consent.ts`); a chat about one folder ("What's in here?") reads
 * only that one and needs just the plugin's one-time consent. Chats are kept
 * in an `AI chats` folder at the top of the vault.
 */

import { type App, Notice } from "obsidian";
import { t } from "../i18n/translate";
import type GoodObsidianPlugin from "../main";
import {
  type AiVendorConfig,
  type AskAnswer,
  askAi,
  askAiWithTools,
  targetLabel,
} from "../recognition/ai-client";
import type { ChatTurn } from "../recognition/ai-chat";
import { chatsFolderFor } from "../recognition/ask-chat-file";
import { HOME_TOOLS, homeScope, homeSystemPrompt } from "../recognition/ask-home";
import { AskSession } from "../recognition/ask-session";
import type { AskToolCall } from "../recognition/ask-tools";
import { type AskVaultScope, askVaultScopeOf } from "../recognition/vault-context";
import type { AskAiHost } from "./ask-ai-modal";
import { readAttachment, trashChat, writeChat } from "./ask-chats-io";
import { AskLibraryTools } from "./ask-library-tools";
import { AskPageCards } from "./ask-page-cards";
import { AskChatWindow } from "./ask-window";
import { agreeHomeRead, homeReadAgreed } from "./home-ask-consent";
import { ensureFolder } from "./note-files";

const nameOf = (folder: string): string => folder.slice(folder.lastIndexOf("/") + 1);

/** The one chat of Home: it stays while the app runs, whichever Home shows it. */
export class HomeAsk {
  private readonly session: AskSession;
  private readonly tools: AskLibraryTools;
  private readonly cards: AskPageCards;
  private readonly listeners = new Set<() => void>();
  private answers = 0;
  /** The chat about one folder (`about`): what its question sends in place of its words. */
  private topic: {
    chat: number;
    folder: string;
    asked: string;
    load: () => Promise<string | null>;
    text?: string;
  } | null = null;
  /** The service the answer under way goes to: what may be read is agreed to for that one. */
  private vendor: AiVendorConfig["vendor"] | null = null;

  constructor(
    private readonly app: App,
    private readonly plugin: GoodObsidianPlugin,
  ) {
    this.tools = new AskLibraryTools({
      app,
      plugin,
      notebook: () => "",
      scope: () => this.scope(),
      within: () => this.folderChat()?.folder ?? null,
      permit: (question) => this.session.permit(question),
    });
    this.cards = new AskPageCards(app, plugin);
    this.session = new AskSession(
      {
        notebookPath: () => "",
        confirm: () => this.confirm(),
        preparePages: () => Promise.resolve({ images: [], pageNumbers: [], totalPages: 0 }),
        ask: (turns, onStatus, onText) => this.ask(turns, onStatus, onText),
        save: async (chat, path) => {
          const folder = chatsFolderFor("");
          await ensureFolder(app, folder);
          return writeChat(app, chat, path, folder);
        },
        unsave: (path) => trashChat(app, path),
        readFile: (path) => readAttachment(app, path),
        now: () => new Date(),
      },
      { page: 0, totalPages: 0, save: true, attachPage: false },
    );
  }

  /** The chat as a window over `container`; its owner opens and closes it. */
  window(container: HTMLElement, changed?: () => void): AskChatWindow {
    return new AskChatWindow(this.app, container, {
      host: () => this.host(),
      ...(changed ? { changed } : {}),
    });
  }

  /**
   * A new chat about `folder`, which reads nothing outside it. It shows the
   * question `asked` and sends what `load` gives for it (an overview, with
   * what stands in the folder; null: nothing there that may be read). False
   * while an answer is on its way.
   */
  about(folder: string, asked: string, load: () => Promise<string | null>): boolean {
    if (this.session.busy) return false;
    this.session.newChat(0);
    this.topic = { chat: this.session.chatId, folder, asked, load };
    void this.session.send(asked).then(() => {
      // A no: the empty chat that is left is about everything again.
      if (this.session.empty) this.topic = null;
    });
    return true;
  }

  /** What the chat is about, while it is the one that was started for a folder. */
  private folderChat(): typeof this.topic {
    return this.topic?.chat === this.session.chatId ? this.topic : null;
  }

  /** Before each question: the yes that what it may read and send needs. */
  private confirm(): Promise<boolean> {
    const { plugin } = this;
    const config = plugin.textAiConfig();
    const topic = this.folderChat();
    if (topic) {
      const folder = nameOf(topic.folder);
      return plugin.confirmAiSend(
        config,
        t("ai.ask.folderConsentAction", { folder }),
        t("ai.ask.folderConsentWhat"),
      );
    }
    if (this.setting() === "folder") return agreeHomeRead(plugin, config);
    return plugin.confirmAiSend(config, t("view.ask.consentTitle"), t("ai.ask.homeConsentWhat"));
  }

  private setting(): AskVaultScope {
    return askVaultScopeOf(this.plugin.settings.askVaultScope);
  }

  private scope(): AskVaultScope {
    const { settings } = this.plugin;
    const vendor = this.vendor ?? this.plugin.textAiConfig().vendor;
    return homeScope(
      this.setting(),
      homeReadAgreed(settings, vendor),
      this.folderChat()?.folder ?? null,
    );
  }

  /** The turns as they are sent: a question of `about` with its material, also in the follow-ups. */
  private async withMaterial(turns: readonly ChatTurn[]): Promise<readonly ChatTurn[]> {
    const topic = this.setting() === "off" ? null : this.folderChat();
    if (!topic || !turns.some((turn) => turn.text === topic.asked)) return turns;
    topic.text ??= (await topic.load()) ?? undefined;
    const { text } = topic;
    if (text === undefined) throw new Error(t("ai.ask.homeNothing"));
    return turns.map((turn) => (turn.text === topic.asked ? { ...turn, text } : turn));
  }

  private async ask(
    turns: readonly ChatTurn[],
    onStatus: (status: string) => void,
    onText: (text: string) => void,
  ): Promise<AskAnswer> {
    const answer = ++this.answers;
    const config = this.plugin.textAiConfig();
    this.vendor = config.vendor;
    const system = homeSystemPrompt(this.scope(), this.folderChat()?.folder ?? null);
    const sent = await this.withMaterial(turns);
    const withTools = askAiWithTools(config, system, sent, {
      totalPages: () => Number.MAX_SAFE_INTEGER,
      tools: HOME_TOOLS,
      run: async (call) => {
        const out = await this.run(call, answer);
        if (out.change !== undefined) this.changed();
        return out;
      },
      onStatus,
      onText,
    });
    // A server of the user's own may not do tools: then it answers from the question alone.
    // Only while nothing was done: after that the answer holds what was, and why it stopped.
    return config.vendor === "custom"
      ? withTools.catch(() => askAi(config, system, sent))
      : withTools;
  }

  private run(call: AskToolCall, answer: number): ReturnType<AskLibraryTools["run"]> {
    return AskLibraryTools.takes(call)
      ? this.tools.run(call, answer)
      : Promise.resolve({
          text: "No notebook is open: give the path of one you made in this chat as `notebook`.",
          isError: true,
        });
  }

  private changed(): void {
    for (const listener of [...this.listeners]) listener();
  }

  private host(): AskAiHost {
    const { plugin } = this;
    const target = targetLabel(plugin.textAiConfig());
    const off = this.setting() === "off";
    return {
      session: this.session,
      sourcePath: "",
      target,
      showCost: () => plugin.settings.askShowCost,
      openAppLink: (url) => plugin.openFinenotesLink(url),
      subject: {
        line: () => {
          if (this.setting() === "off") return t("ai.ask.homeLineOff", { target });
          const topic = this.folderChat();
          return topic
            ? t("ai.ask.homeLineFolder", { folder: nameOf(topic.folder), target })
            : t("ai.ask.homeLine", { target });
        },
        empty: t(off ? "ai.ask.homeEmptyOff" : "ai.ask.homeEmpty"),
        suggestions: off
          ? []
          : [
              t("ai.ask.homeSuggest.quiz"),
              t("ai.ask.homeSuggest.find"),
              t("ai.ask.homeSuggest.make"),
            ],
      },
      currentPage: () => 0,
      pageHasContent: () => false,
      paintThumbnail: () => Promise.resolve(),
      changes: {
        state: (id) => this.tools.deeds.state(id),
        toggle: (id) =>
          void this.tools.deeds.toggle(id).then((wrong) => {
            if (wrong) new Notice(wrong, 8000);
            this.changed();
          }),
        onChange: (listener) => {
          this.listeners.add(listener);
          return () => this.listeners.delete(listener);
        },
      },
      pages: this.cards,
      notebookPdfs: () => [],
    };
  }
}
