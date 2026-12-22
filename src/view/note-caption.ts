/**
 * The caption under a text note's picture: a field of its own, as a table's
 * cells are. Without one there is nothing to see; the picture's own bar adds it.
 */

import { onEnterKey } from "./enter-key";

export interface CaptionHost {
  placeholder: string;
  /** Typed: the caption as it is now ("" for none). */
  typed(text: string): void;
  /** Return or Escape: the caret goes on in the text. */
  leave(): void;
}

export class NoteCaption {
  private field: HTMLTextAreaElement | null = null;

  constructor(
    private readonly parent: HTMLElement,
    private readonly host: CaptionHost,
  ) {}

  /** Show the note's caption; the field somebody types in is left alone when it says the same. */
  show(text: string): void {
    if (!text && !this.isFocused()) {
      this.field?.remove();
      this.field = null;
      return;
    }
    const field = this.field ?? this.build();
    if (field.value !== text && field.value.trim() !== text) field.value = text;
    this.fit();
  }

  focus(): void {
    const field = this.field ?? this.build();
    this.fit();
    field.focus();
    field.setSelectionRange(field.value.length, field.value.length);
  }

  private isFocused(): boolean {
    return this.field !== null && this.field.doc.activeElement === this.field;
  }

  /** As tall as its lines. */
  private fit(): void {
    const { field } = this;
    if (!field) return;
    field.setCssProps({ "--fn-caption-h": "auto" });
    if (field.scrollHeight > 0) field.setCssProps({ "--fn-caption-h": `${field.scrollHeight}px` });
  }

  private build(): HTMLTextAreaElement {
    const field = this.parent.createEl("textarea", {
      cls: "finenotes-note-caption",
      attr: {
        rows: "1",
        placeholder: this.host.placeholder,
        "aria-label": this.host.placeholder,
        enterkeyhint: "done",
      },
    });
    this.field = field;
    // The note round it copies, pastes and drags sections: none of that is for this field.
    for (const type of ["copy", "cut", "paste", "beforeinput", "pointerdown", "mousedown"]) {
      field.addEventListener(type, (event) => event.stopPropagation());
    }
    field.addEventListener("input", (event) => {
      event.stopPropagation();
      if (/[\r\n]/.test(field.value)) field.value = field.value.replace(/[\r\n]+/g, " ");
      this.fit();
      this.host.typed(field.value.trim());
    });
    onEnterKey(field, () => this.host.leave());
    field.addEventListener("keydown", (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        this.host.leave();
      }
      // Undo is the note's, also from here.
      if (!((event.ctrlKey || event.metaKey) && /^[zy]$/i.test(event.key))) event.stopPropagation();
    });
    field.addEventListener("blur", () => {
      if (field.value.trim() === "") this.show("");
    });
    return field;
  }
}
