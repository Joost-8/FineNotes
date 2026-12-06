import { describe, expect, it } from "vitest";
import { pageLinesOf } from "../../src/canvas/arrange-lines";
import type { Backdrop } from "../../src/model/document";

const SIZE = { width: 1024, height: 1448 };

describe("the lines a page's room can continue", () => {
  it("has none on blank paper or a plain margin", () => {
    expect(pageLinesOf({ kind: "blank" }, SIZE, "lined")).toBeNull();
    expect(pageLinesOf({ kind: "pdf", path: "a.pdf", page: 0 }, SIZE, "plain")).toBeNull();
    expect(pageLinesOf({ kind: "ruled-wide" }, SIZE, "plain")).toBeNull();
  });

  it("takes the pitch of a ruled page and where its first rule falls", () => {
    const lines = pageLinesOf({ kind: "ruled-wide", spacing: 30 }, SIZE, "lined");
    expect(lines?.pitchY).toBe(30);
    expect(lines?.offsetY).toBe(0);
    expect(lines?.rides).toBe(true);
    expect(lines?.pitchX).toBeUndefined();
  });

  it("adds columns for squares and dots", () => {
    const lines = pageLinesOf({ kind: "squared", spacing: 40 }, SIZE, "grid");
    expect(lines).toMatchObject({ pitchY: 40, pitchX: 40 });
  });

  it("follows no lines when the margin has a pitch of its own", () => {
    const backdrop: Backdrop = { kind: "ruled-wide", spacing: 30, marginSpacing: 50 };
    expect(pageLinesOf(backdrop, SIZE, "lined")).toBeNull();
    const same: Backdrop = { kind: "ruled-wide", spacing: 30, marginSpacing: 30 };
    expect(pageLinesOf(same, SIZE, "lined")?.pitchY).toBe(30);
  });
});
