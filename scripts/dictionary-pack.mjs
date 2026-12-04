/**
 * Writes a dictionary file as src/translate/dictionary.ts's
 * `ChunkedDictionary` reads it: `FNDICT2\n`, one line of JSON (the index:
 * the language and, per chunk, its first key, offset and length), then
 * the chunks, each a gzipped run of pack lines in key order. A key's lines
 * never straddle two chunks.
 */

import { gzipSync } from "node:zlib";

/** About this much text per chunk: a lookup unzips one. */
export const CHUNK_CHARS = 96 * 1024;

const keyOf = (line) => line.slice(0, line.indexOf("\t"));

/** Pack lines sorted as the plugin compares them: code-unit order on the key, then the line. */
export function sortLines(lines) {
  return lines.sort((a, b) => {
    const ka = keyOf(a);
    const kb = keyOf(b);
    return ka < kb ? -1 : ka > kb ? 1 : a < b ? -1 : a > b ? 1 : 0;
  });
}

/** The file's bytes for sorted `lines` of language `lang`. */
export function chunkedFile(lang, lines) {
  const chunks = [];
  let at = 0;
  while (at < lines.length) {
    let end = at;
    let chars = 0;
    while (
      end < lines.length &&
      (chars < CHUNK_CHARS || keyOf(lines[end]) === keyOf(lines[end - 1]))
    ) {
      chars += lines[end].length + 1;
      end++;
    }
    const gz = gzipSync(Buffer.from(lines.slice(at, end).join("\n") + "\n", "utf8"), {
      level: 9,
    });
    chunks.push({ first: keyOf(lines[at]), gz });
    at = end;
  }
  let offset = 0;
  const index = {
    lang,
    chunks: chunks.map((c) => {
      const entry = [c.first, offset, c.gz.length];
      offset += c.gz.length;
      return entry;
    }),
  };
  return Buffer.concat([
    Buffer.from(`FNDICT2\n${JSON.stringify(index)}\n`, "utf8"),
    ...chunks.map((c) => c.gz),
  ]);
}
