import { beforeEach, describe, expect, it, vi } from "vitest";

let asked: unknown[] = [];
let reply: () => Promise<unknown>;
vi.mock("obsidian", async () => ({
  ...(await import("./fake-obsidian")),
  requestUrl: (request: unknown) => {
    asked.push(request);
    return reply();
  },
}));

const { downloadImageLink } = await import("../../src/view/image-link-modal");

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]);
const answer = (status: number, bytes: Uint8Array): unknown => ({
  status,
  arrayBuffer: bytes.slice().buffer,
});
const URL_ = "https://a.org/b.png";

describe("downloadImageLink", () => {
  beforeEach(() => {
    asked = [];
  });

  it("hands on the bytes of a picture, typed by what they are, after one request", async () => {
    reply = () => Promise.resolve(answer(200, PNG));
    const got = await downloadImageLink(URL_);
    expect(got).toMatchObject({ mime: "image/png" });
    expect(asked).toEqual([{ url: URL_, throw: false }]);
  });

  it("says a share page is not a picture", async () => {
    const page = new TextEncoder().encode("<!doctype html><title>OneDrive</title>");
    reply = () => Promise.resolve(answer(200, page));
    expect(await downloadImageLink(URL_)).toBe("not-a-picture");
  });

  it("fails without throwing when the site refuses or cannot be reached", async () => {
    reply = () => Promise.resolve(answer(403, new Uint8Array()));
    expect(await downloadImageLink(URL_)).toBe("failed");
    reply = () => Promise.reject(new Error("net::ERR_INTERNET_DISCONNECTED"));
    expect(await downloadImageLink(URL_)).toBe("failed");
  });
});
