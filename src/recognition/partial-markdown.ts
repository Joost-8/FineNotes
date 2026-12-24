/** An answer that is still being written, as much of it as reads well. PURE. */

/** What a formula or a link's name may take before it is plain text after all. */
const LONGEST = 100;

/** What follows a dollar sign is an amount: "5. Then", "3.50 each". */
const isPrice = (rest: string): boolean => /^\d[\d.,]*\s/.test(rest);

/**
 * `text` without the half of something at its end: a drawing, a formula or a
 * link comes only once it is whole; bold is bold from its first word.
 */
export function showableMarkdown(text: string): string {
  let fence: { at: number; line: string } | null = null;
  let at = 0;
  // Where the last code block ended.
  let after = 0;
  for (const line of text.match(/[^\n]*\n|[^\n]+$/g) ?? []) {
    const trimmed = line.trim();
    if (!fence) {
      if (/^(```|~~~)/.test(trimmed)) fence = { at, line };
    } else {
      const mark = fence.line.trim().charAt(0);
      if (trimmed.length >= 3 && trimmed === mark.repeat(trimmed.length)) {
        fence = null;
        after = at + line.length;
      }
    }
    at += line.length;
  }
  if (fence) {
    const language = fence.line.trim().replace(/^[`~]+/, "");
    // What it is may still be on its way.
    const drawing = !fence.line.endsWith("\n") || /^\s*svg/i.test(language);
    return drawing ? text.slice(0, fence.at) : text;
  }
  let out = text;
  if ((out.slice(after).split("$$").length - 1) % 2 === 1)
    out = out.slice(0, out.lastIndexOf("$$"));
  const line = out.lastIndexOf("\n") + 1;
  if ((out.slice(line).split("$").length - 1) % 2 === 1) {
    const last = out.lastIndexOf("$");
    const half = out.slice(last + 1);
    if (half.length < LONGEST && !isPrice(half)) out = out.slice(0, last);
  }
  const open = out.lastIndexOf("[");
  if (open >= line) {
    const rest = out.slice(open + 1);
    const close = rest.indexOf("]");
    const tail = rest.slice(close + 1);
    const half =
      close < 0
        ? rest.length < LONGEST
        : tail === "" || (tail.startsWith("(") && !tail.includes(")"));
    if (half) out = out.slice(0, line) + out.slice(line, open).replace(/\[+$/, "");
  }
  if ((out.slice(line).split("**").length - 1) % 2 === 1) {
    if (out.endsWith("**")) out = out.slice(0, -2);
    else out = `${out.slice(0, line)}${out.slice(line).replace(/[ *]+$/, "")}**`;
  }
  return out;
}
