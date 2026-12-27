import { expect, it } from "vitest";
import { showableMarkdown } from "../../src/recognition/partial-markdown";

it.each([
  ["Plain words", "Plain words"],
  ["The slope of $x^", "The slope of "],
  ["The slope of $x^2$ is", "The slope of $x^2$ is"],
  ["It costs $5. Then", "It costs $5. Then"],
  ["So\n$$\nx = ", "So\n"],
  ["This is **very imp", "This is **very imp**"],
  ["This is **", "This is "],
  ["See [Page 3](app:", "See "],
  ["See [Page 3](page:3) now", "See [Page 3](page:3) now"],
  ["See [Page", "See "],
  ["Look:\n```svg\n<svg", "Look:\n"],
  ["Look:\n```", "Look:\n"],
  ["Look:\n```js\nlet a", "Look:\n```js\nlet a"],
  ["Look:\n```js\nlet $a = 1\n```\nDone", "Look:\n```js\nlet $a = 1\n```\nDone"],
])("shows %j as %j", (text, shown) => {
  expect(showableMarkdown(text)).toBe(shown);
});
