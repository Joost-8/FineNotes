import { describe, expect, it } from "vitest";
import {
  MAX_LINK_IMAGE_BYTES,
  looksLikeImageLink,
  readImageLink,
  refuseAnswer,
} from "../../src/model/image-link";

describe("readImageLink", () => {
  it("reads a plain https link and names the picture after it", () => {
    expect(readImageLink("  https://a.org/pics/Red%20fox.png?w=300#x \n")).toEqual({
      url: "https://a.org/pics/Red%20fox.png?w=300#x",
      name: "Red fox.png",
    });
    expect(readImageLink("<https://a.org/b.png>")?.url).toBe("https://a.org/b.png");
    expect(readImageLink("https://a.org")).toEqual({ url: "https://a.org/", name: "" });
    expect(readImageLink("https://a.org/%E0%A4%A.png")?.name).toBe("%E0%A4%A.png");
  });

  it("reads a pasted Markdown picture, its name and its size", () => {
    const url = "https://a.org/b.png";
    expect(readImageLink(`![](${url})`)).toEqual({ url, name: "b.png" });
    expect(readImageLink(`![A fox|300](${url})`)).toEqual({ url, name: "A fox" });
    expect(readImageLink(`![A fox|300x200](${url} "Title")`)).toEqual({ url, name: "A fox" });
    expect(readImageLink(`[A fox](<${url}>)`)).toEqual({ url, name: "A fox" });
  });

  it("keeps brackets that belong to the address", () => {
    const url = "https://en.wikipedia.org/Fox_(animal).jpg";
    expect(readImageLink(`![](${url})`)?.url).toBe(url);
    expect(readImageLink(url)?.url).toBe(url);
  });

  it("takes only https", () => {
    for (const text of [
      "",
      "fox",
      "http://a.org/b.png",
      "file:///C:/b.png",
      "data:image/png;base64,AAAA",
      "javascript:alert(1)",
      "![](b.png)",
      "https://",
      "https://a.org/b.png and https://a.org/c.png",
      `https://a.org/${"x".repeat(9000)}`,
    ]) {
      expect(readImageLink(text), text.slice(0, 40)).toBeNull();
    }
  });
});

describe("looksLikeImageLink", () => {
  it("offers the clipboard only when it holds a picture's link", () => {
    expect(looksLikeImageLink("https://a.org/b.JPG?x=1")).toBe(true);
    expect(looksLikeImageLink("![](https://a.org/picture/7)")).toBe(true);
    expect(looksLikeImageLink("https://a.org/login?token=secret")).toBe(false);
    expect(looksLikeImageLink("a private note")).toBe(false);
  });
});

describe("refuseAnswer", () => {
  it("takes a picture and says why for anything else", () => {
    expect(refuseAnswer(200, 100, "image/png")).toBeNull();
    // A share page: "200, fine", and a web page.
    expect(refuseAnswer(200, 100, null)).toBe("not-a-picture");
    expect(refuseAnswer(404, 100, null)).toBe("failed");
    expect(refuseAnswer(200, 0, null)).toBe("failed");
    expect(refuseAnswer(200, MAX_LINK_IMAGE_BYTES + 1, "image/png")).toBe("too-large");
    expect(refuseAnswer(200, MAX_LINK_IMAGE_BYTES, "image/png")).toBeNull();
  });
});
