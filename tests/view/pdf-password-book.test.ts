import { describe, expect, it } from "vitest";
import {
  KEPT_PASSWORDS,
  PasswordAttempt,
  isPasswordError,
  parsePasswords,
  rememberPassword,
} from "../../src/view/pdf-password-book";

describe("parsePasswords", () => {
  it("reads a stored list and drops what is not a password", () => {
    expect(parsePasswords(JSON.stringify(["a", "", 3, "b", "a"]))).toEqual(["a", "b"]);
  });

  it("reads anything malformed or missing as none", () => {
    expect(parsePasswords(null)).toEqual([]);
    expect(parsePasswords("")).toEqual([]);
    expect(parsePasswords("{not json")).toEqual([]);
    expect(parsePasswords(JSON.stringify({ a: "b" }))).toEqual([]);
  });

  it("keeps at most KEPT_PASSWORDS", () => {
    const many = Array.from({ length: KEPT_PASSWORDS + 5 }, (_, i) => `p${i}`);
    expect(parsePasswords(JSON.stringify(many))).toHaveLength(KEPT_PASSWORDS);
  });
});

describe("rememberPassword", () => {
  it("puts the password first, once", () => {
    expect(rememberPassword(["a", "b", "c"], "b")).toEqual(["b", "a", "c"]);
    expect(rememberPassword(["a"], "z")).toEqual(["z", "a"]);
  });

  it("drops the oldest past the cap, and ignores an empty password", () => {
    const full = Array.from({ length: KEPT_PASSWORDS }, (_, i) => `p${i}`);
    const next = rememberPassword(full, "new");
    expect(next).toHaveLength(KEPT_PASSWORDS);
    expect(next[0]).toBe("new");
    expect(next).not.toContain(`p${KEPT_PASSWORDS - 1}`);
    expect(rememberPassword(["a"], "")).toEqual(["a"]);
  });
});

describe("isPasswordError", () => {
  it("knows pdf.js's PasswordException by name, also as a plain object", () => {
    expect(isPasswordError({ name: "PasswordException", code: 1 })).toBe(true);
    expect(isPasswordError(new Error("x"))).toBe(false);
    expect(isPasswordError(null)).toBe(false);
    expect(isPasswordError("PasswordException")).toBe(false);
  });
});

describe("PasswordAttempt", () => {
  it("tries every kept password once, then asks", () => {
    const attempt = new PasswordAttempt(() => ["a", "b"], true);
    expect(attempt.next()).toEqual({ kind: "try", password: "a" });
    expect(attempt.next()).toEqual({ kind: "try", password: "b" });
    expect(attempt.next()).toEqual({ kind: "ask", wrong: false });
  });

  it("says the typed password was wrong when pdf.js asks again", () => {
    const attempt = new PasswordAttempt(() => [], true);
    expect(attempt.next()).toEqual({ kind: "ask", wrong: false });
    expect(attempt.typed("guess")).toEqual({ kind: "try", password: "guess" });
    expect(attempt.next()).toEqual({ kind: "ask", wrong: true });
    expect(attempt.typed("right")).toEqual({ kind: "try", password: "right" });
    expect(attempt.lastGiven).toBe("right");
  });

  it("stops instead of asking when it may not ask", () => {
    const attempt = new PasswordAttempt(() => ["a"], false);
    expect(attempt.next()).toEqual({ kind: "try", password: "a" });
    expect(attempt.next()).toEqual({ kind: "stop" });
  });

  it("tries a password kept meanwhile (typed for another opening) before asking", () => {
    let kept: string[] = [];
    const attempt = new PasswordAttempt(() => kept, true);
    expect(attempt.next()).toEqual({ kind: "ask", wrong: false });
    kept = ["typed-elsewhere"];
    expect(attempt.next()).toEqual({ kind: "try", password: "typed-elsewhere" });
  });

  it("never hands the same password twice, typed ones included", () => {
    let kept: string[] = [];
    const attempt = new PasswordAttempt(() => kept, true);
    attempt.next();
    attempt.typed("x");
    kept = ["x"];
    expect(attempt.next()).toEqual({ kind: "ask", wrong: true });
  });
});
