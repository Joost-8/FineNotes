/** Sticky Cards 1.4 stores a marked Markdown heading in an ordinary text box. */
const marker = "\u2063";

export function readCard(text: string): { title: string; body: string } | null {
  if (text === marker) return { title: "", body: "" };
  const header = /^\u2063\*\*([^\n]*)\*\*(?: (\([^\n]*\)))?(?:\n|$)/u.exec(text);
  if (!header) return null;
  return {
    title: header[1] + (header[2] ? " " + header[2] : ""),
    body: text.slice(header[0].length),
  };
}

export function writeCard(title: string, body: string): string {
  const line = title.replace(/[\r\n]+/g, " ");
  if (!line && !body) return marker;
  const gloss = /^(.*) (\([^()]+\))$/u.exec(line);
  return (
    marker + "**" + (gloss ? gloss[1] + "** " + gloss[2] : line + "**") + (body ? "\n" + body : "")
  );
}

/** Pasting into an empty title can fill both fields without flattening newlines. */
export function splitCardPaste(raw: string) {
  const text = raw.replace(/\r\n?/g, "\n");
  const saved = readCard(text);
  if (saved) return saved;
  const [line, ...rest] = text.split("\n");
  return {
    title: line.replace(/^#{1,6}\s+/, "").replace(/^\*\*(.+)\*\*$/, "$1"),
    body: rest.join("\n"),
  };
}

export function cardFrame(page: { width: number; height: number }, at: { x: number; y: number }) {
  const w = Math.min(page.width, 260);
  const h = Math.min(page.height, 148);
  return {
    x: Math.max(0, Math.min(at.x, page.width - w)),
    y: Math.max(0, Math.min(at.y, page.height - h)),
    w,
    h,
  };
}

export function cardRuns(body: string) {
  const runs: { tag: "strong" | "em" | "mark" | "code" | "span"; text: string }[] = [];
  let cursor = 0;
  for (const match of body.matchAll(
    /==([^=\n]+)==|\*\*([^\n]+?)\*\*|\*([^*\n]+)\*|`([^`\n]+)`/gu,
  )) {
    if (match.index > cursor) runs.push({ tag: "span", text: body.slice(cursor, match.index) });
    runs.push({
      tag: match[1] ? "mark" : match[2] ? "strong" : match[3] ? "em" : "code",
      text: match[0].slice(match[1] || match[2] ? 2 : 1, match[1] || match[2] ? -2 : -1),
    });
    cursor = match.index + match[0].length;
  }
  if (cursor < body.length) runs.push({ tag: "span", text: body.slice(cursor) });
  return runs;
}
